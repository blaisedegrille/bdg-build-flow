import { Injectable, NotFoundException } from '@nestjs/common';
import type { ListResponse, MaterialReservation, ReservationStatus } from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams, clean } from '../../common/database/sql.js';
import { dec } from '../../common/decimal/decimal.js';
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
import type { CreateReservationDto, ReservationQueryDto } from './inventory.dto.js';
import { InventoryService } from './inventory.service.js';

interface ReservationRow {
  id: string;
  project_id: string;
  project_no: string;
  project_name: string;
  phase_id: string | null;
  phase_name: string | null;
  material_id: string;
  sku: string;
  material_name: string;
  unit_code: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  qty_reserved: string;
  qty_fulfilled: string;
  status: ReservationStatus;
  requirement_id: string | null;
  notes: string | null;
  created_at: Date;
  version: number;
}

const SELECT = `
  SELECT r.id, r.project_id, p.project_no, p.name AS project_name, r.phase_id, ph.name AS phase_name,
         r.material_id, m.sku, m.name AS material_name, u.code AS unit_code,
         r.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
         r.qty_reserved::text, r.qty_fulfilled::text, r.status, r.requirement_id, r.notes, r.created_at, r.version`;

const FROM = `
    FROM material_reservations r
    JOIN projects p ON p.id = r.project_id
    LEFT JOIN project_phases ph ON ph.id = r.phase_id
    JOIN materials m ON m.id = r.material_id
    JOIN units u ON u.id = m.unit_id
    JOIN warehouses w ON w.id = r.warehouse_id`;

/**
 * Material reservations (W5): planned material set aside for a project in a warehouse.
 * The stock row's `qty_reserved` is the sum of the open (unfulfilled) reserved quantities;
 * issues to the project fulfil them, releasing gives the rest back.
 */
@Injectable()
export class ReservationsService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly access: ProjectAccessPolicy,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
    private readonly inventory: InventoryService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  async list(user: AuthUser, q: ReservationQueryDto): Promise<ListResponse<MaterialReservation>> {
    const params = new SqlParams();
    const where = [this.access.condition(user, 'projects.read', 'p', params)];
    if (q.projectId) where.push(`r.project_id = ${params.add(q.projectId)}`);
    if (q.materialId) where.push(`r.material_id = ${params.add(q.materialId)}`);
    if (q.status) where.push(`r.status = ${params.add(q.status)}`);
    const rows = await this.query<(ReservationRow & { total: string })[]>(
      `${SELECT}, count(*) OVER () AS total ${FROM}
        WHERE ${where.join(' AND ')}
        ORDER BY (r.status = 'active') DESC, r.created_at DESC, r.id
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    return toListResponse(rows.map(toReservation), rows[0] ? Number(rows[0].total) : 0, q);
  }

  @Transactional()
  async reserve(user: AuthUser, dto: CreateReservationDto): Promise<MaterialReservation> {
    await this.inventory.openProject(user, dto.projectId, dto.phaseId ?? null);
    const [w] = await this.query<{ is_active: boolean }[]>(
      `SELECT is_active FROM warehouses WHERE id = $1`,
      [dto.warehouseId],
    );
    if (!w?.is_active) {
      throw new ValidationProblem([
        { field: 'warehouseId', code: 'notFound', message: 'Unknown or inactive warehouse.' },
      ]);
    }
    const materials = await this.inventory.stockMaterials([dto.materialId]);
    if (dto.requirementId) {
      const [req] = await this.query<unknown[]>(
        `SELECT 1 FROM project_material_requirements
          WHERE id = $1 AND project_id = $2 AND material_id = $3`,
        [dto.requirementId, dto.projectId, dto.materialId],
      );
      if (!req) {
        throw new ValidationProblem([
          {
            field: 'requirementId',
            code: 'notFound',
            message: 'Not a requirement of this project for this material.',
          },
        ]);
      }
    }
    const stocks = await this.inventory.lockStocks([
      { materialId: dto.materialId, warehouseId: dto.warehouseId },
    ]);
    const s = [...stocks.values()][0]!;
    const qty = dec(dto.quantity);
    const available = dec(s.qty_on_hand).minus(dec(s.qty_reserved));
    if (qty.greaterThan(available)) {
      throw new BusinessRuleProblem('Not enough free stock to reserve.', [
        {
          field: 'quantity',
          code: 'insufficient',
          message: `Only ${available.toString()} available.`,
        },
      ]);
    }
    s.qty_reserved = dec(s.qty_reserved).plus(qty).toFixed(4);
    await this.inventory.saveStocks(stocks);
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO material_reservations
         (project_id, phase_id, material_id, warehouse_id, qty_reserved, requirement_id, notes, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8) RETURNING id`,
      [
        dto.projectId,
        dto.phaseId ?? null,
        dto.materialId,
        dto.warehouseId,
        qty.toFixed(4),
        dto.requirementId ?? null,
        clean(dto.notes) ?? null,
        this.context.userId,
      ],
    );
    const m = materials.get(dto.materialId)!;
    await this.activity.record({
      action: 'inventory.reserved',
      entityType: 'material_reservation',
      entityId: row!.id,
      projectId: dto.projectId,
      summary: `Foglalás: ${m.name} ${qty.toString()} ${m.unit_code}`,
    });
    return this.get(row!.id);
  }

  /** Gives the unfulfilled rest back to free stock. */
  @Transactional()
  async release(user: AuthUser, id: string, version: number): Promise<MaterialReservation> {
    const [r] = await this.query<
      {
        project_id: string;
        material_id: string;
        warehouse_id: string;
        qty_reserved: string;
        qty_fulfilled: string;
        status: ReservationStatus;
        version: number;
      }[]
    >(
      `SELECT project_id, material_id, warehouse_id, qty_reserved::text, qty_fulfilled::text, status, version
         FROM material_reservations WHERE id = $1`,
      [id],
    );
    if (!r) throw new NotFoundException('Reservation not found.');
    await this.access.assertCanAccess(user, r.project_id, 'inventory.stock-movement');
    // Stock row first, then the reservation: the same order as issues use.
    const stocks = await this.inventory.lockStocks([
      { materialId: r.material_id, warehouseId: r.warehouse_id },
    ]);
    const [locked] = await this.query<
      { status: ReservationStatus; version: number; open: string }[]
    >(
      `SELECT status, version, (qty_reserved - qty_fulfilled)::text AS open
         FROM material_reservations WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (locked!.version !== version) throw new StaleVersionProblem();
    if (locked!.status !== 'active') {
      throw new BusinessRuleProblem('Only an active reservation can be released.', [
        { field: 'status', code: 'notActive', message: 'Not active.' },
      ]);
    }
    const s = [...stocks.values()][0]!;
    const remaining = dec(s.qty_reserved).minus(dec(locked!.open));
    s.qty_reserved = (remaining.isNegative() ? dec(0) : remaining).toFixed(4);
    await this.inventory.saveStocks(stocks);
    await this.query(
      `UPDATE material_reservations SET status = 'released', updated_by = $1, version = version + 1 WHERE id = $2`,
      [this.context.userId, id],
    );
    await this.activity.record({
      action: 'inventory.reservation-released',
      entityType: 'material_reservation',
      entityId: id,
      projectId: r.project_id,
      summary: 'Foglalás feloldva',
    });
    return this.get(id);
  }

  private async get(id: string): Promise<MaterialReservation> {
    const [row] = await this.query<ReservationRow[]>(`${SELECT} ${FROM} WHERE r.id = $1`, [id]);
    if (!row) throw new NotFoundException('Reservation not found.');
    return toReservation(row);
  }
}

function toReservation(r: ReservationRow): MaterialReservation {
  return {
    id: r.id,
    project: { id: r.project_id, projectNo: r.project_no, name: r.project_name },
    phase: r.phase_id ? { id: r.phase_id, name: r.phase_name ?? '' } : null,
    material: { id: r.material_id, sku: r.sku, name: r.material_name, unitCode: r.unit_code },
    warehouse: { id: r.warehouse_id, code: r.warehouse_code, name: r.warehouse_name },
    qtyReserved: r.qty_reserved,
    qtyFulfilled: r.qty_fulfilled,
    status: r.status,
    requirementId: r.requirement_id,
    notes: r.notes,
    createdAt: r.created_at.toISOString(),
    version: r.version,
  };
}
