import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  Invoice,
  InvoiceKind,
  InvoiceStatus,
  InvoiceSummary,
  ListResponse,
  PaymentStatus,
  ProjectIncome,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams, clean, containsPattern } from '../../common/database/sql.js';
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
import { lineAmounts } from '../expenses/expense-rules.js';
import { outstandingOf } from './finance-rules.js';
import type { CancelInvoiceDto, InvoiceQueryDto, SaveInvoiceDto } from './invoices.dto.js';
import { PaymentsService } from './payments.service.js';

interface InvoiceRow {
  id: string;
  invoice_number: string;
  project_id: string;
  project_no: string;
  project_name: string;
  customer_id: string;
  customer_name: string;
  kind: InvoiceKind;
  description: string | null;
  issue_date: string;
  fulfilment_date: string | null;
  due_date: string;
  vat_rate_id: string;
  vat_rate_code: string;
  vat_rate_percent: string;
  net: string;
  vat: string;
  gross: string;
  paid: string;
  status: InvoiceStatus;
  payment_status: PaymentStatus;
  overdue: boolean;
  provider: Invoice['provider'];
  external_url: string | null;
  cancelled_at: Date | null;
  cancel_reason: string | null;
  created_at: Date;
  created_by: string | null;
  created_by_name: string | null;
  version: number;
}

const TODAY = `(now() AT TIME ZONE 'Europe/Budapest')::date`;
const OVERDUE = `(i.status = 'issued' AND i.payment_status <> 'paid' AND i.due_date < ${TODAY})`;

const COLUMNS = `
  i.id, i.invoice_number, i.project_id, p.project_no, p.name AS project_name, i.customer_id,
  c.name AS customer_name, i.kind, i.description, i.issue_date::text, i.fulfilment_date::text,
  i.due_date::text, i.vat_rate_id, i.vat_rate_code, i.vat_rate_percent::text, i.net::text, i.vat::text,
  i.gross::text, coalesce((SELECT sum(pm.amount) FROM payments pm WHERE pm.invoice_id = i.id), 0)::text AS paid,
  i.status, i.payment_status, ${OVERDUE} AS overdue, i.provider, i.external_url, i.cancelled_at,
  i.cancel_reason, i.created_at, i.created_by, u.full_name AS created_by_name, i.version`;

const FROM = `
  FROM invoices i
  JOIN projects p ON p.id = i.project_id
  JOIN customers c ON c.id = i.customer_id
  LEFT JOIN users u ON u.id = i.created_by`;

interface Locked {
  id: string;
  invoice_number: string;
  project_id: string;
  status: InvoiceStatus;
  version: number;
}

/**
 * Outgoing invoices (W9), recorded after they were issued in an invoicing program.
 * Amounts: net as given, VAT at the chosen rate, rounded to fillér, gross = net + VAT.
 */
@Injectable()
export class InvoicesService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
    private readonly payments: PaymentsService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  async list(q: InvoiceQueryDto): Promise<ListResponse<InvoiceSummary>> {
    const params = new SqlParams();
    const where: string[] = ['TRUE'];
    if (q.status) where.push(`i.status = ${params.add(q.status)}`);
    if (q.paymentStatus) {
      where.push(`i.payment_status = ${params.add(q.paymentStatus)} AND i.status = 'issued'`);
    }
    if (q.projectId) where.push(`i.project_id = ${params.add(q.projectId)}`);
    if (q.customerId) where.push(`i.customer_id = ${params.add(q.customerId)}`);
    if (q.overdue) where.push(OVERDUE);
    if (q.search?.trim()) {
      const p = params.add(containsPattern(q.search));
      where.push(`(i.invoice_number ILIKE ${p} OR p.project_no ILIKE ${p}
        OR immutable_unaccent(lower(c.name)) LIKE immutable_unaccent(lower(${p})))`);
    }
    const rows = await this.query<(InvoiceRow & { total: string })[]>(
      `SELECT count(*) OVER () AS total, ${COLUMNS} ${FROM}
        WHERE ${where.join(' AND ')}
        ORDER BY i.issue_date DESC, i.invoice_number DESC
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    return toListResponse(rows.map(toSummary), rows[0] ? Number(rows[0].total) : 0, q);
  }

  async get(id: string): Promise<Invoice> {
    const [r] = await this.query<InvoiceRow[]>(`SELECT ${COLUMNS} ${FROM} WHERE i.id = $1`, [id]);
    if (!r) throw new NotFoundException('Invoice not found.');
    return {
      ...toSummary(r),
      description: r.description,
      fulfilmentDate: r.fulfilment_date,
      vatRate: { id: r.vat_rate_id, code: r.vat_rate_code, percent: r.vat_rate_percent },
      provider: r.provider,
      externalUrl: r.external_url,
      payments: await this.payments.list({ kind: 'invoice', id }),
      cancelledAt: r.cancelled_at?.toISOString() ?? null,
      cancelReason: r.cancel_reason,
      createdAt: r.created_at.toISOString(),
      createdBy: r.created_by ? { id: r.created_by, fullName: r.created_by_name ?? '' } : null,
      version: r.version,
    };
  }

  @Transactional()
  async create(dto: SaveInvoiceDto): Promise<Invoice> {
    const prepared = await this.prepare(dto, null);
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO invoices (invoice_number, project_id, customer_id, kind, description, issue_date, fulfilment_date,
                             due_date, vat_rate_id, vat_rate_code, vat_rate_percent, net, vat, gross, external_url,
                             created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $16) RETURNING id`,
      [...prepared, this.context.userId],
    );
    await this.activity.record({
      action: 'invoice.recorded',
      entityType: 'invoice',
      entityId: row!.id,
      projectId: dto.projectId,
      summary: `Számla rögzítve: ${dto.invoiceNumber.trim()}, ${prepared[13]} Ft bruttó`,
    });
    return this.get(row!.id);
  }

  @Transactional()
  async update(id: string, dto: SaveInvoiceDto): Promise<Invoice> {
    const inv = await this.lock(id, dto.version);
    await this.assertNoPayments(inv, 'changed');
    const prepared = await this.prepare(dto, id);
    await this.query(
      `UPDATE invoices SET invoice_number = $2, project_id = $3, customer_id = $4, kind = $5, description = $6,
              issue_date = $7, fulfilment_date = $8, due_date = $9, vat_rate_id = $10, vat_rate_code = $11,
              vat_rate_percent = $12, net = $13, vat = $14, gross = $15, external_url = $16, updated_by = $17,
              version = version + 1
        WHERE id = $1`,
      [id, ...prepared, this.context.userId],
    );
    return this.get(id);
  }

  @Transactional()
  async cancel(id: string, dto: CancelInvoiceDto): Promise<Invoice> {
    const inv = await this.lock(id, dto.version);
    await this.assertNoPayments(inv, 'cancelled');
    await this.query(
      `UPDATE invoices SET status = 'cancelled', cancelled_at = now(), cancelled_by = $2, cancel_reason = $3,
              updated_by = $2, version = version + 1 WHERE id = $1`,
      [id, this.context.userId, dto.reason.trim()],
    );
    await this.activity.record({
      action: 'invoice.cancelled',
      entityType: 'invoice',
      entityId: id,
      projectId: inv.project_id,
      summary: `Számla érvénytelenítve: ${inv.invoice_number} (${dto.reason.trim()})`,
    });
    return this.get(id);
  }

  /** Invoiced, received and outstanding amounts of a project (W9). */
  async projectIncome(projectId: string, contractValue: string | null): Promise<ProjectIncome> {
    const [r] = await this.query<
      {
        net: string;
        gross: string;
        received: string;
        overdue_gross: string;
        overdue_paid: string;
      }[]
    >(
      `SELECT coalesce(sum(i.net), 0)::text AS net, coalesce(sum(i.gross), 0)::text AS gross,
              coalesce((SELECT sum(pm.amount) FROM payments pm
                         JOIN invoices pi ON pi.id = pm.invoice_id
                        WHERE pi.project_id = $1 AND pi.status = 'issued'), 0)::text AS received,
              coalesce(sum(i.gross) FILTER (WHERE ${OVERDUE}), 0)::text AS overdue_gross,
              coalesce((SELECT sum(pm.amount) FROM payments pm
                         JOIN invoices i ON i.id = pm.invoice_id
                        WHERE i.project_id = $1 AND ${OVERDUE}), 0)::text AS overdue_paid
         FROM invoices i WHERE i.project_id = $1 AND i.status = 'issued'`,
      [projectId],
    );
    const row = r!;
    return {
      invoicedNet: toFixedString(row.net),
      invoicedGross: toFixedString(row.gross),
      received: toFixedString(row.received),
      outstanding: outstandingOf(row.gross, row.received),
      notInvoicedNet:
        contractValue === null ? null : toFixedString(dec(contractValue).minus(dec(row.net))),
      overdueGross: outstandingOf(row.overdue_gross, row.overdue_paid),
    };
  }

  // Helpers ---------------------------------------------------------------------------------

  private async lock(id: string, version?: number): Promise<Locked> {
    const [inv] = await this.query<Locked[]>(
      'SELECT id, invoice_number, project_id, status, version FROM invoices WHERE id = $1 FOR UPDATE',
      [id],
    );
    if (!inv) throw new NotFoundException('Invoice not found.');
    if (version !== undefined && inv.version !== version) throw new StaleVersionProblem();
    return inv;
  }

  private async assertNoPayments(inv: Locked, action: 'changed' | 'cancelled'): Promise<void> {
    if (inv.status !== 'issued') {
      throw new BusinessRuleProblem('A cancelled invoice cannot be changed.', [
        { field: 'status', code: 'cancelled', message: 'Cancelled.' },
      ]);
    }
    const paid = await this.payments.paid({ kind: 'invoice', id: inv.id });
    if (!dec(paid).isZero()) {
      throw new BusinessRuleProblem(
        `An invoice with payments cannot be ${action}; reverse the payments first.`,
        [{ field: 'payments', code: 'hasPayments', message: 'Has payments.' }],
      );
    }
  }

  /** Validates and returns the column values in INSERT order (without created_by). */
  private async prepare(dto: SaveInvoiceDto, id: string | null): Promise<unknown[]> {
    const errors: { field: string; code: string; message: string }[] = [];
    const [project] = await this.query<{ customer_id: string }[]>(
      'SELECT customer_id FROM projects WHERE id = $1 AND deleted_at IS NULL',
      [dto.projectId],
    );
    if (!project)
      errors.push({ field: 'projectId', code: 'notFound', message: 'Unknown project.' });
    const [vat] = await this.query<{ id: string; code: string; rate_percent: string }[]>(
      'SELECT id, code, rate_percent::text FROM vat_rates WHERE id = $1 AND is_active',
      [dto.vatRateId],
    );
    if (!vat) errors.push({ field: 'vatRateId', code: 'notFound', message: 'Unknown VAT rate.' });
    if (dto.dueDate < dto.issueDate) {
      errors.push({ field: 'dueDate', code: 'beforeIssue', message: 'Before the issue date.' });
    }
    if (errors.length > 0) throw new ValidationProblem(errors);
    const number = dto.invoiceNumber.trim();
    const [clash] = await this.query<unknown[]>(
      `SELECT 1 FROM invoices WHERE lower(invoice_number) = lower($1) AND ($2::uuid IS NULL OR id <> $2)`,
      [number, id],
    );
    if (clash) {
      throw new ConflictProblem('This invoice number is already recorded.', [
        { field: 'invoiceNumber', code: 'taken', message: 'Already recorded.' },
      ]);
    }
    const amounts = lineAmounts('1', dto.net, vat!.rate_percent);
    return [
      number,
      dto.projectId,
      project!.customer_id,
      dto.kind,
      clean(dto.description) ?? null,
      dto.issueDate,
      dto.fulfilmentDate ?? null,
      dto.dueDate,
      vat!.id,
      vat!.code,
      vat!.rate_percent,
      amounts.net,
      amounts.vat,
      amounts.gross,
      clean(dto.externalUrl) ?? null,
    ];
  }
}

function toSummary(r: InvoiceRow): InvoiceSummary {
  return {
    id: r.id,
    invoiceNumber: r.invoice_number,
    project: { id: r.project_id, projectNo: r.project_no, name: r.project_name },
    customer: { id: r.customer_id, name: r.customer_name },
    kind: r.kind,
    issueDate: r.issue_date,
    dueDate: r.due_date,
    net: r.net,
    vat: r.vat,
    gross: r.gross,
    paid: toFixedString(r.paid),
    outstanding: r.status === 'issued' ? outstandingOf(r.gross, r.paid) : '0.00',
    status: r.status,
    paymentStatus: r.payment_status,
    overdue: r.overdue,
  };
}
