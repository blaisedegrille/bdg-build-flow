import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  CostCategory,
  Expense,
  ExpenseCalculation,
  ExpenseAllocation,
  ExpenseStatus,
  ExpenseSummary,
  ListResponse,
  PaymentStatus,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams, clean, containsPattern } from '../../common/database/sql.js';
import { decimalStringPattern, DECIMAL_LIMITS } from '../../common/decimal/is-decimal-string.js';
import { dec, toFixedString } from '../../common/decimal/decimal.js';
import {
  BusinessRuleProblem,
  ConflictProblem,
  StaleVersionProblem,
  ValidationProblem,
} from '../../common/errors/problem.exception.js';
import { pageOffset, toListResponse } from '../../common/pagination/pagination.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import { CostLedgerService } from '../cost-ledger/cost-ledger.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { outstandingOf } from '../invoices/finance-rules.js';
import { PaymentsService } from '../invoices/payments.service.js';
import { NumberingService } from '../numbering/numbering.service.js';
import { type LineAmounts, lineAmounts, totals } from './expense-rules.js';
import type {
  CalculateExpenseDto,
  ExpenseQueryDto,
  SaveExpenseDto,
  VoidExpenseDto,
} from './expenses.dto.js';

const NUMBER = { key: 'expense', prefix: 'KI' };

interface HeaderRow {
  id: string;
  expense_no: string;
  supplier_id: string | null;
  supplier_name: string | null;
  vendor_name: string | null;
  document_number: string | null;
  document_date: string;
  fulfilment_date: string | null;
  due_date: string | null;
  total_net: string;
  total_vat: string;
  total_gross: string;
  status: ExpenseStatus;
  payment_status: PaymentStatus;
  projects: { id: string; projectNo: string }[] | null;
  notes: string | null;
  posted_at: Date | null;
  posted_by: string | null;
  posted_by_name: string | null;
  voided_at: Date | null;
  voided_by: string | null;
  voided_by_name: string | null;
  void_reason: string | null;
  created_at: Date;
  created_by: string | null;
  created_by_name: string | null;
  version: number;
}

interface LineRow {
  id: string;
  description: string;
  material_id: string | null;
  sku: string | null;
  material_name: string | null;
  quantity: string;
  unit_code: string;
  unit_price_net: string;
  vat_rate_id: string;
  vat_rate_code: string;
  vat_rate_percent: string;
  net: string;
  vat: string;
  gross: string;
  allocation: ExpenseAllocation;
  project_id: string | null;
  project_no: string | null;
  project_name: string | null;
  phase_id: string | null;
  phase_name: string | null;
  warehouse_id: string | null;
  warehouse_name: string | null;
  cost_category: CostCategory;
  inventory_movement_id: string | null;
}

const COLUMNS = `
  x.id, x.expense_no, x.supplier_id, s.name AS supplier_name, x.vendor_name, x.document_number,
  x.document_date::text, x.fulfilment_date::text, x.due_date::text, x.total_net::text, x.total_vat::text,
  x.total_gross::text, x.status, x.payment_status,
  (SELECT json_agg(DISTINCT jsonb_build_object('id', p.id, 'projectNo', p.project_no))
     FROM expense_lines l JOIN projects p ON p.id = l.project_id WHERE l.expense_id = x.id) AS projects,
  x.notes, x.posted_at, x.posted_by, pu.full_name AS posted_by_name, x.voided_at, x.voided_by,
  vu.full_name AS voided_by_name, x.void_reason, x.created_at, x.created_by, cu.full_name AS created_by_name,
  x.version`;

const FROM = `
  FROM expenses x
  LEFT JOIN suppliers s ON s.id = x.supplier_id
  LEFT JOIN users pu ON pu.id = x.posted_by
  LEFT JOIN users vu ON vu.id = x.voided_by
  LEFT JOIN users cu ON cu.id = x.created_by`;

interface Locked {
  id: string;
  expense_no: string;
  supplier_id: string | null;
  document_number: string | null;
  document_date: string;
  fulfilment_date: string | null;
  status: ExpenseStatus;
  version: number;
}

interface PreparedLine extends LineAmounts {
  description: string;
  materialId: string | null;
  quantity: string;
  unitCode: string;
  unitPriceNet: string;
  vatRateId: string;
  vatCode: string;
  vatPercent: string;
  allocation: ExpenseAllocation;
  projectId: string | null;
  phaseId: string | null;
  warehouseId: string | null;
  costCategory: CostCategory;
}

/**
 * Expenses (W7): supplier invoices and till receipts. Each line is allocated to a project
 * (a cost entry), a warehouse (a stock receipt at the line's net unit price) or overhead.
 * Posting creates those entries; voiding reverses them; a posted expense is never edited.
 */
@Injectable()
export class ExpensesService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
    private readonly ledger: CostLedgerService,
    private readonly inventory: InventoryService,
    private readonly numbering: NumberingService,
    private readonly payments: PaymentsService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  async list(q: ExpenseQueryDto): Promise<ListResponse<ExpenseSummary>> {
    const params = new SqlParams();
    const where: string[] = ['TRUE'];
    if (q.status) where.push(`x.status = ${params.add(q.status)}`);
    if (q.paymentStatus) {
      where.push(`x.payment_status = ${params.add(q.paymentStatus)} AND x.status = 'posted'`);
    }
    if (q.supplierId) where.push(`x.supplier_id = ${params.add(q.supplierId)}`);
    if (q.from) where.push(`x.document_date >= ${params.add(q.from)}`);
    if (q.to) where.push(`x.document_date <= ${params.add(q.to)}`);
    if (q.projectId) {
      where.push(`EXISTS (SELECT 1 FROM expense_lines fl
        WHERE fl.expense_id = x.id AND fl.project_id = ${params.add(q.projectId)})`);
    }
    if (q.search?.trim()) {
      const p = params.add(containsPattern(q.search));
      where.push(`(x.expense_no ILIKE ${p} OR x.document_number ILIKE ${p}
        OR immutable_unaccent(lower(coalesce(s.name, x.vendor_name, ''))) LIKE immutable_unaccent(lower(${p})))`);
    }
    const rows = await this.query<(HeaderRow & { total: string })[]>(
      `SELECT count(*) OVER () AS total, ${COLUMNS} ${FROM}
        WHERE ${where.join(' AND ')}
        ORDER BY (x.status = 'draft') DESC, x.document_date DESC, x.expense_no DESC
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    return toListResponse(rows.map(toSummary), rows[0] ? Number(rows[0].total) : 0, q);
  }

  async get(id: string): Promise<Expense> {
    const [row] = await this.query<HeaderRow[]>(`SELECT ${COLUMNS} ${FROM} WHERE x.id = $1`, [id]);
    if (!row) throw new NotFoundException('Expense not found.');
    const paid = await this.payments.paid({ kind: 'expense', id });
    const lines = await this.query<LineRow[]>(
      `SELECT l.id, l.description, l.material_id, m.sku, m.name AS material_name, l.quantity::text, l.unit_code,
              l.unit_price_net::text, l.vat_rate_id, l.vat_rate_code, l.vat_rate_percent::text, l.net::text,
              l.vat::text, l.gross::text, l.allocation, l.project_id, p.project_no, p.name AS project_name,
              l.phase_id, ph.name AS phase_name, l.warehouse_id, w.name AS warehouse_name, l.cost_category,
              l.inventory_movement_id
         FROM expense_lines l
         LEFT JOIN materials m ON m.id = l.material_id
         LEFT JOIN projects p ON p.id = l.project_id
         LEFT JOIN project_phases ph ON ph.id = l.phase_id
         LEFT JOIN warehouses w ON w.id = l.warehouse_id
        WHERE l.expense_id = $1 ORDER BY l.sort_order, l.id`,
      [id],
    );
    return {
      ...toSummary(row),
      fulfilmentDate: row.fulfilment_date,
      currency: 'HUF',
      notes: row.notes,
      lines: lines.map((l) => ({
        id: l.id,
        description: l.description,
        material: l.material_id
          ? { id: l.material_id, sku: l.sku ?? '', name: l.material_name ?? '' }
          : null,
        quantity: l.quantity,
        unitCode: l.unit_code,
        unitPriceNet: l.unit_price_net,
        vatRate: { id: l.vat_rate_id, code: l.vat_rate_code, percent: l.vat_rate_percent },
        net: l.net,
        vat: l.vat,
        gross: l.gross,
        allocation: l.allocation,
        project: l.project_id
          ? { id: l.project_id, projectNo: l.project_no ?? '', name: l.project_name ?? '' }
          : null,
        phase: l.phase_id ? { id: l.phase_id, name: l.phase_name ?? '' } : null,
        warehouse: l.warehouse_id ? { id: l.warehouse_id, name: l.warehouse_name ?? '' } : null,
        costCategory: l.cost_category,
        movementId: l.inventory_movement_id,
      })),
      postedAt: row.posted_at?.toISOString() ?? null,
      postedBy: row.posted_by ? { id: row.posted_by, fullName: row.posted_by_name ?? '' } : null,
      voidedAt: row.voided_at?.toISOString() ?? null,
      voidedBy: row.voided_by ? { id: row.voided_by, fullName: row.voided_by_name ?? '' } : null,
      voidReason: row.void_reason,
      paid,
      outstanding: row.status === 'posted' ? outstandingOf(row.total_gross, paid) : '0.00',
      payments: await this.payments.list({ kind: 'expense', id }),
      createdAt: row.created_at.toISOString(),
      createdBy: row.created_by
        ? { id: row.created_by, fullName: row.created_by_name ?? '' }
        : null,
      version: row.version,
    };
  }

  /**
   * Amounts for lines being typed: incomplete lines (unparsable numbers, unknown VAT rate)
   * come back as null and count as zero in the totals.
   */
  async calculate(dto: CalculateExpenseDto): Promise<ExpenseCalculation> {
    const quantity = decimalStringPattern(DECIMAL_LIMITS.quantity);
    const price = decimalStringPattern(DECIMAL_LIMITS.unitPrice);
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const vats = await this.lookup<{ id: string; rate_percent: string }>(
      'SELECT id, rate_percent::text FROM vat_rates WHERE id = ANY($1::uuid[])',
      dto.lines.flatMap((l) => (uuid.test(l.vatRateId) ? [l.vatRateId] : [])),
    );
    const lines = dto.lines.map((l) => {
      const vat = vats.get(l.vatRateId);
      return vat && quantity.test(l.quantity) && price.test(l.unitPriceNet)
        ? lineAmounts(l.quantity, l.unitPriceNet, vat.rate_percent)
        : null;
    });
    return { lines, totals: totals(lines.filter((l): l is LineAmounts => l !== null)) };
  }

  @Transactional()
  async create(dto: SaveExpenseDto): Promise<Expense> {
    const lines = await this.prepare(dto);
    await this.assertNotDuplicate(dto, null);
    const expenseNo = await this.numbering.next(NUMBER);
    const t = totals(lines);
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO expenses (expense_no, supplier_id, vendor_name, document_number, document_date, fulfilment_date,
                             due_date, total_net, total_vat, total_gross, notes, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12) RETURNING id`,
      [
        expenseNo,
        dto.supplierId ?? null,
        dto.supplierId ? null : (clean(dto.vendorName) ?? null),
        clean(dto.documentNumber) ?? null,
        dto.documentDate,
        dto.fulfilmentDate ?? null,
        dto.dueDate ?? null,
        t.net,
        t.vat,
        t.gross,
        clean(dto.notes) ?? null,
        this.context.userId,
      ],
    );
    const id = row!.id;
    await this.writeLines(id, lines);
    await this.activity.record({
      action: 'expense.created',
      entityType: 'expense',
      entityId: id,
      summary: `Kiadás rögzítve: ${expenseNo}, ${t.gross} Ft bruttó`,
    });
    if (dto.post) await this.postLocked(await this.lock(id));
    return this.get(id);
  }

  @Transactional()
  async update(id: string, dto: SaveExpenseDto): Promise<Expense> {
    const x = await this.lock(id, dto.version);
    assertDraft(x);
    const lines = await this.prepare(dto);
    await this.assertNotDuplicate(dto, id);
    const t = totals(lines);
    await this.query(
      `UPDATE expenses SET supplier_id = $2, vendor_name = $3, document_number = $4, document_date = $5,
              fulfilment_date = $6, due_date = $7, total_net = $8, total_vat = $9, total_gross = $10, notes = $11,
              updated_by = $12, version = version + 1
        WHERE id = $1`,
      [
        id,
        dto.supplierId ?? null,
        dto.supplierId ? null : (clean(dto.vendorName) ?? null),
        clean(dto.documentNumber) ?? null,
        dto.documentDate,
        dto.fulfilmentDate ?? null,
        dto.dueDate ?? null,
        t.net,
        t.vat,
        t.gross,
        clean(dto.notes) ?? null,
        this.context.userId,
      ],
    );
    await this.query('DELETE FROM expense_lines WHERE expense_id = $1', [id]);
    await this.writeLines(id, lines);
    if (dto.post) await this.postLocked(await this.lock(id));
    return this.get(id);
  }

  @Transactional()
  async remove(id: string): Promise<void> {
    const x = await this.lock(id);
    assertDraft(x);
    await this.query('DELETE FROM expenses WHERE id = $1', [id]);
    await this.activity.record({
      action: 'expense.deleted',
      entityType: 'expense',
      entityId: id,
      summary: `Kiadás piszkozat törölve: ${x.expense_no}`,
    });
  }

  @Transactional()
  async post(id: string, version: number): Promise<Expense> {
    await this.postLocked(await this.lock(id, version));
    return this.get(id);
  }

  /** Voids a posted expense: project costs and stock receipts are reversed. */
  @Transactional()
  async void(id: string, dto: VoidExpenseDto): Promise<Expense> {
    const x = await this.lock(id, dto.version);
    if (x.status !== 'posted') {
      throw new BusinessRuleProblem(
        'Only a posted expense can be voided; delete a draft instead.',
        [{ field: 'status', code: 'notPosted', message: 'Not posted.' }],
      );
    }
    if (!dec(await this.payments.paid({ kind: 'expense', id })).isZero()) {
      throw new BusinessRuleProblem(
        'An expense with payments cannot be voided; reverse them first.',
        [{ field: 'payments', code: 'hasPayments', message: 'Has payments.' }],
      );
    }
    const reason = dto.reason.trim();
    const lines = await this.query<
      { id: string; allocation: ExpenseAllocation; inventory_movement_id: string | null }[]
    >(
      'SELECT id, allocation, inventory_movement_id FROM expense_lines WHERE expense_id = $1 ORDER BY sort_order',
      [id],
    );
    await this.ledger.reverseSources(
      'expense_line',
      lines.filter((l) => l.allocation === 'project').map((l) => l.id),
      1,
      `${x.expense_no}: ${reason}`,
    );
    for (const l of lines) {
      if (l.inventory_movement_id) {
        await this.inventory.reverseReceipt(l.inventory_movement_id, `${x.expense_no}: ${reason}`);
      }
    }
    await this.query(
      `UPDATE expenses SET status = 'voided', voided_at = now(), voided_by = $2, void_reason = $3,
              updated_by = $2, version = version + 1 WHERE id = $1`,
      [id, this.context.userId, reason],
    );
    await this.activity.record({
      action: 'expense.voided',
      entityType: 'expense',
      entityId: id,
      summary: `Kiadás sztornózva: ${x.expense_no} (${reason})`,
    });
    return this.get(id);
  }

  // Helpers ---------------------------------------------------------------------------------

  private async postLocked(x: Locked): Promise<void> {
    assertDraft(x);
    const lines = await this.query<
      {
        id: string;
        description: string;
        material_id: string | null;
        quantity: string;
        unit_code: string;
        unit_price_net: string;
        net: string;
        allocation: ExpenseAllocation;
        project_id: string | null;
        phase_id: string | null;
        warehouse_id: string | null;
        cost_category: CostCategory;
      }[]
    >(
      `SELECT id, description, material_id, quantity::text, unit_code, unit_price_net::text, net::text,
              allocation, project_id, phase_id, warehouse_id, cost_category
         FROM expense_lines WHERE expense_id = $1 ORDER BY sort_order, id`,
      [x.id],
    );
    if (lines.length === 0) {
      throw new ValidationProblem([
        { field: 'lines', code: 'required', message: 'An expense needs at least one line.' },
      ]);
    }
    const projectIds = [...new Set(lines.flatMap((l) => (l.project_id ? [l.project_id] : [])))];
    await this.assertProjectsOpen(projectIds);
    const costDate = x.fulfilment_date ?? x.document_date;
    const reference = x.document_number ? `${x.expense_no} (${x.document_number})` : x.expense_no;
    for (const l of lines.filter((l) => l.allocation === 'project')) {
      if (dec(l.net).isZero()) continue;
      await this.ledger.post({
        projectId: l.project_id!,
        phaseId: l.phase_id,
        costDate,
        category: l.cost_category,
        amountNet: l.net,
        sourceType: 'expense_line',
        sourceId: l.id,
        materialId: l.material_id,
        quantity: l.quantity,
        unitCode: l.unit_code,
        description: `${reference}: ${l.description}`,
      });
    }
    const byWarehouse = new Map<string, typeof lines>();
    for (const l of lines.filter((l) => l.allocation === 'warehouse')) {
      byWarehouse.set(l.warehouse_id!, [...(byWarehouse.get(l.warehouse_id!) ?? []), l]);
    }
    for (const [warehouseId, group] of byWarehouse) {
      const ids = await this.inventory.receiveForExpense(
        warehouseId,
        x.supplier_id,
        reference,
        group.map((l) => ({
          materialId: l.material_id!,
          quantity: l.quantity,
          unitCost: l.unit_price_net,
        })),
      );
      for (const [i, l] of group.entries()) {
        await this.query('UPDATE expense_lines SET inventory_movement_id = $2 WHERE id = $1', [
          l.id,
          ids[i],
        ]);
      }
    }
    await this.query(
      `UPDATE expenses SET status = 'posted', posted_at = now(), posted_by = $2, updated_by = $2,
              version = version + 1 WHERE id = $1`,
      [x.id, this.context.userId],
    );
    await this.activity.record({
      action: 'expense.posted',
      entityType: 'expense',
      entityId: x.id,
      summary: `Kiadás könyvelve: ${x.expense_no}`,
    });
  }

  private async lock(id: string, version?: number): Promise<Locked> {
    const [x] = await this.query<Locked[]>(
      `SELECT id, expense_no, supplier_id, document_number, document_date::text, fulfilment_date::text,
              status, version
         FROM expenses WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!x) throw new NotFoundException('Expense not found.');
    if (version !== undefined && x.version !== version) throw new StaleVersionProblem();
    return x;
  }

  /** The same supplier document must not be entered twice (until voided). */
  private async assertNotDuplicate(dto: SaveExpenseDto, id: string | null): Promise<void> {
    const documentNumber = clean(dto.documentNumber);
    if (!dto.supplierId || !documentNumber) return;
    const [clash] = await this.query<{ expense_no: string }[]>(
      `SELECT expense_no FROM expenses
        WHERE supplier_id = $1 AND lower(document_number) = lower($2) AND status <> 'voided'
          AND ($3::uuid IS NULL OR id <> $3)`,
      [dto.supplierId, documentNumber, id],
    );
    if (clash) {
      throw new ConflictProblem(`This document is already recorded as ${clash.expense_no}.`, [
        {
          field: 'documentNumber',
          code: 'duplicate',
          message: `Already recorded as ${clash.expense_no}.`,
        },
      ]);
    }
  }

  private async assertProjectsOpen(projectIds: string[]): Promise<void> {
    if (projectIds.length === 0) return;
    const closed = await this.query<{ project_no: string }[]>(
      `SELECT p.project_no FROM projects p JOIN project_statuses s ON s.id = p.status_id
        WHERE p.id = ANY($1::uuid[]) AND s.category IN ('closed', 'cancelled')`,
      [projectIds],
    );
    if (closed.length > 0) {
      throw new BusinessRuleProblem(
        `Closed projects cannot take new costs: ${closed.map((c) => c.project_no).join(', ')}.`,
        [{ field: 'lines', code: 'projectClosed', message: 'Closed project.' }],
      );
    }
  }

  /** Validates references and computes each line's amounts. */
  private async prepare(dto: SaveExpenseDto): Promise<PreparedLine[]> {
    const errors: { field: string; code: string; message: string }[] = [];
    if (dto.supplierId) {
      const [s] = await this.query<unknown[]>('SELECT 1 FROM suppliers WHERE id = $1', [
        dto.supplierId,
      ]);
      if (!s) errors.push({ field: 'supplierId', code: 'notFound', message: 'Unknown supplier.' });
    } else if (!clean(dto.vendorName)) {
      errors.push({
        field: 'vendorName',
        code: 'required',
        message: 'Name the seller or choose a supplier.',
      });
    }
    if (dto.dueDate && dto.dueDate < dto.documentDate) {
      errors.push({
        field: 'dueDate',
        code: 'beforeDocument',
        message: 'Before the document date.',
      });
    }
    const vats = await this.lookup<{ id: string; code: string; rate_percent: string }>(
      `SELECT id, code, rate_percent::text FROM vat_rates WHERE id = ANY($1::uuid[]) AND is_active`,
      dto.lines.map((l) => l.vatRateId),
    );
    const materials = await this.lookup<{ id: string; unit_code: string; is_stocked: boolean }>(
      `SELECT m.id, u.code AS unit_code, m.is_stock_tracked AS is_stocked FROM materials m JOIN units u ON u.id = m.unit_id
        WHERE m.id = ANY($1::uuid[])`,
      dto.lines.flatMap((l) => (l.materialId ? [l.materialId] : [])),
    );
    const projects = await this.lookup<{ id: string }>(
      'SELECT id FROM projects WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL',
      dto.lines.flatMap((l) => (l.projectId ? [l.projectId] : [])),
    );
    const phases = await this.lookup<{ id: string; project_id: string }>(
      'SELECT id, project_id FROM project_phases WHERE id = ANY($1::uuid[])',
      dto.lines.flatMap((l) => (l.phaseId ? [l.phaseId] : [])),
    );
    const warehouses = await this.lookup<{ id: string; is_active: boolean }>(
      'SELECT id, is_active FROM warehouses WHERE id = ANY($1::uuid[])',
      dto.lines.flatMap((l) => (l.warehouseId ? [l.warehouseId] : [])),
    );
    const prepared: PreparedLine[] = [];
    for (const [i, l] of dto.lines.entries()) {
      const at = (f: string) => `lines.${i}.${f}`;
      const vat = vats.get(l.vatRateId);
      if (!vat)
        errors.push({ field: at('vatRateId'), code: 'notFound', message: 'Unknown VAT rate.' });
      const material = l.materialId ? materials.get(l.materialId) : undefined;
      if (l.materialId && !material) {
        errors.push({ field: at('materialId'), code: 'notFound', message: 'Unknown material.' });
      }
      if (dec(l.quantity).lessThanOrEqualTo(0)) {
        errors.push({ field: at('quantity'), code: 'positive', message: 'Must be positive.' });
      }
      let unitCode = l.unitCode.trim();
      if (l.allocation === 'project') {
        if (!l.projectId || !projects.has(l.projectId)) {
          errors.push({ field: at('projectId'), code: 'required', message: 'Choose a project.' });
        } else if (l.phaseId && phases.get(l.phaseId)?.project_id !== l.projectId) {
          errors.push({
            field: at('phaseId'),
            code: 'notFound',
            message: 'Phase not on this project.',
          });
        }
      } else if (l.allocation === 'warehouse') {
        const w = l.warehouseId ? warehouses.get(l.warehouseId) : undefined;
        if (!w || !w.is_active) {
          errors.push({
            field: at('warehouseId'),
            code: 'required',
            message: 'Choose an active warehouse.',
          });
        }
        if (!material) {
          errors.push({
            field: at('materialId'),
            code: 'required',
            message: 'Stock needs a catalogue material.',
          });
        } else {
          if (!material.is_stocked) {
            errors.push({
              field: at('materialId'),
              code: 'notStocked',
              message: 'Not a stocked material.',
            });
          }
          unitCode = material.unit_code;
        }
      }
      if (!vat) continue;
      prepared.push({
        ...lineAmounts(l.quantity, l.unitPriceNet, vat.rate_percent),
        description: l.description.trim(),
        materialId: l.materialId ?? null,
        quantity: toFixedString(l.quantity, 4),
        unitCode,
        unitPriceNet: toFixedString(l.unitPriceNet, 4),
        vatRateId: vat.id,
        vatCode: vat.code,
        vatPercent: vat.rate_percent,
        allocation: l.allocation,
        projectId: l.allocation === 'project' ? (l.projectId ?? null) : null,
        phaseId: l.allocation === 'project' ? (l.phaseId ?? null) : null,
        warehouseId: l.allocation === 'warehouse' ? (l.warehouseId ?? null) : null,
        costCategory: l.allocation === 'warehouse' ? 'material' : (l.costCategory ?? 'material'),
      });
    }
    if (errors.length > 0) throw new ValidationProblem(errors);
    return prepared;
  }

  private async lookup<T extends { id: string }>(
    sql: string,
    ids: string[],
  ): Promise<Map<string, T>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await this.query<T[]>(sql, [unique]);
    return new Map(rows.map((r) => [r.id, r]));
  }

  private async writeLines(id: string, lines: PreparedLine[]): Promise<void> {
    for (const [i, l] of lines.entries()) {
      await this.query(
        `INSERT INTO expense_lines
           (expense_id, sort_order, description, material_id, quantity, unit_code, unit_price_net, vat_rate_id,
            vat_rate_code, vat_rate_percent, net, vat, gross, allocation, project_id, phase_id, warehouse_id,
            cost_category)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
        [
          id,
          i,
          l.description,
          l.materialId,
          l.quantity,
          l.unitCode,
          l.unitPriceNet,
          l.vatRateId,
          l.vatCode,
          l.vatPercent,
          l.net,
          l.vat,
          l.gross,
          l.allocation,
          l.projectId,
          l.phaseId,
          l.warehouseId,
          l.costCategory,
        ],
      );
    }
  }
}

function assertDraft(x: Locked): void {
  if (x.status !== 'draft') {
    throw new BusinessRuleProblem('A posted or voided expense cannot be changed.', [
      { field: 'status', code: 'notDraft', message: 'Not a draft.' },
    ]);
  }
}

function toSummary(r: HeaderRow): ExpenseSummary {
  return {
    id: r.id,
    expenseNo: r.expense_no,
    supplier: r.supplier_id ? { id: r.supplier_id, name: r.supplier_name ?? '' } : null,
    vendorName: r.vendor_name,
    documentNumber: r.document_number,
    documentDate: r.document_date,
    dueDate: r.due_date,
    totalNet: r.total_net,
    totalVat: r.total_vat,
    totalGross: r.total_gross,
    status: r.status,
    paymentStatus: r.payment_status,
    projects: r.projects ?? [],
  };
}
