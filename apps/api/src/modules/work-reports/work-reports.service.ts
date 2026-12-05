import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  ListResponse,
  WorkReport,
  WorkReportStatus,
  WorkReportSummary,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams, clean } from '../../common/database/sql.js';
import { dec, sum, toFixedString } from '../../common/decimal/decimal.js';
import {
  BusinessRuleProblem,
  StaleVersionProblem,
  ValidationProblem,
} from '../../common/errors/problem.exception.js';
import { pageOffset, toListResponse } from '../../common/pagination/pagination.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectAccessPolicy } from '../access-control/project-access.policy.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import { CostLedgerService } from '../cost-ledger/cost-ledger.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NumberingService } from '../numbering/numbering.service.js';
import { hoursBetween, isEditable, lineCost } from './work-report-rules.js';
import type { ReasonDto, SaveWorkReportDto, WorkReportQueryDto } from './work-reports.dto.js';

const NUMBER = { key: 'work_report', prefix: 'ML' };

interface ReportRow {
  id: string;
  report_no: string;
  project_id: string;
  project_no: string;
  project_name: string;
  phase_id: string | null;
  phase_name: string | null;
  report_date: string;
  status: WorkReportStatus;
  description: string | null;
  total_hours: string;
  people: number;
  posted_cost: string | null;
  created_by: string | null;
  created_by_name: string | null;
  submitted_at: Date | null;
  reviewed_at: Date | null;
  reviewed_by: string | null;
  reviewed_by_name: string | null;
  rejection_reason: string | null;
  posting_no: number;
  created_at: Date;
  updated_at: Date;
  version: number;
}

const COLUMNS = `
  w.id, w.report_no, w.project_id, p.project_no, p.name AS project_name, w.phase_id, ph.name AS phase_name,
  w.report_date::text, w.status, w.description,
  coalesce((SELECT sum(e.hours) FROM work_report_entries e WHERE e.work_report_id = w.id), 0)::text AS total_hours,
  (SELECT count(DISTINCT e.employee_id)::int FROM work_report_entries e WHERE e.work_report_id = w.id) AS people,
  CASE WHEN w.status = 'approved' THEN
    (coalesce((SELECT sum(e.labor_cost) FROM work_report_entries e WHERE e.work_report_id = w.id), 0)
     + coalesce((SELECT sum(q.cost) FROM work_report_equipment q WHERE q.work_report_id = w.id), 0))::text
  END AS posted_cost,
  w.created_by, cu.full_name AS created_by_name, w.submitted_at, w.reviewed_at, w.reviewed_by,
  ru.full_name AS reviewed_by_name, w.rejection_reason, w.posting_no, w.created_at, w.updated_at, w.version`;

const FROM = `
  FROM work_reports w
  JOIN projects p ON p.id = w.project_id
  LEFT JOIN project_phases ph ON ph.id = w.phase_id
  LEFT JOIN users cu ON cu.id = w.created_by
  LEFT JOIN users ru ON ru.id = w.reviewed_by`;

interface Locked {
  id: string;
  report_no: string;
  project_id: string;
  report_date: string;
  status: WorkReportStatus;
  created_by: string | null;
  posting_no: number;
  version: number;
}

/**
 * Work reports (W6): workers record a day's hours, equipment use and materials on a
 * project; a manager approves, which prices the hours at each employee's cost rate on
 * that day and posts labour and equipment cost to the project ledger. Undoing an approval
 * posts reversals. Materials are information only: they were issued from stock already.
 */
@Injectable()
export class WorkReportsService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly access: ProjectAccessPolicy,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
    private readonly ledger: CostLedgerService,
    private readonly numbering: NumberingService,
    private readonly notifications: NotificationsService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  private static seesCosts(user: AuthUser): boolean {
    return !!user.permissions['finance.read'] || !!user.permissions['work-reports.approve'];
  }

  /** Scope `all` sees every report; otherwise one's own and those one is on. */
  private visibility(user: AuthUser, params: SqlParams): string {
    const scope = user.permissions['work-reports.read'];
    if (!scope) return 'FALSE';
    if (scope === 'all') return 'TRUE';
    const own = `w.created_by = ${params.add(user.id)}`;
    if (!user.employeeId) return `(${own})`;
    return `(${own} OR EXISTS (SELECT 1 FROM work_report_entries ve
      WHERE ve.work_report_id = w.id AND ve.employee_id = ${params.add(user.employeeId)}))`;
  }

  async list(user: AuthUser, q: WorkReportQueryDto): Promise<ListResponse<WorkReportSummary>> {
    const params = new SqlParams();
    const where = [this.visibility(user, params)];
    if (q.status) where.push(`w.status = ${params.add(q.status)}`);
    if (q.projectId) where.push(`w.project_id = ${params.add(q.projectId)}`);
    if (q.from) where.push(`w.report_date >= ${params.add(q.from)}`);
    if (q.to) where.push(`w.report_date <= ${params.add(q.to)}`);
    if (q.mine) where.push(`w.created_by = ${params.add(user.id)}`);
    if (q.employeeId) {
      where.push(`EXISTS (SELECT 1 FROM work_report_entries fe
        WHERE fe.work_report_id = w.id AND fe.employee_id = ${params.add(q.employeeId)})`);
    }
    const rows = await this.query<(ReportRow & { total: string })[]>(
      `SELECT count(*) OVER () AS total, ${COLUMNS} ${FROM}
        WHERE ${where.join(' AND ')}
        ORDER BY (w.status = 'submitted') DESC, w.report_date DESC, w.report_no DESC
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    const costs = WorkReportsService.seesCosts(user);
    return toListResponse(
      rows.map((r) => toSummary(r, costs)),
      rows[0] ? Number(rows[0].total) : 0,
      q,
    );
  }

  async get(user: AuthUser, id: string): Promise<WorkReport> {
    const params = new SqlParams();
    const idParam = params.add(id);
    const [row] = await this.query<ReportRow[]>(
      `SELECT ${COLUMNS} ${FROM} WHERE w.id = ${idParam} AND ${this.visibility(user, params)}`,
      params.values,
    );
    if (!row) throw new NotFoundException('Work report not found.');
    const costs = WorkReportsService.seesCosts(user);
    const entries = await this.query<
      {
        id: string;
        employee_id: string;
        full_name: string;
        start_time: string | null;
        end_time: string | null;
        break_minutes: number;
        hours: string;
        description: string | null;
        hourly_cost_snapshot: string | null;
        labor_cost: string | null;
      }[]
    >(
      `SELECT e.id, e.employee_id, emp.full_name, to_char(e.start_time, 'HH24:MI') AS start_time,
              to_char(e.end_time, 'HH24:MI') AS end_time, e.break_minutes, e.hours::text, e.description,
              e.hourly_cost_snapshot::text, e.labor_cost::text
         FROM work_report_entries e JOIN employees emp ON emp.id = e.employee_id
        WHERE e.work_report_id = $1 ORDER BY e.sort_order, e.id`,
      [id],
    );
    const materials = await this.query<
      {
        id: string;
        material_id: string | null;
        sku: string | null;
        description: string;
        quantity: string;
        unit_code: string;
      }[]
    >(
      `SELECT wm.id, wm.material_id, m.sku, wm.description, wm.quantity::text, wm.unit_code
         FROM work_report_materials wm LEFT JOIN materials m ON m.id = wm.material_id
        WHERE wm.work_report_id = $1 ORDER BY wm.sort_order, wm.id`,
      [id],
    );
    const equipment = await this.query<
      {
        id: string;
        equipment_id: string;
        internal_code: string;
        name: string;
        usage_hours: string;
        rate_snapshot: string | null;
        cost: string | null;
      }[]
    >(
      `SELECT q.id, q.equipment_id, eq.internal_code, eq.name, q.usage_hours::text,
              q.rate_snapshot::text, q.cost::text
         FROM work_report_equipment q JOIN equipment eq ON eq.id = q.equipment_id
        WHERE q.work_report_id = $1 ORDER BY q.sort_order, q.id`,
      [id],
    );
    return {
      ...toSummary(row, costs),
      entries: entries.map((e) => ({
        id: e.id,
        employee: { id: e.employee_id, fullName: e.full_name },
        startTime: e.start_time,
        endTime: e.end_time,
        breakMinutes: e.break_minutes,
        hours: e.hours,
        description: e.description,
        hourlyCost: costs ? e.hourly_cost_snapshot : null,
        laborCost: costs ? e.labor_cost : null,
      })),
      materials: materials.map((m) => ({
        id: m.id,
        material: m.material_id ? { id: m.material_id, sku: m.sku ?? '' } : null,
        description: m.description,
        quantity: m.quantity,
        unitCode: m.unit_code,
      })),
      equipment: equipment.map((q) => ({
        id: q.id,
        equipment: { id: q.equipment_id, internalCode: q.internal_code, name: q.name },
        usageHours: q.usage_hours,
        rate: costs ? q.rate_snapshot : null,
        cost: costs ? q.cost : null,
      })),
      reviewedAt: row.reviewed_at?.toISOString() ?? null,
      reviewedBy: row.reviewed_by
        ? { id: row.reviewed_by, fullName: row.reviewed_by_name ?? '' }
        : null,
      rejectionReason: row.rejection_reason,
      editable: isEditable(row.status) && this.mayEdit(user, row.created_by),
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      version: row.version,
    };
  }

  @Transactional()
  async create(user: AuthUser, dto: SaveWorkReportDto): Promise<WorkReport> {
    if (dto.clientRef) {
      const [existing] = await this.query<{ id: string; created_by: string | null }[]>(
        'SELECT id, created_by FROM work_reports WHERE client_ref = $1',
        [dto.clientRef],
      );
      // Only the author's own retry is answered with the stored report.
      if (existing?.created_by === user.id) return this.get(user, existing.id);
      if (existing) {
        throw new BusinessRuleProblem('This client reference is already used.', [
          { field: 'clientRef', code: 'used', message: 'Already used.' },
        ]);
      }
    }
    await this.assertContent(user, dto);
    const reportNo = await this.numbering.next(NUMBER);
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO work_reports (report_no, project_id, phase_id, report_date, description, client_ref, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id`,
      [
        reportNo,
        dto.projectId,
        dto.phaseId ?? null,
        dto.reportDate,
        clean(dto.description) ?? null,
        dto.clientRef ?? null,
        this.context.userId,
      ],
    );
    const id = row!.id;
    await this.writeLines(id, dto);
    await this.activity.record({
      action: 'work-report.created',
      entityType: 'work_report',
      entityId: id,
      projectId: dto.projectId,
      summary: `Munkalap: ${reportNo} (${dto.reportDate})`,
    });
    if (dto.submit) await this.submitLocked(await this.lock(id), dto.entries.length);
    return this.get(user, id);
  }

  @Transactional()
  async update(user: AuthUser, id: string, dto: SaveWorkReportDto): Promise<WorkReport> {
    const w = await this.lock(id, dto.version);
    this.assertEditable(user, w);
    await this.assertContent(user, dto);
    await this.query(
      `UPDATE work_reports SET project_id = $2, phase_id = $3, report_date = $4, description = $5,
              updated_by = $6, version = version + 1 WHERE id = $1`,
      [
        id,
        dto.projectId,
        dto.phaseId ?? null,
        dto.reportDate,
        clean(dto.description) ?? null,
        this.context.userId,
      ],
    );
    for (const table of ['work_report_entries', 'work_report_materials', 'work_report_equipment']) {
      await this.query(`DELETE FROM ${table} WHERE work_report_id = $1`, [id]);
    }
    await this.writeLines(id, dto);
    if (dto.submit) await this.submitLocked(await this.lock(id), dto.entries.length);
    return this.get(user, id);
  }

  @Transactional()
  async remove(user: AuthUser, id: string): Promise<void> {
    const w = await this.lock(id);
    this.assertEditable(user, w);
    if (w.status !== 'draft') {
      throw new BusinessRuleProblem('Only a draft can be deleted.', [
        { field: 'status', code: 'notDraft', message: 'Not a draft.' },
      ]);
    }
    await this.query('DELETE FROM work_reports WHERE id = $1', [id]);
    await this.activity.record({
      action: 'work-report.deleted',
      entityType: 'work_report',
      entityId: id,
      projectId: w.project_id,
      summary: `Munkalap törölve: ${w.report_no}`,
    });
  }

  @Transactional()
  async submit(user: AuthUser, id: string, version: number): Promise<WorkReport> {
    const w = await this.lock(id, version);
    this.assertEditable(user, w);
    const [{ count } = { count: 0 }] = await this.query<{ count: number }[]>(
      'SELECT count(*)::int AS count FROM work_report_entries WHERE work_report_id = $1',
      [id],
    );
    await this.submitLocked(w, count);
    return this.get(user, id);
  }

  @Transactional()
  async approve(user: AuthUser, id: string, version: number): Promise<WorkReport> {
    const w = await this.lock(id, version);
    await this.access.assertCanAccess(user, w.project_id, 'projects.read');
    if (w.status !== 'submitted') {
      throw new BusinessRuleProblem('Only a submitted report can be approved.', [
        { field: 'status', code: 'notSubmitted', message: 'Not submitted.' },
      ]);
    }
    const entries = await this.query<
      { id: string; employee_id: string; full_name: string; hours: string; rate: string | null }[]
    >(
      `SELECT e.id, e.employee_id, emp.full_name, e.hours::text,
              (SELECT r.hourly_cost::text FROM employee_cost_rates r
                WHERE r.employee_id = e.employee_id AND r.valid_from <= $2
                  AND (r.valid_to IS NULL OR r.valid_to > $2)) AS rate
         FROM work_report_entries e JOIN employees emp ON emp.id = e.employee_id
        WHERE e.work_report_id = $1 ORDER BY e.sort_order, e.id`,
      [id, w.report_date],
    );
    const missing = [...new Set(entries.filter((e) => e.rate === null).map((e) => e.full_name))];
    if (missing.length > 0) {
      throw new BusinessRuleProblem(
        `No hourly cost rate on ${w.report_date} for: ${missing.join(', ')}.`,
        [{ field: 'entries', code: 'noCostRate', message: missing.join(', ') }],
      );
    }
    const equipment = await this.query<
      {
        id: string;
        equipment_id: string;
        label: string;
        usage_hours: string;
        rate: string | null;
      }[]
    >(
      `SELECT q.id, q.equipment_id, eq.internal_code || ' ' || eq.name AS label, q.usage_hours::text,
              eq.internal_hourly_rate::text AS rate
         FROM work_report_equipment q JOIN equipment eq ON eq.id = q.equipment_id
        WHERE q.work_report_id = $1`,
      [id],
    );
    const postingNo = w.posting_no + 1;
    const phaseId = await this.phaseOf(id);
    for (const e of entries) {
      const cost = lineCost(e.hours, e.rate!);
      await this.query(
        'UPDATE work_report_entries SET hourly_cost_snapshot = $2, labor_cost = $3 WHERE id = $1',
        [e.id, e.rate, cost],
      );
      await this.ledger.post({
        projectId: w.project_id,
        phaseId,
        costDate: w.report_date,
        category: 'labor',
        amountNet: cost,
        sourceType: 'work_report_entry',
        sourceId: e.id,
        employeeId: e.employee_id,
        quantity: e.hours,
        unitCode: 'óra',
        description: `${w.report_no}: ${e.full_name}`,
        postingNo,
      });
    }
    for (const q of equipment) {
      const cost = q.rate ? lineCost(q.usage_hours, q.rate) : null;
      await this.query(
        'UPDATE work_report_equipment SET rate_snapshot = $2, cost = $3 WHERE id = $1',
        [q.id, q.rate, cost],
      );
      if (cost && dec(cost).greaterThan(0)) {
        await this.ledger.post({
          projectId: w.project_id,
          phaseId,
          costDate: w.report_date,
          category: 'equipment',
          amountNet: cost,
          sourceType: 'work_report_equipment',
          sourceId: q.id,
          equipmentId: q.equipment_id,
          quantity: q.usage_hours,
          unitCode: 'óra',
          description: `${w.report_no}: ${q.label}`,
          postingNo,
        });
      }
    }
    await this.query(
      `UPDATE work_reports SET status = 'approved', reviewed_at = now(), reviewed_by = $2, rejection_reason = NULL,
              posting_no = $3, costs_posted_at = now(), updated_by = $2, version = version + 1
        WHERE id = $1`,
      [id, this.context.userId, postingNo],
    );
    const total = sum([
      ...entries.map((e) => lineCost(e.hours, e.rate!)),
      ...equipment.filter((q) => q.rate).map((q) => lineCost(q.usage_hours, q.rate!)),
    ]);
    await this.activity.record({
      action: 'work-report.approved',
      entityType: 'work_report',
      entityId: id,
      projectId: w.project_id,
      summary: `${w.report_no} jóváhagyva, ${toFixedString(total)} Ft költség könyvelve`,
    });
    await this.notifyAuthor(w, 'work_report.approved', `Jóváhagyva: ${w.report_no}`, null);
    return this.get(user, id);
  }

  @Transactional()
  async reject(user: AuthUser, id: string, dto: ReasonDto): Promise<WorkReport> {
    const w = await this.lock(id, dto.version);
    await this.access.assertCanAccess(user, w.project_id, 'projects.read');
    if (w.status !== 'submitted') {
      throw new BusinessRuleProblem('Only a submitted report can be rejected.', [
        { field: 'status', code: 'notSubmitted', message: 'Not submitted.' },
      ]);
    }
    await this.query(
      `UPDATE work_reports SET status = 'rejected', reviewed_at = now(), reviewed_by = $2,
              rejection_reason = $3, updated_by = $2, version = version + 1 WHERE id = $1`,
      [id, this.context.userId, dto.reason.trim()],
    );
    await this.activity.record({
      action: 'work-report.rejected',
      entityType: 'work_report',
      entityId: id,
      projectId: w.project_id,
      summary: `${w.report_no} visszaküldve: ${dto.reason.trim()}`,
    });
    await this.notifyAuthor(
      w,
      'work_report.rejected',
      `Visszaküldve: ${w.report_no}`,
      dto.reason.trim(),
    );
    return this.get(user, id);
  }

  /** Undoes an approval: the posted costs are reversed and the report waits for review again. */
  @Transactional()
  async reopen(user: AuthUser, id: string, dto: ReasonDto): Promise<WorkReport> {
    const w = await this.lock(id, dto.version);
    await this.access.assertCanAccess(user, w.project_id, 'projects.read');
    if (w.status !== 'approved') {
      throw new BusinessRuleProblem('Only an approved report can be reopened.', [
        { field: 'status', code: 'notApproved', message: 'Not approved.' },
      ]);
    }
    const reason = dto.reason.trim();
    const entryIds = (
      await this.query<{ id: string }[]>(
        'SELECT id FROM work_report_entries WHERE work_report_id = $1',
        [id],
      )
    ).map((r) => r.id);
    const equipmentIds = (
      await this.query<{ id: string }[]>(
        'SELECT id FROM work_report_equipment WHERE work_report_id = $1',
        [id],
      )
    ).map((r) => r.id);
    await this.ledger.reverseSources('work_report_entry', entryIds, w.posting_no, reason);
    await this.ledger.reverseSources('work_report_equipment', equipmentIds, w.posting_no, reason);
    await this.query(
      'UPDATE work_report_entries SET hourly_cost_snapshot = NULL, labor_cost = NULL WHERE work_report_id = $1',
      [id],
    );
    await this.query(
      'UPDATE work_report_equipment SET rate_snapshot = NULL, cost = NULL WHERE work_report_id = $1',
      [id],
    );
    await this.query(
      `UPDATE work_reports SET status = 'submitted', reviewed_at = NULL, reviewed_by = NULL,
              costs_posted_at = NULL, updated_by = $2, version = version + 1 WHERE id = $1`,
      [id, this.context.userId],
    );
    await this.activity.record({
      action: 'work-report.reopened',
      entityType: 'work_report',
      entityId: id,
      projectId: w.project_id,
      summary: `${w.report_no} jóváhagyása visszavonva: ${reason}`,
    });
    return this.get(user, id);
  }

  // Helpers ---------------------------------------------------------------------------------

  private mayEdit(user: AuthUser, createdBy: string | null): boolean {
    const scope = user.permissions['work-reports.create'];
    return scope === 'all' || (!!scope && createdBy === user.id);
  }

  private assertEditable(user: AuthUser, w: Locked): void {
    if (!this.mayEdit(user, w.created_by)) {
      throw new BusinessRuleProblem('You may change only your own work reports.', [
        { field: 'createdBy', code: 'notOwner', message: 'Not your report.' },
      ]);
    }
    if (!isEditable(w.status)) {
      throw new BusinessRuleProblem('A submitted or approved report cannot be changed.', [
        { field: 'status', code: 'locked', message: 'Not a draft.' },
      ]);
    }
  }

  /** The person who submitted the report and the one who wrote it. */
  private async notifyAuthor(
    w: Locked,
    type: 'work_report.approved' | 'work_report.rejected',
    title: string,
    body: string | null,
  ): Promise<void> {
    const [row] = await this.query<{ submitted_by: string | null }[]>(
      'SELECT submitted_by FROM work_reports WHERE id = $1',
      [w.id],
    );
    await this.notifications.toUsers([row?.submitted_by, w.created_by], {
      type,
      title,
      body: body ?? (await this.projectLabel(w.project_id)),
      entityType: 'work_report',
      entityId: w.id,
      projectId: w.project_id,
    });
  }

  private async projectLabel(projectId: string): Promise<string | null> {
    const [p] = await this.query<{ label: string }[]>(
      "SELECT project_no || ' · ' || name AS label FROM projects WHERE id = $1",
      [projectId],
    );
    return p?.label ?? null;
  }

  private async submitLocked(w: Locked, entryCount: number): Promise<void> {
    if (entryCount === 0) {
      throw new ValidationProblem([
        { field: 'entries', code: 'required', message: 'Record at least one person’s hours.' },
      ]);
    }
    await this.query(
      `UPDATE work_reports SET status = 'submitted', submitted_at = now(), submitted_by = $2,
              updated_by = $2, version = version + 1 WHERE id = $1`,
      [w.id, this.context.userId],
    );
    await this.activity.record({
      action: 'work-report.submitted',
      entityType: 'work_report',
      entityId: w.id,
      projectId: w.project_id,
      summary: `${w.report_no} beküldve jóváhagyásra`,
    });
    await this.notifications.toPermission('work-reports.approve', {
      type: 'work_report.submitted',
      title: `Jóváhagyásra vár: ${w.report_no}`,
      body: await this.projectLabel(w.project_id),
      entityType: 'work_report',
      entityId: w.id,
      projectId: w.project_id,
    });
  }

  private async lock(id: string, version?: number): Promise<Locked> {
    const [w] = await this.query<Locked[]>(
      `SELECT id, report_no, project_id, report_date::text, status, created_by, posting_no, version
         FROM work_reports WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!w) throw new NotFoundException('Work report not found.');
    if (version !== undefined && w.version !== version) throw new StaleVersionProblem();
    return w;
  }

  private async phaseOf(id: string): Promise<string | null> {
    const [r] = await this.query<{ phase_id: string | null }[]>(
      'SELECT phase_id FROM work_reports WHERE id = $1',
      [id],
    );
    return r?.phase_id ?? null;
  }

  /** The project is open and visible; people, equipment and materials exist; own scope reports oneself. */
  private async assertContent(user: AuthUser, dto: SaveWorkReportDto): Promise<void> {
    if (!user.permissions['work-reports.create']) {
      throw new BusinessRuleProblem('You may not record work reports.');
    }
    await this.access.assertCanAccess(user, dto.projectId, 'projects.read');
    const [p] = await this.query<{ category: string }[]>(
      `SELECT s.category FROM projects p JOIN project_statuses s ON s.id = p.status_id WHERE p.id = $1`,
      [dto.projectId],
    );
    if (p && (p.category === 'closed' || p.category === 'cancelled')) {
      throw new BusinessRuleProblem('The project is closed.', [
        { field: 'projectId', code: 'projectClosed', message: 'Closed project.' },
      ]);
    }
    if (dto.phaseId) {
      const [ph] = await this.query<unknown[]>(
        'SELECT 1 FROM project_phases WHERE id = $1 AND project_id = $2',
        [dto.phaseId, dto.projectId],
      );
      if (!ph) {
        throw new ValidationProblem([
          { field: 'phaseId', code: 'notFound', message: 'Phase not found on this project.' },
        ]);
      }
    }
    const errors: { field: string; code: string; message: string }[] = [];
    const ownOnly = user.permissions['work-reports.create'] !== 'all';
    for (const [i, e] of dto.entries.entries()) {
      if (ownOnly && e.employeeId !== user.employeeId) {
        errors.push({
          field: `entries.${i}.employeeId`,
          code: 'notOwn',
          message: 'You may record only your own hours.',
        });
      }
      if (!e.hours && !(e.startTime && e.endTime)) {
        errors.push({
          field: `entries.${i}.hours`,
          code: 'required',
          message: 'Give the hours or the start and end times.',
        });
      } else if (!e.hours && !hoursBetween(e.startTime!, e.endTime!, e.breakMinutes ?? 0)) {
        errors.push({
          field: `entries.${i}.endTime`,
          code: 'range',
          message: 'The end must be after the start and the break.',
        });
      } else if (e.hours && (dec(e.hours).lessThanOrEqualTo(0) || dec(e.hours).greaterThan(24))) {
        errors.push({ field: `entries.${i}.hours`, code: 'range', message: '0–24 hours.' });
      }
      if ((e.startTime && !e.endTime) || (!e.startTime && e.endTime)) {
        errors.push({
          field: `entries.${i}.endTime`,
          code: 'required',
          message: 'Give both times or neither.',
        });
      }
    }
    const employees = [...new Set(dto.entries.map((e) => e.employeeId))];
    if (employees.length > 0) {
      const found = await this.query<{ id: string }[]>(
        'SELECT id FROM employees WHERE id = ANY($1::uuid[])',
        [employees],
      );
      const known = new Set(found.map((r) => r.id));
      dto.entries.forEach((e, i) => {
        if (!known.has(e.employeeId)) {
          errors.push({
            field: `entries.${i}.employeeId`,
            code: 'notFound',
            message: 'Unknown employee.',
          });
        }
      });
    }
    const equipmentIds = [...new Set((dto.equipment ?? []).map((q) => q.equipmentId))];
    if (equipmentIds.length > 0) {
      const found = await this.query<{ id: string }[]>(
        'SELECT id FROM equipment WHERE id = ANY($1::uuid[])',
        [equipmentIds],
      );
      const known = new Set(found.map((r) => r.id));
      (dto.equipment ?? []).forEach((q, i) => {
        if (!known.has(q.equipmentId)) {
          errors.push({
            field: `equipment.${i}.equipmentId`,
            code: 'notFound',
            message: 'Unknown equipment.',
          });
        }
        if (dec(q.usageHours).lessThanOrEqualTo(0) || dec(q.usageHours).greaterThan(24)) {
          errors.push({
            field: `equipment.${i}.usageHours`,
            code: 'range',
            message: '0–24 hours.',
          });
        }
      });
    }
    const materialIds = [
      ...new Set((dto.materials ?? []).flatMap((m) => (m.materialId ? [m.materialId] : []))),
    ];
    if (materialIds.length > 0) {
      const found = await this.query<{ id: string }[]>(
        'SELECT id FROM materials WHERE id = ANY($1::uuid[])',
        [materialIds],
      );
      const known = new Set(found.map((r) => r.id));
      (dto.materials ?? []).forEach((m, i) => {
        if (m.materialId && !known.has(m.materialId)) {
          errors.push({
            field: `materials.${i}.materialId`,
            code: 'notFound',
            message: 'Unknown material.',
          });
        }
      });
    }
    if (errors.length > 0) throw new ValidationProblem(errors);
  }

  private async writeLines(id: string, dto: SaveWorkReportDto): Promise<void> {
    for (const [i, e] of dto.entries.entries()) {
      const hours =
        e.hours !== undefined && e.hours !== null && e.hours !== ''
          ? toFixedString(e.hours)
          : hoursBetween(e.startTime!, e.endTime!, e.breakMinutes ?? 0)!;
      await this.query(
        `INSERT INTO work_report_entries
           (work_report_id, employee_id, start_time, end_time, break_minutes, hours, description, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          id,
          e.employeeId,
          e.startTime ?? null,
          e.endTime ?? null,
          e.breakMinutes ?? 0,
          hours,
          clean(e.description) ?? null,
          i,
        ],
      );
    }
    for (const [i, m] of (dto.materials ?? []).entries()) {
      await this.query(
        `INSERT INTO work_report_materials (work_report_id, material_id, description, quantity, unit_code, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, m.materialId ?? null, m.description.trim(), m.quantity, m.unitCode.trim(), i],
      );
    }
    for (const [i, q] of (dto.equipment ?? []).entries()) {
      await this.query(
        `INSERT INTO work_report_equipment (work_report_id, equipment_id, usage_hours, sort_order)
         VALUES ($1, $2, $3, $4)`,
        [id, q.equipmentId, q.usageHours, i],
      );
    }
  }
}

function toSummary(r: ReportRow, costs: boolean): WorkReportSummary {
  return {
    id: r.id,
    reportNo: r.report_no,
    project: { id: r.project_id, projectNo: r.project_no, name: r.project_name },
    phase: r.phase_id ? { id: r.phase_id, name: r.phase_name ?? '' } : null,
    reportDate: r.report_date,
    status: r.status,
    description: r.description,
    totalHours: toFixedString(r.total_hours),
    people: r.people,
    createdBy: r.created_by ? { id: r.created_by, fullName: r.created_by_name ?? '' } : null,
    submittedAt: r.submitted_at?.toISOString() ?? null,
    postedCost: costs && r.posted_cost !== null ? toFixedString(r.posted_cost) : null,
  };
}
