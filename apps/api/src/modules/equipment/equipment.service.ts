import { randomBytes } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  EquipmentAssignment,
  EquipmentCondition,
  EquipmentDetail,
  EquipmentStatus,
  EquipmentSummary,
  Equipment,
  ListResponse,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams, clean, containsPattern, searchCondition } from '../../common/database/sql.js';
import {
  BusinessRuleProblem,
  ConflictProblem,
  ValidationProblem,
} from '../../common/errors/problem.exception.js';
import { pageOffset, parseSort, toListResponse } from '../../common/pagination/pagination.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectAccessPolicy } from '../access-control/project-access.policy.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import type {
  AssignEquipmentDto,
  ChangeEquipmentStatusDto,
  CreateEquipmentDto,
  EquipmentQueryDto,
  ReturnEquipmentDto,
  UpdateEquipmentDto,
} from './equipment.dto.js';
import { deriveStatus } from './equipment-rules.js';
import { EquipmentServiceRecords } from './equipment-service-records.service.js';
import { EquipmentStatusService } from './equipment-status.service.js';

interface EquipmentRow {
  id: string;
  internal_code: string;
  name: string;
  category_id: string | null;
  category_name: string | null;
  manufacturer: string | null;
  model: string | null;
  serial_number: string | null;
  status: EquipmentStatus;
  condition: EquipmentCondition;
  a_id: string | null;
  a_assigned_at: Date | null;
  a_expected: string | null;
  a_overdue: boolean | null;
  a_project_id: string | null;
  a_project_no: string | null;
  a_project_name: string | null;
  a_employee_id: string | null;
  a_employee_name: string | null;
  next_due: string | null;
  maintenance_due: boolean | null;
  open_service_count: number;
  purchase_date: string | null;
  purchase_price: string | null;
  home_warehouse_id: string | null;
  home_warehouse_name: string | null;
  storage_location: string | null;
  internal_hourly_rate: string | null;
  internal_daily_rate: string | null;
  qr_token: string;
  notes: string | null;
  created_at: Date;
  updated_at: Date;
  version: number;
}

const TODAY = `(now() AT TIME ZONE 'Europe/Budapest')::date`;

const COLUMNS_SQL = `
         e.id, e.internal_code, e.name, e.category_id, c.name AS category_name, e.manufacturer, e.model,
         e.serial_number, e.status, e.condition,
         a.id AS a_id, a.assigned_at AS a_assigned_at, a.expected_return_at::text AS a_expected,
         (a.expected_return_at < ${TODAY}) AS a_overdue,
         a.project_id AS a_project_id, p.project_no AS a_project_no, p.name AS a_project_name,
         a.employee_id AS a_employee_id, emp.full_name AS a_employee_name,
         mp.next_due::text AS next_due, (mp.next_due <= ${TODAY}) AS maintenance_due,
         (SELECT count(*)::int FROM equipment_service_records s
           WHERE s.equipment_id = e.id AND s.status IN ('open', 'in_progress')) AS open_service_count,
         e.purchase_date::text, e.purchase_price::text, e.home_warehouse_id, w.name AS home_warehouse_name,
         e.storage_location, e.internal_hourly_rate::text, e.internal_daily_rate::text, e.qr_token, e.notes,
         e.created_at, e.updated_at, e.version`;

const FROM = `
    FROM equipment e
    LEFT JOIN equipment_categories c ON c.id = e.category_id
    LEFT JOIN warehouses w ON w.id = e.home_warehouse_id
    LEFT JOIN equipment_assignments a ON a.equipment_id = e.id AND a.returned_at IS NULL
    LEFT JOIN projects p ON p.id = a.project_id
    LEFT JOIN employees emp ON emp.id = a.employee_id
    LEFT JOIN LATERAL (
      SELECT min(next_due_at) AS next_due FROM equipment_maintenance_plans
       WHERE equipment_id = e.id AND is_active) mp ON TRUE`;

const SORTABLE = {
  name: 'e.name',
  internalCode: 'e.internal_code',
  status: 'e.status',
  category: 'c.name',
  nextMaintenance: 'mp.next_due',
} as const;

/** Editable columns of `equipment`, by request field. */
const COLUMNS = {
  internalCode: 'internal_code',
  name: 'name',
  categoryId: 'category_id',
  manufacturer: 'manufacturer',
  model: 'model',
  serialNumber: 'serial_number',
  purchaseDate: 'purchase_date',
  purchasePrice: 'purchase_price',
  condition: 'condition',
  homeWarehouseId: 'home_warehouse_id',
  storageLocation: 'storage_location',
  internalHourlyRate: 'internal_hourly_rate',
  internalDailyRate: 'internal_daily_rate',
  notes: 'notes',
} as const satisfies Partial<Record<keyof CreateEquipmentDto, string>>;

const STATUS_LABELS: Record<EquipmentStatus, string> = {
  available: 'elérhető',
  assigned: 'kiadva',
  in_maintenance: 'karbantartás alatt',
  in_repair: 'javítás alatt',
  retired: 'selejtezve',
  lost: 'elveszett',
};

/**
 * The equipment register and assignments (W11). Assign, transfer and return lock the
 * equipment row; the item's status always follows from its open assignment and the
 * service work in progress ({@link deriveStatus}), except retired and lost, which are set
 * by hand.
 */
@Injectable()
export class EquipmentService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly access: ProjectAccessPolicy,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
    private readonly records: EquipmentServiceRecords,
    private readonly statuses: EquipmentStatusService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  static seesCosts(user: AuthUser): boolean {
    return !!user.permissions['finance.read'] || !!user.permissions['equipment.manage'];
  }

  /**
   * Scope `all` sees every item; `assigned` sees what is out with the user's employee
   * record or on a project the user can see.
   */
  private visibility(user: AuthUser, params: SqlParams): string {
    const scope = user.permissions['equipment.read'];
    if (!scope) return 'FALSE';
    if (scope === 'all') return 'TRUE';
    const projects = this.access.condition(user, 'projects.read', 'vp', params);
    const own = user.employeeId ? `a.employee_id = ${params.add(user.employeeId)} OR ` : '';
    return `(a.id IS NOT NULL AND (${own}EXISTS (
      SELECT 1 FROM projects vp WHERE vp.id = a.project_id AND vp.deleted_at IS NULL AND ${projects})))`;
  }

  async list(user: AuthUser, q: EquipmentQueryDto): Promise<ListResponse<EquipmentSummary>> {
    const params = new SqlParams();
    const where = [this.visibility(user, params)];
    if (q.status) where.push(`e.status = ${params.add(q.status)}`);
    if (q.projectId) where.push(`a.project_id = ${params.add(q.projectId)}`);
    if (q.employeeId) where.push(`a.employee_id = ${params.add(q.employeeId)}`);
    if (q.maintenanceDue) where.push(`mp.next_due <= ${TODAY} + 7`);
    if (q.categoryId) {
      where.push(`e.category_id IN (
        WITH RECURSIVE down AS (
          SELECT id FROM equipment_categories WHERE id = ${params.add(q.categoryId)}
          UNION ALL
          SELECT c2.id FROM equipment_categories c2 JOIN down ON c2.parent_id = down.id
        ) SELECT id FROM down)`);
    }
    if (q.search?.trim()) {
      const term = q.search.trim();
      const like = params.add(containsPattern(term));
      where.push(`(${searchCondition('e.name', term, params)} OR e.internal_code ILIKE ${like}
        OR e.serial_number ILIKE ${like} OR e.manufacturer ILIKE ${like} OR e.model ILIKE ${like})`);
    }
    const order = parseSort(q.sort, SORTABLE, [{ column: 'e.name', direction: 'ASC' }])
      .map((t) => `${t.column} ${t.direction} NULLS LAST`)
      .join(', ');
    const rows = await this.query<(EquipmentRow & { total: string })[]>(
      `SELECT count(*) OVER () AS total, ${COLUMNS_SQL} ${FROM}
        WHERE ${where.join(' AND ')}
        ORDER BY ${order}, e.id
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    return toListResponse(rows.map(toSummary), rows[0] ? Number(rows[0].total) : 0, q);
  }

  async get(user: AuthUser, id: string): Promise<EquipmentDetail> {
    const params = new SqlParams();
    const idParam = params.add(id);
    const [row] = await this.query<EquipmentRow[]>(
      `SELECT ${COLUMNS_SQL} ${FROM} WHERE e.id = ${idParam} AND ${this.visibility(user, params)}`,
      params.values,
    );
    if (!row) throw new NotFoundException('Equipment not found.');
    const costs = EquipmentService.seesCosts(user);
    return {
      ...toEquipment(row, costs),
      assignments: await this.assignments(id),
      maintenancePlans: await this.records.plans(id),
      serviceRecords: await this.records.list(id, costs),
    };
  }

  /** The QR label's lookup: the item's id. */
  async idByQrToken(user: AuthUser, token: string): Promise<{ id: string }> {
    const [row] = await this.query<{ id: string }[]>(
      'SELECT id FROM equipment WHERE qr_token = $1',
      [token],
    );
    if (!row) throw new NotFoundException('Equipment not found.');
    await this.get(user, row.id);
    return { id: row.id };
  }

  @Transactional()
  async create(user: AuthUser, dto: CreateEquipmentDto): Promise<EquipmentDetail> {
    await this.assertReferences(dto, null);
    const fields = Object.entries(COLUMNS).filter(([k]) => k in dto);
    const values = fields.map(([k]) => normalise(k, dto[k as keyof CreateEquipmentDto]));
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO equipment (${fields.map(([, c]) => c).join(', ')}, qr_token, created_by, updated_by)
       VALUES (${fields.map((_, i) => `$${i + 1}`).join(', ')}, $${fields.length + 1}, $${fields.length + 2}, $${fields.length + 2})
       RETURNING id`,
      [...values, randomBytes(16).toString('base64url'), this.context.userId],
    );
    await this.activity.record({
      action: 'equipment.created',
      entityType: 'equipment',
      entityId: row!.id,
      summary: `Eszköz felvéve: ${dto.internalCode.trim()} ${dto.name.trim()}`,
    });
    return this.get(user, row!.id);
  }

  @Transactional()
  async update(user: AuthUser, id: string, dto: UpdateEquipmentDto): Promise<EquipmentDetail> {
    const e = await this.statuses.lock(id, dto.version);
    await this.assertReferences(dto, id);
    const params = new SqlParams();
    const sets = Object.entries(COLUMNS)
      .filter(([k]) => k in dto && dto[k as keyof UpdateEquipmentDto] !== undefined)
      .map(([k, c]) => `${c} = ${params.add(normalise(k, dto[k as keyof UpdateEquipmentDto]))}`);
    if (sets.length > 0) {
      await this.query(
        `UPDATE equipment SET ${sets.join(', ')}, updated_by = ${params.add(this.context.userId)},
                version = version + 1 WHERE id = ${params.add(id)}`,
        params.values,
      );
      await this.activity.record({
        action: 'equipment.updated',
        entityType: 'equipment',
        entityId: id,
        summary: `Eszköz módosítva: ${e.internal_code} ${e.name}`,
      });
    }
    return this.get(user, id);
  }

  /** Retire, mark lost, or bring a retired or lost item back. */
  @Transactional()
  async changeStatus(
    user: AuthUser,
    id: string,
    dto: ChangeEquipmentStatusDto,
  ): Promise<EquipmentDetail> {
    const e = await this.statuses.lock(id, dto.version);
    const open = await this.statuses.openAssignment(id);
    let status: EquipmentStatus = dto.status;
    if (dto.status === 'available') {
      if (e.status !== 'retired' && e.status !== 'lost') {
        throw new BusinessRuleProblem('Only a retired or lost item can be brought back.', [
          { field: 'status', code: 'notRetired', message: 'The item is in use.' },
        ]);
      }
      status = deriveStatus({
        current: 'available',
        hasOpenAssignment: !!open,
        inProgress: await this.statuses.inProgressKinds(id),
      });
    } else if (open && dto.status === 'retired') {
      throw new BusinessRuleProblem('Return the item before retiring it.', [
        { field: 'status', code: 'assigned', message: 'The item is assigned.' },
      ]);
    }
    if (status === e.status) return this.get(user, id);
    // A lost item is not out with anyone any more.
    if (open && dto.status === 'lost') {
      await this.query(
        `UPDATE equipment_assignments SET returned_at = now(), condition_in = 'unusable',
                return_notes = $2, updated_by = $3, version = version + 1 WHERE id = $1`,
        [open.id, clean(dto.reason) ?? 'Elveszett', this.context.userId],
      );
    }
    await this.statuses.set(id, status);
    await this.activity.record({
      action: 'equipment.status-changed',
      entityType: 'equipment',
      entityId: id,
      projectId: open?.project_id ?? undefined,
      summary: `${e.internal_code} ${e.name}: ${STATUS_LABELS[e.status]} → ${STATUS_LABELS[status]}${
        clean(dto.reason) ? ` (${clean(dto.reason)})` : ''
      }`,
    });
    return this.get(user, id);
  }

  /** Only an item without history can be deleted; others are retired. */
  @Transactional()
  async remove(id: string): Promise<void> {
    const [row] = await this.query<{ name: string; internal_code: string; used: boolean }[]>(
      `SELECT name, internal_code,
              EXISTS (SELECT 1 FROM equipment_assignments WHERE equipment_id = e.id)
           OR EXISTS (SELECT 1 FROM equipment_service_records WHERE equipment_id = e.id)
           OR EXISTS (SELECT 1 FROM project_cost_entries WHERE equipment_id = e.id) AS used
         FROM equipment e WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!row) throw new NotFoundException('Equipment not found.');
    if (row.used) {
      throw new BusinessRuleProblem('The item has history; retire it instead.', [
        { field: 'id', code: 'inUse', message: 'The item has history.' },
      ]);
    }
    await this.query('DELETE FROM equipment WHERE id = $1', [id]);
    await this.activity.record({
      action: 'equipment.deleted',
      entityType: 'equipment',
      entityId: id,
      summary: `Eszköz törölve: ${row.internal_code} ${row.name}`,
    });
  }

  // Assignments ---------------------------------------------------------------------------

  @Transactional()
  async assign(user: AuthUser, id: string, dto: AssignEquipmentDto): Promise<EquipmentDetail> {
    const e = await this.statuses.lock(id, dto.version);
    if (e.status !== 'available') {
      throw new BusinessRuleProblem(`The item is ${STATUS_LABELS[e.status]}.`, [
        { field: 'status', code: 'notAvailable', message: 'The item is not available.' },
      ]);
    }
    const target = await this.assertTarget(user, dto);
    const condition = dto.condition ?? e.condition;
    await this.insertAssignment(id, dto, condition, null);
    await this.query(
      `UPDATE equipment SET status = 'assigned', condition = $2, updated_by = $3, version = version + 1
        WHERE id = $1`,
      [id, condition, this.context.userId],
    );
    await this.activity.record({
      action: 'equipment.assigned',
      entityType: 'equipment',
      entityId: id,
      projectId: dto.projectId ?? undefined,
      summary: `${e.internal_code} ${e.name} kiadva: ${target}`,
    });
    return this.get(user, id);
  }

  /** Closes the open assignment and opens the next one in the same step. */
  @Transactional()
  async transfer(user: AuthUser, id: string, dto: AssignEquipmentDto): Promise<EquipmentDetail> {
    const e = await this.statuses.lock(id, dto.version);
    const open = await this.statuses.openAssignment(id);
    if (!open) {
      throw new BusinessRuleProblem('The item is not assigned; assign it instead.', [
        { field: 'status', code: 'notAssigned', message: 'Not assigned.' },
      ]);
    }
    if (
      (dto.projectId ?? null) === open.project_id &&
      (dto.employeeId ?? null) === open.employee_id
    ) {
      throw new ValidationProblem([
        { field: 'projectId', code: 'sameTarget', message: 'The item is already there.' },
      ]);
    }
    const target = await this.assertTarget(user, dto);
    const condition = dto.condition ?? e.condition;
    await this.query(
      `UPDATE equipment_assignments SET returned_at = now(), condition_in = $2, return_notes = 'Átadva',
              updated_by = $3, version = version + 1 WHERE id = $1`,
      [open.id, condition, this.context.userId],
    );
    await this.insertAssignment(id, dto, condition, open.id);
    await this.query(
      `UPDATE equipment SET condition = $2, updated_by = $3, version = version + 1 WHERE id = $1`,
      [id, condition, this.context.userId],
    );
    await this.activity.record({
      action: 'equipment.transferred',
      entityType: 'equipment',
      entityId: id,
      projectId: dto.projectId ?? open.project_id ?? undefined,
      summary: `${e.internal_code} ${e.name} átadva: ${target}`,
    });
    return this.get(user, id);
  }

  @Transactional()
  async returnItem(user: AuthUser, id: string, dto: ReturnEquipmentDto): Promise<EquipmentDetail> {
    const e = await this.statuses.lock(id, dto.version);
    const open = await this.statuses.openAssignment(id);
    if (!open) {
      throw new BusinessRuleProblem('The item is not assigned.', [
        { field: 'status', code: 'notAssigned', message: 'Not assigned.' },
      ]);
    }
    await this.query(
      `UPDATE equipment_assignments SET returned_at = now(), condition_in = $2, return_notes = $3,
              updated_by = $4, version = version + 1 WHERE id = $1`,
      [open.id, dto.condition, clean(dto.notes) ?? null, this.context.userId],
    );
    await this.query(
      `UPDATE equipment SET condition = $2, updated_by = $3, version = version + 1 WHERE id = $1`,
      [id, dto.condition, this.context.userId],
    );
    await this.statuses.sync(id);
    await this.activity.record({
      action: 'equipment.returned',
      entityType: 'equipment',
      entityId: id,
      projectId: open.project_id ?? undefined,
      summary: `${e.internal_code} ${e.name} visszavéve`,
    });
    return this.get(user, id);
  }

  private async insertAssignment(
    equipmentId: string,
    dto: AssignEquipmentDto,
    condition: EquipmentCondition,
    fromId: string | null,
  ): Promise<void> {
    await this.query(
      `INSERT INTO equipment_assignments
         (equipment_id, project_id, employee_id, expected_return_at, condition_out, transferred_from_id,
          notes, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)`,
      [
        equipmentId,
        dto.projectId ?? null,
        dto.employeeId ?? null,
        dto.expectedReturnAt ?? null,
        condition,
        fromId,
        clean(dto.notes) ?? null,
        this.context.userId,
      ],
    );
  }

  /** The project must be visible and open, the employee active; returns a description. */
  private async assertTarget(user: AuthUser, dto: AssignEquipmentDto): Promise<string> {
    if (!dto.projectId && !dto.employeeId) {
      throw new ValidationProblem([
        { field: 'projectId', code: 'required', message: 'Choose a project or an employee.' },
      ]);
    }
    const parts: string[] = [];
    if (dto.projectId) {
      await this.access.assertCanAccess(user, dto.projectId, 'projects.read');
      const [p] = await this.query<{ project_no: string; category: string }[]>(
        `SELECT p.project_no, s.category FROM projects p JOIN project_statuses s ON s.id = p.status_id
          WHERE p.id = $1`,
        [dto.projectId],
      );
      if (p && (p.category === 'closed' || p.category === 'cancelled')) {
        throw new BusinessRuleProblem('The project is closed.', [
          { field: 'projectId', code: 'projectClosed', message: 'Closed project.' },
        ]);
      }
      parts.push(p?.project_no ?? '');
    }
    if (dto.employeeId) {
      const [emp] = await this.query<{ full_name: string; is_active: boolean }[]>(
        'SELECT full_name, is_active FROM employees WHERE id = $1',
        [dto.employeeId],
      );
      if (!emp?.is_active) {
        throw new ValidationProblem([
          { field: 'employeeId', code: 'notFound', message: 'Unknown or inactive employee.' },
        ]);
      }
      parts.push(emp.full_name);
    }
    return parts.join(', ');
  }

  private async assignments(id: string): Promise<EquipmentAssignment[]> {
    const rows = await this.query<
      {
        id: string;
        project_id: string | null;
        project_no: string | null;
        project_name: string | null;
        employee_id: string | null;
        employee_name: string | null;
        assigned_at: Date;
        expected_return_at: string | null;
        returned_at: Date | null;
        condition_out: EquipmentCondition;
        condition_in: EquipmentCondition | null;
        transferred_from_id: string | null;
        notes: string | null;
        return_notes: string | null;
        created_by: string | null;
        created_by_name: string | null;
      }[]
    >(
      `SELECT a.id, a.project_id, p.project_no, p.name AS project_name, a.employee_id,
              emp.full_name AS employee_name, a.assigned_at, a.expected_return_at::text, a.returned_at,
              a.condition_out, a.condition_in, a.transferred_from_id, a.notes, a.return_notes,
              a.created_by, u.full_name AS created_by_name
         FROM equipment_assignments a
         LEFT JOIN projects p ON p.id = a.project_id
         LEFT JOIN employees emp ON emp.id = a.employee_id
         LEFT JOIN users u ON u.id = a.created_by
        WHERE a.equipment_id = $1
        ORDER BY a.assigned_at DESC, a.id DESC
        LIMIT 100`,
      [id],
    );
    return rows.map((r) => ({
      id: r.id,
      project: r.project_id
        ? { id: r.project_id, projectNo: r.project_no ?? '', name: r.project_name ?? '' }
        : null,
      employee: r.employee_id ? { id: r.employee_id, fullName: r.employee_name ?? '' } : null,
      assignedAt: r.assigned_at.toISOString(),
      expectedReturnAt: r.expected_return_at,
      returnedAt: r.returned_at?.toISOString() ?? null,
      conditionOut: r.condition_out,
      conditionIn: r.condition_in,
      transferredFromId: r.transferred_from_id,
      notes: r.notes,
      returnNotes: r.return_notes,
      createdBy: r.created_by ? { id: r.created_by, fullName: r.created_by_name ?? '' } : null,
    }));
  }

  private async assertReferences(dto: Partial<CreateEquipmentDto>, id: string | null) {
    const errors: { field: string; code: string; message: string }[] = [];
    if (dto.internalCode !== undefined) {
      const [clash] = await this.query<unknown[]>(
        `SELECT 1 FROM equipment WHERE lower(internal_code) = lower($1) AND ($2::uuid IS NULL OR id <> $2)`,
        [dto.internalCode.trim(), id],
      );
      if (clash) {
        throw new ConflictProblem('This internal code is already used.', [
          { field: 'internalCode', code: 'taken', message: 'Code already used.' },
        ]);
      }
    }
    if (clean(dto.serialNumber)) {
      const [clash] = await this.query<unknown[]>(
        `SELECT 1 FROM equipment WHERE lower(serial_number) = lower($1) AND ($2::uuid IS NULL OR id <> $2)`,
        [clean(dto.serialNumber), id],
      );
      if (clash) {
        throw new ConflictProblem('This serial number is already registered.', [
          { field: 'serialNumber', code: 'taken', message: 'Serial number already registered.' },
        ]);
      }
    }
    if (dto.categoryId) {
      const [c] = await this.query<unknown[]>('SELECT 1 FROM equipment_categories WHERE id = $1', [
        dto.categoryId,
      ]);
      if (!c) errors.push({ field: 'categoryId', code: 'notFound', message: 'Unknown category.' });
    }
    if (dto.homeWarehouseId) {
      const [w] = await this.query<unknown[]>('SELECT 1 FROM warehouses WHERE id = $1', [
        dto.homeWarehouseId,
      ]);
      if (!w) {
        errors.push({ field: 'homeWarehouseId', code: 'notFound', message: 'Unknown warehouse.' });
      }
    }
    if (errors.length > 0) throw new ValidationProblem(errors);
  }
}

/** Trims text and turns empty strings into null. */
function normalise(key: string, value: unknown): unknown {
  if (key === 'internalCode' || key === 'name')
    return typeof value === 'string' ? value.trim() : value;
  return clean(value) ?? null;
}

function toSummary(r: EquipmentRow): EquipmentSummary {
  return {
    id: r.id,
    internalCode: r.internal_code,
    name: r.name,
    category: r.category_id ? { id: r.category_id, name: r.category_name ?? '' } : null,
    manufacturer: r.manufacturer,
    model: r.model,
    serialNumber: r.serial_number,
    status: r.status,
    condition: r.condition,
    currentAssignment: r.a_id
      ? {
          id: r.a_id,
          assignedAt: r.a_assigned_at!.toISOString(),
          expectedReturnAt: r.a_expected,
          overdue: !!r.a_overdue,
          project: r.a_project_id
            ? { id: r.a_project_id, projectNo: r.a_project_no ?? '', name: r.a_project_name ?? '' }
            : null,
          employee: r.a_employee_id
            ? { id: r.a_employee_id, fullName: r.a_employee_name ?? '' }
            : null,
        }
      : null,
    nextMaintenanceAt: r.next_due,
    maintenanceDue: !!r.maintenance_due,
    openServiceCount: r.open_service_count,
  };
}

function toEquipment(r: EquipmentRow, costs: boolean): Equipment {
  return {
    ...toSummary(r),
    purchaseDate: r.purchase_date,
    purchasePrice: costs ? r.purchase_price : null,
    homeWarehouse: r.home_warehouse_id
      ? { id: r.home_warehouse_id, name: r.home_warehouse_name ?? '' }
      : null,
    storageLocation: r.storage_location,
    internalHourlyRate: costs ? r.internal_hourly_rate : null,
    internalDailyRate: costs ? r.internal_daily_rate : null,
    qrToken: r.qr_token,
    notes: r.notes,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
    version: r.version,
  };
}
