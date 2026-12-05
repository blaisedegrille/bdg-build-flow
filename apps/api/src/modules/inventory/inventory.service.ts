import { Injectable } from '@nestjs/common';
import type {
  AdjustmentReason,
  InventoryMovement,
  ListResponse,
  MovementBatch,
  MovementType,
  StockRow,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams, clean, containsPattern } from '../../common/database/sql.js';
import { type Decimal, dec, toFixedString } from '../../common/decimal/decimal.js';
import { BusinessRuleProblem, ValidationProblem } from '../../common/errors/problem.exception.js';
import { pageOffset, toListResponse } from '../../common/pagination/pagination.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectAccessPolicy } from '../access-control/project-access.policy.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import { CostLedgerService } from '../cost-ledger/cost-ledger.service.js';
import { MaterialsService } from '../materials/materials.service.js';
import { NumberingService } from '../numbering/numbering.service.js';
import type {
  AdjustmentDto,
  IssueDto,
  MovementQueryDto,
  ReceiptDto,
  ReturnDto,
  StockQueryDto,
  TransferDto,
} from './inventory.dto.js';
import {
  InsufficientStockError,
  averageCost,
  type Valued,
  returnValue,
  valueIn,
  valueOut,
} from './stock-valuation.js';

export const MOVEMENT_NUMBER = { key: 'inventory_movement', prefix: 'RM' } as const;
const BACKDATE_DAYS = 31;

export interface StockState {
  material_id: string;
  warehouse_id: string;
  qty_on_hand: string;
  qty_reserved: string;
  avg_unit_cost: string;
  stock_value: string;
}

interface MaterialInfo {
  id: string;
  sku: string;
  name: string;
  unit_code: string;
  is_active: boolean;
  is_stock_tracked: boolean;
}

interface MovementRow {
  id: string;
  movement_no: string;
  movement_type: MovementType;
  material_id: string;
  sku: string;
  material_name: string;
  unit_code: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  qty_delta: string;
  qty_after: string;
  unit_cost: string;
  total_cost: string;
  project_id: string | null;
  project_no: string | null;
  project_name: string | null;
  phase_id: string | null;
  phase_name: string | null;
  supplier_id: string | null;
  supplier_name: string | null;
  reservation_id: string | null;
  transfer_group_id: string | null;
  reason_code: AdjustmentReason | null;
  document_ref: string | null;
  notes: string | null;
  occurred_at: Date;
  created_by: string | null;
  created_by_name: string | null;
}

/** One movement to write; the stock row is already locked. */
interface PlannedMovement {
  type: MovementType;
  materialId: string;
  warehouseId: string;
  qtyDelta: Decimal;
  valued: Valued;
  projectId?: string | null;
  phaseId?: string | null;
  supplierId?: string | null;
  reservationId?: string | null;
  transferGroupId?: string | null;
  reasonCode?: AdjustmentReason | null;
  reversalOfId?: string | null;
}

interface Header {
  occurredAt: string;
  occurredDate: string;
  documentRef: string | null;
  notes: string | null;
}

const key = (materialId: string, warehouseId: string) => `${materialId}|${warehouseId}`;

/**
 * Stock and the movement ledger (docs/architecture.md 4.9, W5). Every operation:
 * 1. locks the stock rows it touches, always in (material, warehouse) order (no deadlocks);
 * 2. values the movement at weighted average cost (stock-valuation.ts);
 * 3. writes the movements, updates the stock rows and, for project movements, posts to the
 *    cost ledger, all in one transaction.
 */
@Injectable()
export class InventoryService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly access: ProjectAccessPolicy,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
    private readonly numbering: NumberingService,
    private readonly ledger: CostLedgerService,
    private readonly materials: MaterialsService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  /** Values (average cost, totals) are for finance and stock managers; others see quantities. */
  static seesCosts(user: AuthUser): boolean {
    return !!user.permissions['finance.read'] || !!user.permissions['inventory.manage'];
  }

  // Queries -------------------------------------------------------------------------------

  async stock(user: AuthUser, q: StockQueryDto): Promise<ListResponse<StockRow>> {
    const params = new SqlParams();
    const where: string[] = [];
    if (q.includeEmpty !== 'true') where.push('(s.qty_on_hand > 0 OR s.qty_reserved > 0)');
    if (q.warehouseId) where.push(`s.warehouse_id = ${params.add(q.warehouseId)}`);
    if (q.materialId) where.push(`s.material_id = ${params.add(q.materialId)}`);
    if (q.search?.trim()) {
      const p = params.add(containsPattern(q.search.trim()));
      where.push(`(m.sku ILIKE ${p} OR immutable_unaccent(m.name) ILIKE immutable_unaccent(${p}))`);
    }
    if (q.belowMinimum === 'true') where.push('t.below_minimum');
    const rows = await this.query<
      (StockState & {
        sku: string;
        material_name: string;
        unit_code: string;
        warehouse_code: string;
        warehouse_name: string;
        min_stock_level: string | null;
        below_minimum: boolean;
        total: string;
      })[]
    >(
      `SELECT s.material_id, s.warehouse_id, s.qty_on_hand::text, s.qty_reserved::text,
              s.avg_unit_cost::text, s.stock_value::text, m.sku, m.name AS material_name, u.code AS unit_code,
              w.code AS warehouse_code, w.name AS warehouse_name, m.min_stock_level::text, t.below_minimum,
              count(*) OVER () AS total
         FROM inventory_stocks s
         JOIN materials m ON m.id = s.material_id
         JOIN units u ON u.id = m.unit_id
         JOIN warehouses w ON w.id = s.warehouse_id
         JOIN LATERAL (
           SELECT coalesce(m.min_stock_level IS NOT NULL
                    AND (SELECT sum(x.qty_on_hand) FROM inventory_stocks x WHERE x.material_id = m.id)
                        < m.min_stock_level, false) AS below_minimum
         ) t ON true
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY m.name, m.sku, w.name
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    const costs = InventoryService.seesCosts(user);
    return toListResponse(
      rows.map((r) => ({
        material: { id: r.material_id, sku: r.sku, name: r.material_name, unitCode: r.unit_code },
        warehouse: { id: r.warehouse_id, code: r.warehouse_code, name: r.warehouse_name },
        qtyOnHand: r.qty_on_hand,
        qtyReserved: r.qty_reserved,
        qtyAvailable: dec(r.qty_on_hand).minus(dec(r.qty_reserved)).toFixed(4),
        minStockLevel: r.min_stock_level,
        belowMinimum: r.below_minimum,
        avgUnitCost: costs ? r.avg_unit_cost : null,
        stockValue: costs ? r.stock_value : null,
      })),
      rows[0] ? Number(rows[0].total) : 0,
      q,
    );
  }

  async movements(user: AuthUser, q: MovementQueryDto): Promise<ListResponse<InventoryMovement>> {
    const params = new SqlParams();
    const where: string[] = [];
    if (q.projectId) {
      await this.access.assertCanAccess(user, q.projectId, 'projects.read');
      where.push(`mv.project_id = ${params.add(q.projectId)}`);
    }
    if (q.materialId) where.push(`mv.material_id = ${params.add(q.materialId)}`);
    if (q.warehouseId) where.push(`mv.warehouse_id = ${params.add(q.warehouseId)}`);
    if (q.type) where.push(`mv.movement_type = ${params.add(q.type)}`);
    // Project movements of projects the user cannot see are left out.
    where.push(
      `(mv.project_id IS NULL OR ${this.access.condition(user, 'projects.read', 'p', params)})`,
    );
    const rows = await this.query<(MovementRow & { total: string })[]>(
      `${MOVEMENT_SELECT}, count(*) OVER () AS total
         ${MOVEMENT_FROM}
        WHERE ${where.join(' AND ')}
        ORDER BY mv.occurred_at DESC, mv.movement_no DESC
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    const costs = InventoryService.seesCosts(user);
    return toListResponse(
      rows.map((r) => toMovement(r, costs)),
      rows[0] ? Number(rows[0].total) : 0,
      q,
    );
  }

  // Operations ----------------------------------------------------------------------------

  @Transactional()
  async receipt(user: AuthUser, dto: ReceiptDto): Promise<MovementBatch> {
    return this.batch(user, await this.receive(dto));
  }

  /**
   * Receives stock for a posted expense (W5, W7); returns the movement ids in line order.
   * Call inside the expense's transaction.
   */
  async receiveForExpense(
    warehouseId: string,
    supplierId: string | null,
    documentRef: string,
    lines: { materialId: string; quantity: string; unitCost: string }[],
  ): Promise<string[]> {
    return this.receive({ warehouseId, supplierId, documentRef, lines } as ReceiptDto);
  }

  /**
   * Takes back a receipt (a voided expense): its quantity and cost leave the warehouse.
   * Refused when the stock was already used or reserved; then the stock is corrected with
   * an adjustment instead.
   */
  async reverseReceipt(movementId: string, reason: string): Promise<string> {
    const [m] = await this.query<
      {
        movement_type: MovementType;
        material_id: string;
        warehouse_id: string;
        qty_delta: string;
        unit_cost: string;
        total_cost: string;
        supplier_id: string | null;
        movement_no: string;
        reversed: boolean;
      }[]
    >(
      `SELECT movement_type, material_id, warehouse_id, qty_delta::text, unit_cost::text, total_cost::text,
              supplier_id, movement_no,
              EXISTS (SELECT 1 FROM inventory_movements r WHERE r.reversal_of_id = m.id) AS reversed
         FROM inventory_movements m WHERE id = $1`,
      [movementId],
    );
    if (!m || m.movement_type !== 'receipt' || m.reversed) {
      throw new BusinessRuleProblem('This stock receipt cannot be taken back.', [
        { field: 'movementId', code: 'notReversible', message: 'Not an open receipt.' },
      ]);
    }
    const stocks = await this.lockStocks([
      { materialId: m.material_id, warehouseId: m.warehouse_id },
    ]);
    const s = stocks.get(key(m.material_id, m.warehouse_id))!;
    const qty = dec(m.qty_delta);
    const free = dec(s.qty_on_hand).minus(dec(s.qty_reserved));
    if (qty.greaterThan(free)) {
      throw new BusinessRuleProblem(
        'Part of this delivery was already used or reserved; correct the stock with an adjustment.',
        [insufficient('lines', free)],
      );
    }
    const qtyAfter = dec(s.qty_on_hand).minus(qty);
    const value = dec(s.stock_value);
    // The delivery's cost leaves with it; never more than is left, and all of it when empty.
    const received = dec(m.total_cost);
    const totalCost = qtyAfter.isZero() || received.greaterThan(value) ? value : received;
    const valueAfter = value.minus(totalCost);
    const valued: Valued = {
      qtyAfter,
      valueAfter,
      totalCost,
      unitCost: dec(m.unit_cost),
      avgAfter: averageCost(qtyAfter, valueAfter),
    };
    apply(s, valued);
    const header = await this.header({ documentRef: m.movement_no, notes: reason });
    const [id] = await this.write(
      [
        {
          type: 'receipt',
          materialId: m.material_id,
          warehouseId: m.warehouse_id,
          qtyDelta: qty.negated(),
          valued,
          supplierId: m.supplier_id,
          reversalOfId: movementId,
        },
      ],
      header,
    );
    await this.saveStocks(stocks);
    await this.log('inventory.receipt-reversed', `Bevételezés visszavonva: ${m.movement_no}`, null);
    return id!;
  }

  private async receive(dto: ReceiptDto): Promise<string[]> {
    const header = await this.header(dto);
    await this.activeWarehouse(dto.warehouseId, 'warehouseId');
    if (dto.supplierId) await this.assertSupplier(dto.supplierId);
    const materials = await this.stockMaterials(dto.lines.map((l) => l.materialId));
    const stocks = await this.lockStocks(
      dto.lines.map((l) => ({ materialId: l.materialId, warehouseId: dto.warehouseId })),
    );
    const planned = dto.lines.map((l): PlannedMovement => {
      const s = stocks.get(key(l.materialId, dto.warehouseId))!;
      const valued = valueIn(stateOf(s), l.quantity, { unitCost: l.unitCost });
      apply(s, valued);
      return {
        type: 'receipt',
        materialId: l.materialId,
        warehouseId: dto.warehouseId,
        qtyDelta: dec(l.quantity),
        valued,
        supplierId: dto.supplierId ?? null,
      };
    });
    const ids = await this.write(planned, header);
    await this.saveStocks(stocks);
    if (dto.updatePrices !== false) {
      for (const [i, l] of dto.lines.entries()) {
        await this.materials.recordReceiptPrice(
          l.materialId,
          dto.supplierId ?? null,
          l.unitCost,
          header.occurredAt,
          ids[i]!,
        );
      }
    }
    await this.log('inventory.receipt', `Bevételezés: ${summary(planned, materials)}`, null);
    return ids;
  }

  @Transactional()
  async issue(user: AuthUser, dto: IssueDto): Promise<MovementBatch> {
    const header = await this.header(dto);
    await this.activeWarehouse(dto.warehouseId, 'warehouseId');
    await this.openProject(user, dto.projectId, dto.phaseId ?? null);
    const materials = await this.stockMaterials(dto.lines.map((l) => l.materialId));
    const stocks = await this.lockStocks(
      dto.lines.map((l) => ({ materialId: l.materialId, warehouseId: dto.warehouseId })),
    );
    const planned: PlannedMovement[] = [];
    const errors: { field: string; code: string; message: string }[] = [];
    for (const [i, l] of dto.lines.entries()) {
      const s = stocks.get(key(l.materialId, dto.warehouseId))!;
      const qty = dec(l.quantity);
      const fulfilled = await this.consumeReservations(
        dto.projectId,
        l.materialId,
        dto.warehouseId,
        qty,
        l.reservationId ?? null,
        `lines.${i}.reservationId`,
      );
      // What the others have reserved must stay on the shelf.
      const othersReserved = dec(s.qty_reserved).minus(fulfilled.total);
      const available = dec(s.qty_on_hand).minus(othersReserved);
      if (qty.greaterThan(available)) {
        errors.push(insufficient(`lines.${i}.quantity`, available));
        continue;
      }
      const valued = valueOut(stateOf(s), qty);
      apply(s, valued);
      s.qty_reserved = othersReserved.toFixed(4);
      planned.push({
        type: 'issue_to_project',
        materialId: l.materialId,
        warehouseId: dto.warehouseId,
        qtyDelta: qty.negated(),
        valued,
        projectId: dto.projectId,
        phaseId: dto.phaseId ?? null,
        reservationId: fulfilled.first,
      });
    }
    if (errors.length > 0) throw new BusinessRuleProblem('Not enough stock.', errors);
    const ids = await this.write(planned, header);
    await this.saveStocks(stocks);
    for (const [i, p] of planned.entries()) {
      const m = materials.get(p.materialId)!;
      await this.ledger.post({
        projectId: dto.projectId,
        phaseId: p.phaseId ?? null,
        costDate: header.occurredDate,
        category: 'material',
        amountNet: toFixedString(p.valued.totalCost),
        sourceType: 'inventory_movement',
        sourceId: ids[i]!,
        description: `Anyagkiadás: ${m.name}`,
        materialId: p.materialId,
        quantity: p.qtyDelta.negated().toFixed(4),
        unitCode: m.unit_code,
      });
    }
    await this.log(
      'inventory.issue',
      `Anyagkiadás projektre: ${summary(planned, materials)}`,
      dto.projectId,
    );
    return this.batch(user, ids);
  }

  @Transactional()
  async returnFromProject(user: AuthUser, dto: ReturnDto): Promise<MovementBatch> {
    const header = await this.header(dto);
    await this.activeWarehouse(dto.warehouseId, 'warehouseId');
    await this.access.assertCanAccess(user, dto.projectId, 'inventory.stock-movement');
    if (dto.phaseId) await this.assertPhase(dto.projectId, dto.phaseId);
    const materials = await this.stockMaterials(dto.lines.map((l) => l.materialId));
    const stocks = await this.lockStocks(
      dto.lines.map((l) => ({ materialId: l.materialId, warehouseId: dto.warehouseId })),
    );
    const issued = await this.netIssued(
      dto.projectId,
      dto.lines.map((l) => l.materialId),
    );
    const errors: { field: string; code: string; message: string }[] = [];
    const planned: PlannedMovement[] = [];
    for (const [i, l] of dto.lines.entries()) {
      const s = stocks.get(key(l.materialId, dto.warehouseId))!;
      const net = issued.get(l.materialId) ?? { qty: '0', cost: '0' };
      try {
        const back = returnValue(net, l.quantity);
        const valued = valueIn(stateOf(s), l.quantity, { totalCost: back.totalCost });
        apply(s, valued);
        // The next line of the same material sees what is left on the project.
        issued.set(l.materialId, {
          qty: dec(net.qty).minus(dec(l.quantity)).toFixed(4),
          cost: dec(net.cost).minus(back.totalCost).toFixed(2),
        });
        planned.push({
          type: 'return_from_project',
          materialId: l.materialId,
          warehouseId: dto.warehouseId,
          qtyDelta: dec(l.quantity),
          valued: { ...valued, unitCost: back.unitCost },
          projectId: dto.projectId,
          phaseId: dto.phaseId ?? null,
        });
      } catch (e) {
        if (!(e instanceof InsufficientStockError)) throw e;
        errors.push({
          field: `lines.${i}.quantity`,
          code: 'moreThanIssued',
          message: `Only ${e.available.toString()} was issued to the project.`,
        });
      }
    }
    if (errors.length > 0) {
      throw new BusinessRuleProblem('More than was issued to the project.', errors);
    }
    const ids = await this.write(planned, header);
    await this.saveStocks(stocks);
    for (const [i, p] of planned.entries()) {
      const m = materials.get(p.materialId)!;
      await this.ledger.post({
        projectId: dto.projectId,
        phaseId: p.phaseId ?? null,
        costDate: header.occurredDate,
        category: 'material',
        amountNet: toFixedString(p.valued.totalCost.negated()),
        sourceType: 'inventory_movement',
        sourceId: ids[i]!,
        description: `Anyag visszavétele: ${m.name}`,
        materialId: p.materialId,
        quantity: p.qtyDelta.negated().toFixed(4),
        unitCode: m.unit_code,
      });
    }
    await this.log(
      'inventory.return',
      `Visszavét projektről: ${summary(planned, materials)}`,
      dto.projectId,
    );
    return this.batch(user, ids);
  }

  @Transactional()
  async transfer(user: AuthUser, dto: TransferDto): Promise<MovementBatch> {
    if (dto.fromWarehouseId === dto.toWarehouseId) {
      throw new ValidationProblem([
        { field: 'toWarehouseId', code: 'same', message: 'Choose another warehouse.' },
      ]);
    }
    const header = await this.header(dto);
    await this.activeWarehouse(dto.fromWarehouseId, 'fromWarehouseId');
    await this.activeWarehouse(dto.toWarehouseId, 'toWarehouseId');
    const materials = await this.stockMaterials(dto.lines.map((l) => l.materialId));
    const stocks = await this.lockStocks(
      dto.lines.flatMap((l) => [
        { materialId: l.materialId, warehouseId: dto.fromWarehouseId },
        { materialId: l.materialId, warehouseId: dto.toWarehouseId },
      ]),
    );
    const [{ id: group }] = (await this.query<{ id: string }[]>(`SELECT uuidv7() AS id`)) as [
      { id: string },
    ];
    const errors: { field: string; code: string; message: string }[] = [];
    const planned: PlannedMovement[] = [];
    for (const [i, l] of dto.lines.entries()) {
      const from = stocks.get(key(l.materialId, dto.fromWarehouseId))!;
      const to = stocks.get(key(l.materialId, dto.toWarehouseId))!;
      const qty = dec(l.quantity);
      const available = dec(from.qty_on_hand).minus(dec(from.qty_reserved));
      if (qty.greaterThan(available)) {
        errors.push(insufficient(`lines.${i}.quantity`, available));
        continue;
      }
      const out = valueOut(stateOf(from), qty);
      apply(from, out);
      const into = valueIn(stateOf(to), qty, { totalCost: out.totalCost });
      apply(to, into);
      planned.push(
        {
          type: 'transfer_out',
          materialId: l.materialId,
          warehouseId: dto.fromWarehouseId,
          qtyDelta: qty.negated(),
          valued: out,
          transferGroupId: group,
        },
        {
          type: 'transfer_in',
          materialId: l.materialId,
          warehouseId: dto.toWarehouseId,
          qtyDelta: qty,
          valued: into,
          transferGroupId: group,
        },
      );
    }
    if (errors.length > 0) throw new BusinessRuleProblem('Not enough stock.', errors);
    const ids = await this.write(planned, header);
    await this.saveStocks(stocks);
    await this.log(
      'inventory.transfer',
      `Áthelyezés: ${summary(
        planned.filter((p) => p.type === 'transfer_in'),
        materials,
      )}`,
      null,
    );
    return this.batch(user, ids);
  }

  @Transactional()
  async adjust(user: AuthUser, dto: AdjustmentDto): Promise<MovementBatch> {
    const header = await this.header(dto);
    if (!header.notes) {
      throw new ValidationProblem([
        { field: 'notes', code: 'required', message: 'Explain the correction.' },
      ]);
    }
    await this.activeWarehouse(dto.warehouseId, 'warehouseId');
    const materials = await this.stockMaterials(dto.lines.map((l) => l.materialId));
    const stocks = await this.lockStocks(
      dto.lines.map((l) => ({ materialId: l.materialId, warehouseId: dto.warehouseId })),
    );
    const incoming = dto.type === 'opening' || dto.type === 'adjustment_in';
    const errors: { field: string; code: string; message: string }[] = [];
    const planned: PlannedMovement[] = [];
    for (const [i, l] of dto.lines.entries()) {
      const s = stocks.get(key(l.materialId, dto.warehouseId))!;
      const qty = dec(l.quantity);
      if (incoming) {
        // Opening stock needs its value; a correction defaults to the current average.
        const unitCost =
          l.unitCost ??
          (dto.type === 'adjustment_in' && dec(s.avg_unit_cost).greaterThan(0)
            ? s.avg_unit_cost
            : null);
        if (unitCost === null) {
          errors.push({
            field: `lines.${i}.unitCost`,
            code: 'required',
            message: 'Give the unit cost.',
          });
          continue;
        }
        const valued = valueIn(stateOf(s), qty, { unitCost });
        apply(s, valued);
        planned.push({
          type: dto.type,
          materialId: l.materialId,
          warehouseId: dto.warehouseId,
          qtyDelta: qty,
          valued,
          reasonCode: dto.reasonCode,
        });
      } else {
        const available = dec(s.qty_on_hand).minus(dec(s.qty_reserved));
        if (qty.greaterThan(available)) {
          errors.push(insufficient(`lines.${i}.quantity`, available));
          continue;
        }
        const valued = valueOut(stateOf(s), qty);
        apply(s, valued);
        planned.push({
          type: dto.type,
          materialId: l.materialId,
          warehouseId: dto.warehouseId,
          qtyDelta: qty.negated(),
          valued,
          reasonCode: dto.reasonCode,
        });
      }
    }
    if (errors.length > 0) throw new BusinessRuleProblem('The correction cannot be made.', errors);
    const ids = await this.write(planned, header);
    await this.saveStocks(stocks);
    await this.log(
      `inventory.${dto.type}`,
      `Készletkorrekció (${dto.type}): ${summary(planned, materials)}`,
      null,
    );
    return this.batch(user, ids);
  }

  // Reservations (used by ReservationsService and issues) ----------------------------------

  /** Locks the stock rows of `keys` (creating empty rows), in (material, warehouse) order. */
  async lockStocks(
    keys: { materialId: string; warehouseId: string }[],
  ): Promise<Map<string, StockState>> {
    const unique = [...new Map(keys.map((k) => [key(k.materialId, k.warehouseId), k])).values()];
    unique.sort((a, b) =>
      a.materialId === b.materialId
        ? a.warehouseId.localeCompare(b.warehouseId)
        : a.materialId.localeCompare(b.materialId),
    );
    await this.query(
      `INSERT INTO inventory_stocks (material_id, warehouse_id)
       SELECT * FROM unnest($1::uuid[], $2::uuid[])
       ON CONFLICT DO NOTHING`,
      [unique.map((k) => k.materialId), unique.map((k) => k.warehouseId)],
    );
    const rows = await this.query<StockState[]>(
      `SELECT material_id, warehouse_id, qty_on_hand::text, qty_reserved::text, avg_unit_cost::text,
              stock_value::text
         FROM inventory_stocks
        WHERE (material_id, warehouse_id) IN (SELECT * FROM unnest($1::uuid[], $2::uuid[]))
        ORDER BY material_id, warehouse_id
        FOR UPDATE`,
      [unique.map((k) => k.materialId), unique.map((k) => k.warehouseId)],
    );
    return new Map(rows.map((r) => [key(r.material_id, r.warehouse_id), r]));
  }

  async saveStocks(stocks: Map<string, StockState>): Promise<void> {
    const rows = [...stocks.values()];
    await this.query(
      `UPDATE inventory_stocks s
          SET qty_on_hand = v.qty, qty_reserved = v.reserved, avg_unit_cost = v.avg, stock_value = v.value,
              updated_at = now(), version = s.version + 1
         FROM unnest($1::uuid[], $2::uuid[], $3::numeric[], $4::numeric[], $5::numeric[], $6::numeric[])
              AS v (material_id, warehouse_id, qty, reserved, avg, value)
        WHERE s.material_id = v.material_id AND s.warehouse_id = v.warehouse_id`,
      [
        rows.map((r) => r.material_id),
        rows.map((r) => r.warehouse_id),
        rows.map((r) => r.qty_on_hand),
        rows.map((r) => r.qty_reserved),
        rows.map((r) => r.avg_unit_cost),
        rows.map((r) => r.stock_value),
      ],
    );
  }

  /**
   * Fulfils the project's active reservations of the material in the warehouse: the given
   * one, or the oldest first. Returns how much reserved quantity was used up.
   */
  private async consumeReservations(
    projectId: string,
    materialId: string,
    warehouseId: string,
    qty: Decimal,
    reservationId: string | null,
    field: string,
  ): Promise<{ total: Decimal; first: string | null }> {
    const rows = await this.query<{ id: string; qty_reserved: string; qty_fulfilled: string }[]>(
      `SELECT id, qty_reserved::text, qty_fulfilled::text FROM material_reservations
        WHERE project_id = $1 AND material_id = $2 AND warehouse_id = $3 AND status = 'active'
          AND ($4::uuid IS NULL OR id = $4)
        ORDER BY created_at, id
        FOR UPDATE`,
      [projectId, materialId, warehouseId, reservationId],
    );
    if (reservationId && rows.length === 0) {
      throw new ValidationProblem([
        { field, code: 'notFound', message: 'No such active reservation for this line.' },
      ]);
    }
    let left = qty;
    let total = dec(0);
    for (const r of rows) {
      if (left.isZero()) break;
      const open = dec(r.qty_reserved).minus(dec(r.qty_fulfilled));
      const take = left.lessThan(open) ? left : open;
      const fulfilled = dec(r.qty_fulfilled).plus(take);
      await this.query(
        `UPDATE material_reservations
            SET qty_fulfilled = $1, status = CASE WHEN $1 >= qty_reserved THEN 'fulfilled' ELSE status END,
                updated_by = $2, version = version + 1
          WHERE id = $3`,
        [fulfilled.toFixed(4), this.context.userId, r.id],
      );
      left = left.minus(take);
      total = total.plus(take);
    }
    return { total, first: rows[0]?.id ?? null };
  }

  // Helpers -------------------------------------------------------------------------------

  private async write(planned: PlannedMovement[], h: Header): Promise<string[]> {
    const base = await this.numbering.next(MOVEMENT_NUMBER);
    const ids: string[] = [];
    for (const [i, p] of planned.entries()) {
      const [row] = await this.query<{ id: string }[]>(
        `INSERT INTO inventory_movements
           (movement_no, movement_type, material_id, warehouse_id, qty_delta, qty_after, unit_cost,
            total_cost, value_after, project_id, phase_id, supplier_id, reservation_id, transfer_group_id,
            reason_code, document_ref, notes, occurred_at, created_by, reversal_of_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
         RETURNING id`,
        [
          planned.length > 1 ? `${base}/${i + 1}` : base,
          p.type,
          p.materialId,
          p.warehouseId,
          p.qtyDelta.toFixed(4),
          p.valued.qtyAfter.toFixed(4),
          p.valued.unitCost.toFixed(4),
          toFixedString(p.valued.totalCost),
          toFixedString(p.valued.valueAfter),
          p.projectId ?? null,
          p.phaseId ?? null,
          p.supplierId ?? null,
          p.reservationId ?? null,
          p.transferGroupId ?? null,
          p.reasonCode ?? null,
          h.documentRef,
          h.notes,
          h.occurredAt,
          this.context.userId,
          p.reversalOfId ?? null,
        ],
      );
      ids.push(row!.id);
    }
    return ids;
  }

  private async batch(user: AuthUser, ids: string[]): Promise<MovementBatch> {
    const rows = await this.query<MovementRow[]>(
      `${MOVEMENT_SELECT} ${MOVEMENT_FROM} WHERE mv.id = ANY($1::uuid[]) ORDER BY mv.movement_no`,
      [ids],
    );
    const costs = InventoryService.seesCosts(user);
    return { movements: rows.map((r) => toMovement(r, costs)) };
  }

  /** Occurred-at: now by default; not in the future, back-dated at most 31 days. */
  private async header(dto: {
    occurredAt?: string;
    notes?: string | null;
    documentRef?: string | null;
  }): Promise<Header> {
    const [row] = await this.query<{ at: Date; day: string; future: boolean; old: boolean }[]>(
      `SELECT t AS at, (t AT TIME ZONE 'Europe/Budapest')::date::text AS day,
              t > now() + interval '5 minutes' AS future,
              t < now() - make_interval(days => $2) AS old
         FROM (SELECT coalesce($1::timestamptz, now()) AS t) x`,
      [dto.occurredAt ?? null, BACKDATE_DAYS],
    );
    if (row!.future || row!.old) {
      throw new ValidationProblem([
        {
          field: 'occurredAt',
          code: row!.future ? 'future' : 'tooOld',
          message: row!.future ? 'Cannot be in the future.' : `At most ${BACKDATE_DAYS} days back.`,
        },
      ]);
    }
    return {
      occurredAt: row!.at.toISOString(),
      occurredDate: row!.day,
      documentRef: clean(dto.documentRef) ?? null,
      notes: clean(dto.notes) ?? null,
    };
  }

  private async activeWarehouse(id: string, field: string): Promise<void> {
    const [w] = await this.query<{ is_active: boolean }[]>(
      `SELECT is_active FROM warehouses WHERE id = $1`,
      [id],
    );
    if (!w || !w.is_active) {
      throw new ValidationProblem([
        { field, code: 'notFound', message: 'Unknown or inactive warehouse.' },
      ]);
    }
  }

  private async assertSupplier(id: string): Promise<void> {
    const [s] = await this.query<unknown[]>(
      `SELECT 1 FROM suppliers WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    if (!s) {
      throw new ValidationProblem([
        { field: 'supplierId', code: 'notFound', message: 'Supplier not found.' },
      ]);
    }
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

  /** The user may move stock for the project, which is not closed or cancelled. */
  async openProject(user: AuthUser, projectId: string, phaseId: string | null): Promise<void> {
    await this.access.assertCanAccess(user, projectId, 'inventory.stock-movement');
    const [p] = await this.query<{ category: string }[]>(
      `SELECT s.category FROM projects p JOIN project_statuses s ON s.id = p.status_id WHERE p.id = $1`,
      [projectId],
    );
    if (p && (p.category === 'closed' || p.category === 'cancelled')) {
      throw new BusinessRuleProblem('The project is closed.', [
        { field: 'projectId', code: 'projectClosed', message: 'Closed project.' },
      ]);
    }
    if (phaseId) await this.assertPhase(projectId, phaseId);
  }

  /** Active, stock-tracked materials, each at most once per request. */
  async stockMaterials(ids: string[]): Promise<Map<string, MaterialInfo>> {
    const seen = new Set<string>();
    const duplicates = ids.flatMap((id, i) => {
      if (seen.has(id)) {
        return [{ field: `lines.${i}.materialId`, code: 'duplicate', message: 'Listed twice.' }];
      }
      seen.add(id);
      return [];
    });
    if (duplicates.length > 0) throw new ValidationProblem(duplicates);
    const rows = await this.query<MaterialInfo[]>(
      `SELECT m.id, m.sku, m.name, u.code AS unit_code, m.is_active, m.is_stock_tracked
         FROM materials m JOIN units u ON u.id = m.unit_id WHERE m.id = ANY($1::uuid[])`,
      [ids],
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    const errors = ids.flatMap((id, i) => {
      const m = byId.get(id);
      if (!m || !m.is_active) {
        return [
          {
            field: `lines.${i}.materialId`,
            code: 'notFound',
            message: 'Unknown or inactive material.',
          },
        ];
      }
      if (!m.is_stock_tracked) {
        return [
          {
            field: `lines.${i}.materialId`,
            code: 'notStockTracked',
            message: 'This material is not kept in stock.',
          },
        ];
      }
      return [];
    });
    if (errors.length > 0) throw new ValidationProblem(errors);
    return byId;
  }

  /** Quantity and cost the project still holds, by material: issues minus returns. */
  private async netIssued(
    projectId: string,
    materialIds: string[],
  ): Promise<Map<string, { qty: string; cost: string }>> {
    const rows = await this.query<{ material_id: string; qty: string; cost: string }[]>(
      `SELECT material_id,
              sum(-qty_delta)::text AS qty,
              sum(CASE WHEN movement_type = 'issue_to_project' THEN total_cost ELSE -total_cost END)::text AS cost
         FROM inventory_movements
        WHERE project_id = $1 AND material_id = ANY($2::uuid[])
          AND movement_type IN ('issue_to_project', 'return_from_project')
        GROUP BY material_id`,
      [projectId, materialIds],
    );
    return new Map(rows.map((r) => [r.material_id, { qty: r.qty, cost: r.cost }]));
  }

  private async log(action: string, text: string, projectId: string | null): Promise<void> {
    await this.activity.record({
      action,
      entityType: 'inventory',
      entityId: null,
      projectId,
      summary: text,
    });
  }
}

const MOVEMENT_SELECT = `
  SELECT mv.id, mv.movement_no, mv.movement_type, mv.material_id, m.sku, m.name AS material_name,
         u.code AS unit_code, mv.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
         mv.qty_delta::text, mv.qty_after::text, mv.unit_cost::text, mv.total_cost::text,
         mv.project_id, p.project_no, p.name AS project_name, mv.phase_id, ph.name AS phase_name,
         mv.supplier_id, s.name AS supplier_name, mv.reservation_id, mv.transfer_group_id,
         mv.reason_code, mv.document_ref, mv.notes, mv.occurred_at, mv.created_by,
         cu.full_name AS created_by_name`;

const MOVEMENT_FROM = `
    FROM inventory_movements mv
    JOIN materials m ON m.id = mv.material_id
    JOIN units u ON u.id = m.unit_id
    JOIN warehouses w ON w.id = mv.warehouse_id
    LEFT JOIN projects p ON p.id = mv.project_id
    LEFT JOIN project_phases ph ON ph.id = mv.phase_id
    LEFT JOIN suppliers s ON s.id = mv.supplier_id
    LEFT JOIN users cu ON cu.id = mv.created_by`;

function toMovement(r: MovementRow, costs: boolean): InventoryMovement {
  return {
    id: r.id,
    movementNo: r.movement_no,
    type: r.movement_type,
    material: { id: r.material_id, sku: r.sku, name: r.material_name, unitCode: r.unit_code },
    warehouse: { id: r.warehouse_id, code: r.warehouse_code, name: r.warehouse_name },
    qtyDelta: r.qty_delta,
    qtyAfter: r.qty_after,
    unitCost: costs ? r.unit_cost : null,
    totalCost: costs ? r.total_cost : null,
    project: r.project_id
      ? { id: r.project_id, projectNo: r.project_no ?? '', name: r.project_name ?? '' }
      : null,
    phase: r.phase_id ? { id: r.phase_id, name: r.phase_name ?? '' } : null,
    supplier: r.supplier_id ? { id: r.supplier_id, name: r.supplier_name ?? '' } : null,
    reservationId: r.reservation_id,
    transferGroupId: r.transfer_group_id,
    reasonCode: r.reason_code,
    documentRef: r.document_ref,
    notes: r.notes,
    occurredAt: r.occurred_at.toISOString(),
    createdBy: r.created_by ? { id: r.created_by, fullName: r.created_by_name ?? '' } : null,
  };
}

const stateOf = (s: StockState) => ({ qty: s.qty_on_hand, value: s.stock_value });

function apply(s: StockState, v: Valued): void {
  s.qty_on_hand = v.qtyAfter.toFixed(4);
  s.stock_value = toFixedString(v.valueAfter);
  s.avg_unit_cost = v.avgAfter.toFixed(4);
}

function insufficient(field: string, available: Decimal) {
  return {
    field,
    code: 'insufficient',
    message: `Only ${available.toString()} available.`,
  };
}

function summary(planned: PlannedMovement[], materials: Map<string, MaterialInfo>): string {
  const parts = planned.slice(0, 3).map((p) => {
    const m = materials.get(p.materialId);
    return `${m?.name ?? ''} ${p.qtyDelta.abs().toString()} ${m?.unit_code ?? ''}`.trim();
  });
  return parts.join(', ') + (planned.length > 3 ? ` és még ${planned.length - 3}` : '');
}
