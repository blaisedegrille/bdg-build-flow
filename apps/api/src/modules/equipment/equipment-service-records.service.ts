import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  MaintenancePlan,
  ServiceKind,
  ServiceRecord,
  ServiceStatus,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { clean } from '../../common/database/sql.js';
import { dec, toFixedString } from '../../common/decimal/decimal.js';
import {
  BusinessRuleProblem,
  StaleVersionProblem,
  ValidationProblem,
} from '../../common/errors/problem.exception.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectAccessPolicy } from '../access-control/project-access.policy.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import { CostLedgerService } from '../cost-ledger/cost-ledger.service.js';
import type {
  CreateServiceRecordDto,
  SaveMaintenancePlanDto,
  UpdateServiceRecordDto,
} from './equipment.dto.js';
import { addDays, canMoveService, nextDue } from './equipment-rules.js';
import { EquipmentStatusService } from './equipment-status.service.js';

const KIND_LABELS: Record<ServiceKind, string> = {
  maintenance: 'Karbantartás',
  repair: 'Javítás',
  inspection: 'Felülvizsgálat',
  damage_report: 'Kárbejelentés',
};

interface RecordRow {
  id: string;
  kind: ServiceKind;
  status: ServiceStatus;
  plan_id: string | null;
  plan_name: string | null;
  reported_at: Date;
  performed_at: string | null;
  description: string;
  resolution: string | null;
  cost_net: string | null;
  supplier_id: string | null;
  supplier_name: string | null;
  project_id: string | null;
  project_no: string | null;
  project_name: string | null;
  performed_by: string | null;
  created_by: string | null;
  created_by_name: string | null;
  version: number;
}

interface PlanRow {
  id: string;
  name: string;
  interval_days: number | null;
  interval_hours: number | null;
  last_done_at: string | null;
  next_due_at: string | null;
  is_active: boolean;
  due: boolean;
  notes: string | null;
  version: number;
}

const RECORD_SELECT = `
  SELECT r.id, r.kind, r.status, r.plan_id, mp.name AS plan_name, r.reported_at, r.performed_at::text,
         r.description, r.resolution, r.cost_net::text, r.supplier_id, s.name AS supplier_name,
         r.project_id, p.project_no, p.name AS project_name, r.performed_by,
         r.created_by, u.full_name AS created_by_name, r.version
    FROM equipment_service_records r
    LEFT JOIN equipment_maintenance_plans mp ON mp.id = r.plan_id
    LEFT JOIN suppliers s ON s.id = r.supplier_id
    LEFT JOIN projects p ON p.id = r.project_id
    LEFT JOIN users u ON u.id = r.created_by`;

/**
 * Maintenance plans and service records (W11): damage reports, repairs, maintenance and
 * inspections. Work in progress moves the item into repair or maintenance; a done record
 * moves its plan's due date on and, when charged to a project, posts its cost to the
 * project ledger once (source `equipment_service`). Done and cancelled records are final.
 */
@Injectable()
export class EquipmentServiceRecords {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly access: ProjectAccessPolicy,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
    private readonly ledger: CostLedgerService,
    private readonly statuses: EquipmentStatusService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  private async today(): Promise<string> {
    const [row] = await this.query<{ today: string }[]>(
      `SELECT (now() AT TIME ZONE 'Europe/Budapest')::date::text AS today`,
    );
    return row!.today;
  }

  // Plans ---------------------------------------------------------------------------------

  async plans(equipmentId: string): Promise<MaintenancePlan[]> {
    const rows = await this.query<PlanRow[]>(
      `SELECT id, name, interval_days, interval_hours, last_done_at::text, next_due_at::text, is_active,
              (is_active AND next_due_at <= (now() AT TIME ZONE 'Europe/Budapest')::date) AS due,
              notes, version
         FROM equipment_maintenance_plans WHERE equipment_id = $1
        ORDER BY is_active DESC, next_due_at NULLS LAST, name`,
      [equipmentId],
    );
    return rows.map(toPlan);
  }

  @Transactional()
  async savePlan(
    equipmentId: string,
    planId: string | null,
    dto: SaveMaintenancePlanDto,
  ): Promise<MaintenancePlan[]> {
    const e = await this.statuses.lock(equipmentId);
    if (!dto.intervalDays && !dto.intervalHours) {
      throw new ValidationProblem([
        { field: 'intervalDays', code: 'required', message: 'Give an interval in days or hours.' },
      ]);
    }
    const lastDoneAt = dto.lastDoneAt ?? null;
    const due = nextDue(dto.nextDueAt, lastDoneAt, dto.intervalDays ?? null, await this.today());
    const values = [
      dto.name.trim(),
      dto.intervalDays ?? null,
      dto.intervalHours ?? null,
      lastDoneAt,
      due,
      dto.isActive ?? true,
      clean(dto.notes) ?? null,
      this.context.userId,
    ];
    if (planId) {
      const [plan] = await this.query<{ version: number }[]>(
        `SELECT version FROM equipment_maintenance_plans WHERE id = $1 AND equipment_id = $2 FOR UPDATE`,
        [planId, equipmentId],
      );
      if (!plan) throw new NotFoundException('Maintenance plan not found.');
      if (dto.version !== undefined && plan.version !== dto.version)
        throw new StaleVersionProblem();
      await this.query(
        `UPDATE equipment_maintenance_plans
            SET name = $1, interval_days = $2, interval_hours = $3, last_done_at = $4, next_due_at = $5,
                is_active = $6, notes = $7, updated_by = $8, version = version + 1
          WHERE id = $9`,
        [...values, planId],
      );
    } else {
      await this.query(
        `INSERT INTO equipment_maintenance_plans
           (name, interval_days, interval_hours, last_done_at, next_due_at, is_active, notes, created_by, updated_by, equipment_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9)`,
        [...values, equipmentId],
      );
    }
    await this.activity.record({
      action: 'equipment.plan-saved',
      entityType: 'equipment',
      entityId: equipmentId,
      summary: `${e.internal_code}: karbantartási terv ${planId ? 'módosítva' : 'felvéve'} (${dto.name.trim()})`,
    });
    return this.plans(equipmentId);
  }

  @Transactional()
  async removePlan(equipmentId: string, planId: string): Promise<void> {
    const rows = await this.query<unknown[]>(
      'DELETE FROM equipment_maintenance_plans WHERE id = $1 AND equipment_id = $2 RETURNING id',
      [planId, equipmentId],
    );
    if (rows.length === 0) throw new NotFoundException('Maintenance plan not found.');
  }

  // Service records -----------------------------------------------------------------------

  async list(equipmentId: string, costs: boolean): Promise<ServiceRecord[]> {
    const rows = await this.query<RecordRow[]>(
      `${RECORD_SELECT} WHERE r.equipment_id = $1 ORDER BY r.reported_at DESC, r.id DESC LIMIT 100`,
      [equipmentId],
    );
    return rows.map((r) => toRecord(r, costs));
  }

  @Transactional()
  async create(
    user: AuthUser,
    equipmentId: string,
    dto: CreateServiceRecordDto,
  ): Promise<ServiceRecord> {
    const e = await this.statuses.lock(equipmentId);
    await this.assertReferences(user, equipmentId, dto);
    const status = dto.status ?? 'open';
    const performedAt = dto.performedAt ?? (status === 'done' ? await this.today() : null);
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO equipment_service_records
         (equipment_id, plan_id, kind, status, performed_at, description, resolution, cost_net,
          supplier_id, project_id, performed_by, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12) RETURNING id`,
      [
        equipmentId,
        dto.planId ?? null,
        dto.kind,
        status,
        performedAt,
        dto.description.trim(),
        clean(dto.resolution) ?? null,
        dto.costNet ?? null,
        dto.supplierId ?? null,
        dto.projectId ?? null,
        clean(dto.performedBy) ?? null,
        this.context.userId,
      ],
    );
    const id = row!.id;
    if (status === 'done') await this.completed(id, e.internal_code, e.name);
    await this.statuses.sync(equipmentId);
    await this.activity.record({
      action: 'equipment.service-recorded',
      entityType: 'equipment',
      entityId: equipmentId,
      projectId: dto.projectId ?? undefined,
      summary: `${e.internal_code} ${e.name}: ${KIND_LABELS[dto.kind].toLowerCase()} rögzítve`,
    });
    return this.get(id, true);
  }

  @Transactional()
  async update(
    user: AuthUser,
    equipmentId: string,
    id: string,
    dto: UpdateServiceRecordDto,
  ): Promise<ServiceRecord> {
    const e = await this.statuses.lock(equipmentId);
    const [r] = await this.query<
      { status: ServiceStatus; kind: ServiceKind; performed_at: string | null; version: number }[]
    >(
      `SELECT status, kind, performed_at::text, version FROM equipment_service_records
        WHERE id = $1 AND equipment_id = $2 FOR UPDATE`,
      [id, equipmentId],
    );
    if (!r) throw new NotFoundException('Service record not found.');
    if (r.version !== dto.version) throw new StaleVersionProblem();
    const status = dto.status ?? r.status;
    if (!canMoveService(r.status, status)) {
      throw new BusinessRuleProblem(
        r.status === 'done' || r.status === 'cancelled'
          ? 'A finished service record cannot be changed.'
          : 'This status change is not allowed.',
        [{ field: 'status', code: 'invalidTransition', message: `${r.status} → ${status}` }],
      );
    }
    await this.assertReferences(user, equipmentId, dto);
    const performedAt =
      dto.performedAt !== undefined
        ? dto.performedAt
        : status === 'done' && !r.performed_at
          ? await this.today()
          : r.performed_at;
    if (status === 'done' && !performedAt) {
      throw new ValidationProblem([
        { field: 'performedAt', code: 'required', message: 'Give the date of the work.' },
      ]);
    }
    const params: unknown[] = [id, status, performedAt, this.context.userId];
    const sets = ['status = $2', 'performed_at = $3', 'updated_by = $4'];
    const optional: [keyof UpdateServiceRecordDto, string][] = [
      ['description', 'description'],
      ['resolution', 'resolution'],
      ['costNet', 'cost_net'],
      ['supplierId', 'supplier_id'],
      ['projectId', 'project_id'],
      ['performedBy', 'performed_by'],
    ];
    for (const [field, column] of optional) {
      if (dto[field] === undefined) continue;
      params.push(
        field === 'description' ? String(dto[field]).trim() : (clean(dto[field]) ?? null),
      );
      sets.push(`${column} = $${params.length}`);
    }
    await this.query(
      `UPDATE equipment_service_records SET ${sets.join(', ')}, version = version + 1 WHERE id = $1`,
      params,
    );
    if (status === 'done' && r.status !== 'done') await this.completed(id, e.internal_code, e.name);
    await this.statuses.sync(equipmentId);
    if (status !== r.status) {
      await this.activity.record({
        action: 'equipment.service-updated',
        entityType: 'equipment',
        entityId: equipmentId,
        summary: `${e.internal_code} ${e.name}: ${KIND_LABELS[r.kind].toLowerCase()} – ${status}`,
      });
    }
    return this.get(id, true);
  }

  /** A record became done: move its plan on and charge its cost to the project. */
  private async completed(id: string, code: string, name: string): Promise<void> {
    const [r] = await this.query<
      {
        equipment_id: string;
        kind: ServiceKind;
        plan_id: string | null;
        performed_at: string;
        cost_net: string | null;
        project_id: string | null;
        interval_days: number | null;
      }[]
    >(
      `SELECT r.equipment_id, r.kind, r.plan_id, r.performed_at::text, r.cost_net::text, r.project_id,
              mp.interval_days
         FROM equipment_service_records r
         LEFT JOIN equipment_maintenance_plans mp ON mp.id = r.plan_id
        WHERE r.id = $1`,
      [id],
    );
    if (!r) return;
    if (r.plan_id) {
      await this.query(
        `UPDATE equipment_maintenance_plans
            SET last_done_at = $2, next_due_at = $3, updated_by = $4, version = version + 1
          WHERE id = $1`,
        [
          r.plan_id,
          r.performed_at,
          r.interval_days ? addDays(r.performed_at, r.interval_days) : null,
          this.context.userId,
        ],
      );
    }
    if (r.project_id && r.cost_net && dec(r.cost_net).greaterThan(0)) {
      await this.ledger.post({
        projectId: r.project_id,
        phaseId: null,
        costDate: r.performed_at,
        category: 'equipment',
        amountNet: toFixedString(r.cost_net),
        sourceType: 'equipment_service',
        sourceId: id,
        equipmentId: r.equipment_id,
        description: `${KIND_LABELS[r.kind]}: ${code} ${name}`,
      });
    }
  }

  private async assertReferences(
    user: AuthUser,
    equipmentId: string,
    dto: { planId?: string | null; supplierId?: string | null; projectId?: string | null },
  ): Promise<void> {
    if (dto.planId) {
      const [p] = await this.query<unknown[]>(
        'SELECT 1 FROM equipment_maintenance_plans WHERE id = $1 AND equipment_id = $2',
        [dto.planId, equipmentId],
      );
      if (!p) {
        throw new ValidationProblem([
          { field: 'planId', code: 'notFound', message: 'Not a plan of this item.' },
        ]);
      }
    }
    if (dto.supplierId) {
      const [s] = await this.query<unknown[]>('SELECT 1 FROM suppliers WHERE id = $1', [
        dto.supplierId,
      ]);
      if (!s) {
        throw new ValidationProblem([
          { field: 'supplierId', code: 'notFound', message: 'Unknown supplier.' },
        ]);
      }
    }
    if (dto.projectId) await this.access.assertCanAccess(user, dto.projectId, 'projects.read');
  }

  private async get(id: string, costs: boolean): Promise<ServiceRecord> {
    const [row] = await this.query<RecordRow[]>(`${RECORD_SELECT} WHERE r.id = $1`, [id]);
    if (!row) throw new NotFoundException('Service record not found.');
    return toRecord(row, costs);
  }
}

function toPlan(r: PlanRow): MaintenancePlan {
  return {
    id: r.id,
    name: r.name,
    intervalDays: r.interval_days,
    intervalHours: r.interval_hours,
    lastDoneAt: r.last_done_at,
    nextDueAt: r.next_due_at,
    isActive: r.is_active,
    due: !!r.due,
    notes: r.notes,
    version: r.version,
  };
}

function toRecord(r: RecordRow, costs: boolean): ServiceRecord {
  return {
    id: r.id,
    kind: r.kind,
    status: r.status,
    plan: r.plan_id ? { id: r.plan_id, name: r.plan_name ?? '' } : null,
    reportedAt: r.reported_at.toISOString(),
    performedAt: r.performed_at,
    description: r.description,
    resolution: r.resolution,
    costNet: costs ? r.cost_net : null,
    supplier: r.supplier_id ? { id: r.supplier_id, name: r.supplier_name ?? '' } : null,
    project: r.project_id
      ? { id: r.project_id, projectNo: r.project_no ?? '', name: r.project_name ?? '' }
      : null,
    performedBy: r.performed_by,
    createdBy: r.created_by ? { id: r.created_by, fullName: r.created_by_name ?? '' } : null,
    version: r.version,
  };
}
