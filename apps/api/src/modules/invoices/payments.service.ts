import { Injectable, NotFoundException } from '@nestjs/common';
import type { Payment, PaymentMethod } from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { clean } from '../../common/database/sql.js';
import { dec, toFixedString } from '../../common/decimal/decimal.js';
import { BusinessRuleProblem, ValidationProblem } from '../../common/errors/problem.exception.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import { outstandingOf, paymentStatusOf } from './finance-rules.js';
import type { RecordPaymentDto } from './invoices.dto.js';

interface PaymentRow {
  id: string;
  direction: 'incoming' | 'outgoing';
  amount: string;
  paid_on: string;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  reversal_of_id: string | null;
  reversed: boolean;
  created_at: Date;
  created_by: string | null;
  created_by_name: string | null;
}

type Target = { kind: 'invoice'; id: string } | { kind: 'expense'; id: string };

/**
 * Payments matched to invoices (incoming) and expenses (outgoing), W9. Append-only: a
 * mistaken payment is reversed with a negative row. Each document's payment status is
 * recomputed after every change.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  /** The payments of an invoice or expense, newest first. */
  async list(target: Target): Promise<Payment[]> {
    const rows = await this.query<PaymentRow[]>(
      `SELECT p.id, p.direction, p.amount::text, p.paid_on::text, p.method, p.reference, p.notes,
              p.reversal_of_id,
              EXISTS (SELECT 1 FROM payments r WHERE r.reversal_of_id = p.id) AS reversed,
              p.created_at, p.created_by, u.full_name AS created_by_name
         FROM payments p LEFT JOIN users u ON u.id = p.created_by
        WHERE ${target.kind === 'invoice' ? 'p.invoice_id' : 'p.expense_id'} = $1
        ORDER BY p.paid_on DESC, p.created_at DESC`,
      [target.id],
    );
    return rows.map((r) => ({
      id: r.id,
      direction: r.direction,
      amount: r.amount,
      paidOn: r.paid_on,
      method: r.method,
      reference: r.reference,
      notes: r.notes,
      reversalOfId: r.reversal_of_id,
      reversed: r.reversed,
      createdAt: r.created_at.toISOString(),
      createdBy: r.created_by ? { id: r.created_by, fullName: r.created_by_name ?? '' } : null,
    }));
  }

  /** Net amount paid on an invoice or expense (reversals included). */
  async paid(target: Target): Promise<string> {
    const [row] = await this.query<{ paid: string }[]>(
      `SELECT coalesce(sum(amount), 0)::text AS paid FROM payments
        WHERE ${target.kind === 'invoice' ? 'invoice_id' : 'expense_id'} = $1`,
      [target.id],
    );
    return toFixedString(row?.paid ?? '0');
  }

  @Transactional()
  async recordForInvoice(invoiceId: string, dto: RecordPaymentDto): Promise<void> {
    const [inv] = await this.query<
      {
        invoice_number: string;
        status: string;
        gross: string;
        issue_date: string;
        project_id: string;
        customer_id: string;
      }[]
    >(
      `SELECT invoice_number, status, gross::text, issue_date::text, project_id, customer_id
         FROM invoices WHERE id = $1 FOR UPDATE`,
      [invoiceId],
    );
    if (!inv) throw new NotFoundException('Invoice not found.');
    if (inv.status !== 'issued') {
      throw new BusinessRuleProblem('Payments can be recorded only on an issued invoice.', [
        { field: 'status', code: 'notIssued', message: 'Not issued.' },
      ]);
    }
    const target: Target = { kind: 'invoice', id: invoiceId };
    await this.assertAmount(dto, inv.gross, await this.paid(target), inv.issue_date);
    await this.insert(dto, 'incoming', {
      invoice_id: invoiceId,
      project_id: inv.project_id,
      customer_id: inv.customer_id,
    });
    await this.refresh(target);
    await this.activity.record({
      action: 'payment.received',
      entityType: 'invoice',
      entityId: invoiceId,
      projectId: inv.project_id,
      summary: `Befizetés: ${toFixedString(dto.amount)} Ft (${inv.invoice_number})`,
    });
  }

  @Transactional()
  async recordForExpense(expenseId: string, dto: RecordPaymentDto): Promise<void> {
    const [x] = await this.query<
      {
        expense_no: string;
        status: string;
        total_gross: string;
        document_date: string;
        supplier_id: string | null;
      }[]
    >(
      `SELECT expense_no, status, total_gross::text, document_date::text, supplier_id
         FROM expenses WHERE id = $1 FOR UPDATE`,
      [expenseId],
    );
    if (!x) throw new NotFoundException('Expense not found.');
    if (x.status !== 'posted') {
      throw new BusinessRuleProblem('Payments can be recorded only on a posted expense.', [
        { field: 'status', code: 'notPosted', message: 'Not posted.' },
      ]);
    }
    const target: Target = { kind: 'expense', id: expenseId };
    await this.assertAmount(dto, x.total_gross, await this.paid(target), x.document_date);
    await this.insert(dto, 'outgoing', { expense_id: expenseId, supplier_id: x.supplier_id });
    await this.refresh(target);
    await this.activity.record({
      action: 'payment.made',
      entityType: 'expense',
      entityId: expenseId,
      summary: `Kifizetés: ${toFixedString(dto.amount)} Ft (${x.expense_no})`,
    });
  }

  /** Reverses a payment with a negative row; returns the document it belonged to. */
  @Transactional()
  async reverse(paymentId: string, reason: string): Promise<Target> {
    const [p] = await this.query<
      {
        id: string;
        invoice_id: string | null;
        expense_id: string | null;
        amount: string;
        reversal_of_id: string | null;
        reversed: boolean;
        project_id: string | null;
      }[]
    >(
      `SELECT p.id, p.invoice_id, p.expense_id, p.amount::text, p.reversal_of_id, p.project_id,
              EXISTS (SELECT 1 FROM payments r WHERE r.reversal_of_id = p.id) AS reversed
         FROM payments p WHERE p.id = $1 FOR UPDATE`,
      [paymentId],
    );
    if (!p) throw new NotFoundException('Payment not found.');
    if (p.reversal_of_id || p.reversed) {
      throw new BusinessRuleProblem('This payment is already reversed or is a reversal.', [
        { field: 'reversalOfId', code: 'alreadyReversed', message: 'Already reversed.' },
      ]);
    }
    await this.query(
      `INSERT INTO payments (direction, invoice_id, expense_id, project_id, customer_id, supplier_id, amount,
                             paid_on, method, reference, notes, reversal_of_id, created_by)
       SELECT direction, invoice_id, expense_id, project_id, customer_id, supplier_id, -amount,
              (now() AT TIME ZONE 'Europe/Budapest')::date, method, reference, $2, id, $3
         FROM payments WHERE id = $1`,
      [paymentId, `Sztornó: ${reason.trim()}`, this.context.userId],
    );
    const target: Target = p.invoice_id
      ? { kind: 'invoice', id: p.invoice_id }
      : { kind: 'expense', id: p.expense_id! };
    await this.refresh(target);
    await this.activity.record({
      action: 'payment.reversed',
      entityType: target.kind,
      entityId: target.id,
      projectId: p.project_id,
      summary: `Fizetés sztornózva: ${p.amount} Ft (${reason.trim()})`,
    });
    return target;
  }

  private async assertAmount(
    dto: RecordPaymentDto,
    gross: string,
    paid: string,
    documentDate: string,
  ): Promise<void> {
    const errors: { field: string; code: string; message: string }[] = [];
    const amount = dec(dto.amount);
    const open = outstandingOf(gross, paid);
    if (amount.lessThanOrEqualTo(0)) {
      errors.push({ field: 'amount', code: 'positive', message: 'Must be positive.' });
    } else if (amount.greaterThan(dec(open))) {
      errors.push({ field: 'amount', code: 'overpaid', message: `At most ${open} is open.` });
    }
    if (dto.paidOn < documentDate) {
      errors.push({
        field: 'paidOn',
        code: 'beforeDocument',
        message: 'Before the document date.',
      });
    }
    const [{ future } = { future: false }] = await this.query<{ future: boolean }[]>(
      `SELECT $1::date > (now() AT TIME ZONE 'Europe/Budapest')::date AS future`,
      [dto.paidOn],
    );
    if (future)
      errors.push({ field: 'paidOn', code: 'future', message: 'Cannot be in the future.' });
    if (errors.length > 0) throw new ValidationProblem(errors);
  }

  private async insert(
    dto: RecordPaymentDto,
    direction: 'incoming' | 'outgoing',
    links: Partial<
      Record<
        'invoice_id' | 'expense_id' | 'project_id' | 'customer_id' | 'supplier_id',
        string | null
      >
    >,
  ): Promise<void> {
    await this.query(
      `INSERT INTO payments (direction, invoice_id, expense_id, project_id, customer_id, supplier_id, amount,
                             paid_on, method, reference, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        direction,
        links.invoice_id ?? null,
        links.expense_id ?? null,
        links.project_id ?? null,
        links.customer_id ?? null,
        links.supplier_id ?? null,
        toFixedString(dto.amount),
        dto.paidOn,
        dto.method,
        clean(dto.reference) ?? null,
        clean(dto.notes) ?? null,
        this.context.userId,
      ],
    );
  }

  /** Recomputes and stores a document's payment status. */
  private async refresh(target: Target): Promise<void> {
    const paid = await this.paid(target);
    if (target.kind === 'invoice') {
      const [inv] = await this.query<{ gross: string }[]>(
        'SELECT gross::text FROM invoices WHERE id = $1',
        [target.id],
      );
      await this.query('UPDATE invoices SET payment_status = $2 WHERE id = $1', [
        target.id,
        paymentStatusOf(inv!.gross, paid),
      ]);
    } else {
      const [x] = await this.query<{ total_gross: string }[]>(
        'SELECT total_gross::text FROM expenses WHERE id = $1',
        [target.id],
      );
      await this.query('UPDATE expenses SET payment_status = $2 WHERE id = $1', [
        target.id,
        paymentStatusOf(x!.total_gross, paid),
      ]);
    }
  }
}
