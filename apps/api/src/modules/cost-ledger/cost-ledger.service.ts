import { Injectable, NotFoundException } from '@nestjs/common';
import {
  COST_CATEGORIES,
  type ActualCosts,
  type CostCategory,
  type CostEntry,
  type CostSource,
  type ListResponse,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams } from '../../common/database/sql.js';
import { dec, sum, toFixedString } from '../../common/decimal/decimal.js';
import { BusinessRuleProblem, ValidationProblem } from '../../common/errors/problem.exception.js';
import { pageOffset, toListResponse } from '../../common/pagination/pagination.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectAccessPolicy } from '../access-control/project-access.policy.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import type { CostEntryQueryDto, ManualCostDto } from './cost-ledger.dto.js';

/** A posting into the ledger by the module that owns the source. */
export interface CostPosting {
  projectId: string;
  phaseId: string | null;
  /** Business date (Europe/Budapest). */
  costDate: string;
  category: CostCategory;
  amountNet: string;
  sourceType: CostSource;
  sourceId: string;
  description: string;
  materialId?: string | null;
  quantity?: string | null;
  unitCode?: string | null;
  employeeId?: string | null;
  equipmentId?: string | null;
  /** Which approval of the source this is; a source re-posted after a reversal counts up. */
  postingNo?: number;
}

interface EntryRow {
  id: string;
  cost_date: string;
  category: CostCategory;
  amount_net: string;
  phase_id: string | null;
  phase_name: string | null;
  material_id: string | null;
  sku: string | null;
  material_name: string | null;
  material_unit: string | null;
  quantity: string | null;
  unit_code: string | null;
  employee_id: string | null;
  employee_name: string | null;
  source_type: CostSource;
  source_id: string;
  reversal_of_id: string | null;
  reversed: boolean;
  description: string;
  created_at: Date;
  created_by: string | null;
  created_by_name: string | null;
}

/**
 * The project cost ledger (docs/architecture.md 4.0, 4.12): the only source of actual cost.
 * Append-only; every posting names its source, which can be posted only once.
 */
@Injectable()
export class CostLedgerService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly access: ProjectAccessPolicy,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  /** Called by the module that owns the source, inside its transaction. */
  async post(p: CostPosting): Promise<string> {
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO project_cost_entries
         (project_id, phase_id, cost_date, category, amount_net, material_id, quantity, unit_code,
          employee_id, equipment_id, source_type, source_id, description, created_by, posting_no)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
      [
        p.projectId,
        p.phaseId,
        p.costDate,
        p.category,
        p.amountNet,
        p.materialId ?? null,
        p.quantity ?? null,
        p.unitCode ?? null,
        p.employeeId ?? null,
        p.equipmentId ?? null,
        p.sourceType,
        p.sourceId,
        p.description,
        this.context.userId,
        p.postingNo ?? 1,
      ],
    );
    return row!.id;
  }

  /**
   * Reverses every not yet reversed posting of the given sources (one posting number),
   * e.g. when a work report's approval is undone or an expense is voided.
   */
  async reverseSources(
    sourceType: CostSource,
    sourceIds: string[],
    postingNo: number,
    reason: string,
  ): Promise<number> {
    if (sourceIds.length === 0) return 0;
    const rows = await this.query<unknown[]>(
      `INSERT INTO project_cost_entries
         (project_id, phase_id, cost_date, category, amount_net, material_id, quantity, unit_code,
          employee_id, equipment_id, source_type, source_id, reversal_of_id, description, created_by, posting_no)
       SELECT c.project_id, c.phase_id, (now() AT TIME ZONE 'Europe/Budapest')::date, c.category, -c.amount_net,
              c.material_id, -c.quantity, c.unit_code, c.employee_id, c.equipment_id, c.source_type, c.source_id,
              c.id, left('Sztornó: ' || c.description || ' (' || $4 || ')', 500), $5, c.posting_no
         FROM project_cost_entries c
        WHERE c.source_type = $1 AND c.source_id = ANY($2::uuid[]) AND c.posting_no = $3
          AND c.reversal_of_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM project_cost_entries r WHERE r.reversal_of_id = c.id)
       RETURNING id`,
      [sourceType, sourceIds, postingNo, reason, this.context.userId],
    );
    return rows.length;
  }

  async list(
    user: AuthUser,
    projectId: string,
    q: CostEntryQueryDto,
  ): Promise<ListResponse<CostEntry>> {
    await this.access.assertCanAccess(user, projectId, 'finance.read');
    const params = new SqlParams();
    const where = [`c.project_id = ${params.add(projectId)}`];
    if (q.category) where.push(`c.category = ${params.add(q.category)}`);
    if (q.phaseId) where.push(`c.phase_id = ${params.add(q.phaseId)}`);
    const rows = await this.query<(EntryRow & { total: string })[]>(
      `SELECT c.id, c.cost_date::text, c.category, c.amount_net::text, c.phase_id, ph.name AS phase_name,
              c.material_id, m.sku, m.name AS material_name, mu.code AS material_unit,
              c.quantity::text, c.unit_code, c.employee_id, e.full_name AS employee_name,
              c.source_type, c.source_id, c.reversal_of_id,
              EXISTS (SELECT 1 FROM project_cost_entries r WHERE r.reversal_of_id = c.id) AS reversed,
              c.description, c.created_at, c.created_by, u.full_name AS created_by_name,
              count(*) OVER () AS total
         FROM project_cost_entries c
         LEFT JOIN project_phases ph ON ph.id = c.phase_id
         LEFT JOIN materials m ON m.id = c.material_id
         LEFT JOIN units mu ON mu.id = m.unit_id
         LEFT JOIN employees e ON e.id = c.employee_id
         LEFT JOIN users u ON u.id = c.created_by
        WHERE ${where.join(' AND ')}
        ORDER BY c.cost_date DESC, c.created_at DESC, c.id DESC
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    return toListResponse(rows.map(toEntry), rows[0] ? Number(rows[0].total) : 0, q);
  }

  /** Actual cost by category; null-free (every category present). */
  async actual(projectId: string): Promise<ActualCosts> {
    const rows = await this.query<{ category: CostCategory; amount: string }[]>(
      `SELECT category, sum(amount_net)::text AS amount
         FROM project_cost_entries WHERE project_id = $1 GROUP BY category`,
      [projectId],
    );
    const byCategory = Object.fromEntries(
      COST_CATEGORIES.map((c) => [
        c,
        toFixedString(rows.find((r) => r.category === c)?.amount ?? '0'),
      ]),
    ) as Record<CostCategory, string>;
    return { byCategory, total: toFixedString(sum(Object.values(byCategory))) };
  }

  /** A manual correction: its own source, reversible. */
  @Transactional()
  async manual(user: AuthUser, projectId: string, dto: ManualCostDto): Promise<CostEntry> {
    await this.access.assertCanAccess(user, projectId, 'finance.manage');
    if (dec(dto.amountNet).isZero()) {
      throw new ValidationProblem([
        { field: 'amountNet', code: 'notZero', message: 'Must not be zero.' },
      ]);
    }
    if (dto.phaseId) await this.assertPhase(projectId, dto.phaseId);
    const [{ id }] = (await this.query<{ id: string }[]>(`SELECT uuidv7() AS id`)) as [
      { id: string },
    ];
    await this.query(
      `INSERT INTO project_cost_entries
         (id, project_id, phase_id, cost_date, category, amount_net, source_type, source_id, description, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'manual_adjustment', $1, $7, $8)`,
      [
        id,
        projectId,
        dto.phaseId ?? null,
        dto.costDate,
        dto.category,
        toFixedString(dto.amountNet),
        dto.description.trim(),
        this.context.userId,
      ],
    );
    await this.activity.record({
      action: 'cost.manual',
      entityType: 'project',
      entityId: projectId,
      projectId,
      summary: `Kézi költség: ${toFixedString(dto.amountNet)} Ft, ${dto.description.trim()}`,
    });
    return this.entry(id);
  }

  /**
   * Reverses a manual entry. Entries posted by other modules are corrected there (e.g. a
   * material return), so the ledger and its source never disagree.
   */
  @Transactional()
  async reverse(
    user: AuthUser,
    projectId: string,
    entryId: string,
    reason: string,
  ): Promise<CostEntry> {
    await this.access.assertCanAccess(user, projectId, 'finance.manage');
    const [e] = await this.query<
      {
        id: string;
        source_type: CostSource;
        reversal_of_id: string | null;
        reversed: boolean;
        description: string;
      }[]
    >(
      `SELECT c.id, c.source_type, c.reversal_of_id, c.description,
              EXISTS (SELECT 1 FROM project_cost_entries r WHERE r.reversal_of_id = c.id) AS reversed
         FROM project_cost_entries c WHERE c.id = $1 AND c.project_id = $2`,
      [entryId, projectId],
    );
    if (!e) throw new NotFoundException('Cost entry not found.');
    if (e.source_type !== 'manual_adjustment') {
      throw new BusinessRuleProblem('Correct this cost where it was recorded.', [
        { field: 'sourceType', code: 'notManual', message: 'Not a manual entry.' },
      ]);
    }
    if (e.reversal_of_id || e.reversed) {
      throw new BusinessRuleProblem('This entry is already reversed or is a reversal.', [
        { field: 'reversalOfId', code: 'alreadyReversed', message: 'Already reversed.' },
      ]);
    }
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO project_cost_entries
         (project_id, phase_id, cost_date, category, amount_net, material_id, quantity, unit_code,
          employee_id, equipment_id, source_type, source_id, reversal_of_id, description, created_by, posting_no)
       SELECT project_id, phase_id, (now() AT TIME ZONE 'Europe/Budapest')::date, category, -amount_net,
              material_id, -quantity, unit_code, employee_id, equipment_id, source_type, source_id, id,
              $2, $3, posting_no
         FROM project_cost_entries WHERE id = $1
       RETURNING id`,
      [entryId, `Sztornó: ${e.description} (${reason.trim()})`, this.context.userId],
    );
    await this.activity.record({
      action: 'cost.reversed',
      entityType: 'project',
      entityId: projectId,
      projectId,
      summary: `Költség sztornózva: ${e.description}`,
    });
    return this.entry(row!.id);
  }

  private async entry(id: string): Promise<CostEntry> {
    const [row] = await this.query<EntryRow[]>(
      `SELECT c.id, c.cost_date::text, c.category, c.amount_net::text, c.phase_id, ph.name AS phase_name,
              c.material_id, m.sku, m.name AS material_name, mu.code AS material_unit,
              c.quantity::text, c.unit_code, c.employee_id, e.full_name AS employee_name,
              c.source_type, c.source_id, c.reversal_of_id,
              EXISTS (SELECT 1 FROM project_cost_entries r WHERE r.reversal_of_id = c.id) AS reversed,
              c.description, c.created_at, c.created_by, u.full_name AS created_by_name
         FROM project_cost_entries c
         LEFT JOIN project_phases ph ON ph.id = c.phase_id
         LEFT JOIN materials m ON m.id = c.material_id
         LEFT JOIN units mu ON mu.id = m.unit_id
         LEFT JOIN employees e ON e.id = c.employee_id
         LEFT JOIN users u ON u.id = c.created_by
        WHERE c.id = $1`,
      [id],
    );
    if (!row) throw new NotFoundException('Cost entry not found.');
    return toEntry(row);
  }

  private async assertPhase(projectId: string, phaseId: string): Promise<void> {
    const [p] = await this.query<unknown[]>(
      `SELECT 1 FROM project_phases WHERE id = $1 AND project_id = $2`,
      [phaseId, projectId],
    );
    if (!p) {
      throw new ValidationProblem([
        { field: 'phaseId', code: 'notFound', message: 'Phase not found on this project.' },
      ]);
    }
  }
}

function toEntry(r: EntryRow): CostEntry {
  return {
    id: r.id,
    costDate: r.cost_date,
    category: r.category,
    amountNet: r.amount_net,
    phase: r.phase_id ? { id: r.phase_id, name: r.phase_name ?? '' } : null,
    material: r.material_id
      ? {
          id: r.material_id,
          sku: r.sku ?? '',
          name: r.material_name ?? '',
          unitCode: r.material_unit ?? '',
        }
      : null,
    quantity: r.quantity,
    unitCode: r.unit_code,
    employee: r.employee_id ? { id: r.employee_id, fullName: r.employee_name ?? '' } : null,
    sourceType: r.source_type,
    sourceId: r.source_id,
    reversalOfId: r.reversal_of_id,
    reversed: r.reversed,
    description: r.description,
    createdAt: r.created_at.toISOString(),
    createdBy: r.created_by ? { id: r.created_by, fullName: r.created_by_name ?? '' } : null,
  };
}
