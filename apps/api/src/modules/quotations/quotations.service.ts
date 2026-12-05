import { buffer as readAll } from 'node:stream/consumers';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  DiscountType,
  ListResponse,
  PermissionKey,
  Quotation,
  QuotationItem,
  QuotationItemCategory,
  QuotationKind,
  QuotationPartySnapshot,
  QuotationRevision,
  QuotationStatus,
  QuotationSummary,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams, clean, searchCondition } from '../../common/database/sql.js';
import { dec, toFixedString } from '../../common/decimal/decimal.js';
import {
  BusinessRuleProblem,
  StaleVersionProblem,
  ValidationProblem,
} from '../../common/errors/problem.exception.js';
import { pageOffset, parseSort, toListResponse } from '../../common/pagination/pagination.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectAccessPolicy } from '../access-control/project-access.policy.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import { FileStorageService } from '../files/file-storage.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NumberingService } from '../numbering/numbering.service.js';
import { PdfRenderer } from '../pdf/pdf-renderer.js';
import { ProjectSetupService } from '../project-setup/project-setup.service.js';
import {
  type DiscountType as EngineDiscountType,
  QUOTATION_CALC_ENGINE_VERSION,
  priceQuotation,
} from '../pricing-engine/quotation-pricing.js';
import { type QuotationPdfData, quotationFooter, renderQuotationHtml } from './quotation-pdf.js';
import type {
  CreateQuotationDto,
  QuotationDecisionDto,
  QuotationItemDto,
  QuotationQueryDto,
  UpdateQuotationDraftDto,
} from './quotations.dto.js';

export const QUOTATION_NUMBER = { key: 'quotation', prefix: 'AJ' } as const;
const PDF_MAX_BYTES = 20 * 1024 * 1024;
const TODAY = `(now() AT TIME ZONE 'Europe/Budapest')::date`;

interface SummaryRow {
  id: string;
  quotation_no: string;
  kind: QuotationKind;
  title: string;
  status: QuotationStatus;
  customer_id: string;
  customer_name: string;
  project_id: string | null;
  project_no: string | null;
  project_name: string | null;
  revision_no: number;
  currency: string;
  net_total: string;
  gross_total: string;
  issue_date: string;
  valid_until: string;
  is_expired: boolean;
  updated_at: Date;
}

interface RevisionRow {
  id: string;
  quotation_id: string;
  revision_no: number;
  status: QuotationStatus;
  title: string;
  description: string | null;
  notes: string | null;
  payment_terms: string | null;
  issue_date: string;
  valid_until: string;
  currency: string;
  discount_type: DiscountType;
  discount_value: string;
  net_total: string;
  discount_total: string;
  vat_total: string;
  gross_total: string;
  customer_snapshot: QuotationPartySnapshot | null;
  company_snapshot: QuotationPartySnapshot | null;
  pdf_file_id: string | null;
  calc_engine_version: string;
  source_ce_revision_id: string | null;
  sent_at: Date | null;
  decided_at: Date | null;
  decided_by: string | null;
  decided_by_name: string | null;
  decision_note: string | null;
  locked_at: Date | null;
  version: number;
}

interface ItemRow {
  id: string;
  sort_order: number;
  category: QuotationItemCategory | null;
  description: string;
  quantity: string;
  unit_id: string | null;
  unit_code: string;
  unit_price: string;
  discount_percent: string;
  vat_rate_id: string | null;
  vat_rate_code: string;
  vat_rate_percent: string;
  net_amount: string;
  document_discount_amount: string;
  vat_amount: string;
  gross_amount: string;
}

interface HeaderRow {
  id: string;
  quotation_no: string;
  kind: QuotationKind;
  title: string;
  status: QuotationStatus;
  customer_id: string;
  customer_name: string;
  project_id: string | null;
  project_no: string | null;
  project_name: string | null;
  current_revision_id: string;
  accepted_revision_id: string | null;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
}

interface PricedItem {
  category: QuotationItemCategory | null;
  description: string;
  quantity: string;
  unitId: string;
  unitCode: string;
  unitPrice: string;
  discountPercent: string;
  vatRateId: string;
  vatRateCode: string;
  vatRatePercent: string;
  sourceCeSectionId?: string | null;
  sourceCeItemId?: string | null;
}

/** A quotation generated from a finalized estimate revision (W2). */
export interface GeneratedQuotation {
  customerId: string;
  projectId: string | null;
  kind: QuotationKind;
  title: string;
  currency: string;
  sourceCeRevisionId: string;
  vatRateId: string;
  lines: {
    description: string;
    quantity: string;
    unitId: string | null;
    unitCode: string;
    unitPrice: string;
    sourceSectionId: string | null;
    sourceItemId: string | null;
  }[];
}

const SUMMARY_SELECT = `
  SELECT q.id, q.quotation_no, q.kind, q.title, q.status, q.updated_at,
         c.id AS customer_id, c.name AS customer_name,
         p.id AS project_id, p.project_no, p.name AS project_name,
         r.revision_no, r.currency, r.net_total, r.gross_total, r.issue_date, r.valid_until,
         (r.status IN ('sent', 'viewed') AND r.valid_until < ${TODAY}) AS is_expired`;
const SUMMARY_FROM = `
    FROM quotations q
    JOIN quotation_revisions r ON r.id = q.current_revision_id
    JOIN customers c ON c.id = q.customer_id
    LEFT JOIN projects p ON p.id = q.project_id`;

const SORTABLE = {
  quotationNo: 'q.quotation_no',
  title: 'q.title',
  customer: 'c.name',
  status: 'q.status',
  issueDate: 'r.issue_date',
  validUntil: 'r.valid_until',
  netTotal: 'r.net_total',
  updatedAt: 'q.updated_at',
} as const;

function toSummary(r: SummaryRow): QuotationSummary {
  return {
    id: r.id,
    quotationNo: r.quotation_no,
    kind: r.kind,
    title: r.title,
    status: r.status,
    customer: { id: r.customer_id, name: r.customer_name },
    project: r.project_id
      ? { id: r.project_id, projectNo: r.project_no ?? '', name: r.project_name ?? '' }
      : null,
    revisionNo: r.revision_no,
    currency: r.currency,
    netTotal: r.net_total,
    grossTotal: r.gross_total,
    issueDate: r.issue_date,
    validUntil: r.valid_until,
    isExpired: r.is_expired,
    updatedAt: r.updated_at.toISOString(),
  };
}

function toItem(r: ItemRow): QuotationItem {
  return {
    id: r.id,
    sortOrder: r.sort_order,
    category: r.category,
    description: r.description,
    quantity: r.quantity,
    unitId: r.unit_id,
    unitCode: r.unit_code,
    unitPrice: r.unit_price,
    discountPercent: r.discount_percent,
    vatRateId: r.vat_rate_id,
    vatRateCode: r.vat_rate_code,
    vatRatePercent: r.vat_rate_percent,
    netAmount: r.net_amount,
    documentDiscountAmount: r.document_discount_amount,
    vatAmount: r.vat_amount,
    grossAmount: r.gross_amount,
  };
}

@Injectable()
export class QuotationsService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly access: ProjectAccessPolicy,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
    private readonly numbering: NumberingService,
    private readonly files: FileStorageService,
    private readonly notifications: NotificationsService,
    private readonly pdf: PdfRenderer,
    private readonly projectSetup: ProjectSetupService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  private get userId(): string | null {
    return this.context.userId;
  }

  /**
   * Quotations the user may see with `permission`: scope `all` sees every one; narrower
   * scopes see quotations of projects they can access, plus the ones they created.
   */
  private visibility(user: AuthUser, permission: PermissionKey, params: SqlParams): string {
    const scope = user.permissions[permission];
    if (!scope) return 'FALSE';
    if (scope === 'all') return 'TRUE';
    const project = this.access.condition(user, 'projects.read', 'p', params);
    return `((q.project_id IS NOT NULL AND ${project}) OR q.created_by = ${params.add(user.id)})`;
  }

  // ------------------------------------------------------------------ reading

  async list(user: AuthUser, q: QuotationQueryDto): Promise<ListResponse<QuotationSummary>> {
    const params = new SqlParams();
    const where = ['q.deleted_at IS NULL', this.visibility(user, 'quotations.read', params)];
    if (q.status === 'open') where.push(`q.status IN ('sent', 'viewed')`);
    else if (q.status) where.push(`q.status = ANY(${params.add(q.status.split(','))}::text[])`);
    if (q.customerId) where.push(`q.customer_id = ${params.add(q.customerId)}`);
    if (q.projectId) where.push(`q.project_id = ${params.add(q.projectId)}`);
    if (q.kind) where.push(`q.kind = ${params.add(q.kind)}`);
    if (q.search?.trim()) {
      const term = q.search.trim();
      where.push(`(${searchCondition('q.title', term, params)}
        OR ${searchCondition('q.quotation_no', term, params)}
        OR ${searchCondition('c.name', term, params)})`);
    }
    const order = parseSort(q.sort, SORTABLE, [{ column: 'q.updated_at', direction: 'DESC' }])
      .map((t) => `${t.column} ${t.direction} NULLS LAST`)
      .join(', ');
    const whereSql = where.join(' AND ');
    const countValues = [...params.values];
    const rows = await this.query<SummaryRow[]>(
      `${SUMMARY_SELECT} ${SUMMARY_FROM} WHERE ${whereSql}
        ORDER BY ${order}, q.id
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    const [count] = await this.query<{ count: string }[]>(
      `SELECT count(*) ${SUMMARY_FROM} WHERE ${whereSql}`,
      countValues,
    );
    return toListResponse(rows.map(toSummary), Number(count?.count ?? 0), q);
  }

  async get(user: AuthUser, id: string, revisionId?: string): Promise<Quotation> {
    const header = await this.header(user, id, 'quotations.read');
    return this.load(header, revisionId);
  }

  /** The quotation if visible with `permission`: 404 when not visible at all, 403 when read-only. */
  private async header(
    user: AuthUser,
    id: string,
    permission: PermissionKey,
    lock = false,
  ): Promise<HeaderRow> {
    const params = new SqlParams();
    const idParam = params.add(id);
    const visible = this.visibility(user, permission, params);
    const readable =
      permission === 'quotations.read' ? visible : this.visibility(user, 'quotations.read', params);
    const [row] = await this.query<(HeaderRow & { allowed: boolean })[]>(
      `SELECT q.id, q.quotation_no, q.kind, q.title, q.status, q.customer_id, c.name AS customer_name,
              q.project_id, p.project_no, p.name AS project_name, q.current_revision_id,
              q.accepted_revision_id, q.created_by, q.created_at, q.updated_at, (${visible}) AS allowed
         FROM quotations q
         JOIN customers c ON c.id = q.customer_id
         LEFT JOIN projects p ON p.id = q.project_id
        WHERE q.id = ${idParam} AND q.deleted_at IS NULL AND (${readable})
        ${lock ? 'FOR UPDATE OF q' : ''}`,
      params.values,
    );
    if (!row) throw new NotFoundException('Quotation not found.');
    if (!row.allowed) throw forbidden();
    return row;
  }

  private async load(h: HeaderRow, revisionId?: string): Promise<Quotation> {
    const refs = await this.query<
      {
        id: string;
        revision_no: number;
        status: QuotationStatus;
        net_total: string;
        gross_total: string;
        issue_date: string;
        sent_at: Date | null;
      }[]
    >(
      `SELECT id, revision_no, status, net_total, gross_total, issue_date, sent_at
         FROM quotation_revisions WHERE quotation_id = $1 ORDER BY revision_no DESC`,
      [h.id],
    );
    const wanted = revisionId ?? h.current_revision_id;
    if (!refs.some((r) => r.id === wanted)) throw new NotFoundException('Revision not found.');
    const [isExpired] = await this.query<{ expired: boolean }[]>(
      `SELECT (status IN ('sent', 'viewed') AND valid_until < ${TODAY}) AS expired
         FROM quotation_revisions WHERE id = $1`,
      [h.current_revision_id],
    );
    return {
      id: h.id,
      quotationNo: h.quotation_no,
      kind: h.kind,
      title: h.title,
      status: h.status,
      isExpired: isExpired?.expired ?? false,
      customer: { id: h.customer_id, name: h.customer_name },
      project: h.project_id
        ? { id: h.project_id, projectNo: h.project_no ?? '', name: h.project_name ?? '' }
        : null,
      acceptedRevisionId: h.accepted_revision_id,
      revision: await this.revision(wanted),
      currentRevisionId: h.current_revision_id,
      revisions: refs.map((r) => ({
        id: r.id,
        revisionNo: r.revision_no,
        status: r.status,
        netTotal: r.net_total,
        grossTotal: r.gross_total,
        issueDate: r.issue_date,
        sentAt: r.sent_at?.toISOString() ?? null,
      })),
      createdAt: h.created_at.toISOString(),
      updatedAt: h.updated_at.toISOString(),
    };
  }

  private async revision(id: string): Promise<QuotationRevision> {
    const [r] = await this.query<RevisionRow[]>(
      `SELECT r.*, u.full_name AS decided_by_name
         FROM quotation_revisions r LEFT JOIN users u ON u.id = r.decided_by
        WHERE r.id = $1`,
      [id],
    );
    if (!r) throw new NotFoundException('Revision not found.');
    const items = (
      await this.query<ItemRow[]>(
        `SELECT * FROM quotation_items WHERE revision_id = $1 ORDER BY sort_order, id`,
        [id],
      )
    ).map(toItem);
    const priced = priceQuotation(
      items.map((i) => ({
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        discountPercent: i.discountPercent,
        vatRatePercent: i.vatRatePercent,
        vatRateCode: i.vatRateCode,
      })),
      r.discount_type,
      r.discount_value,
    );
    return {
      id: r.id,
      revisionNo: r.revision_no,
      status: r.status,
      title: r.title,
      description: r.description,
      notes: r.notes,
      paymentTerms: r.payment_terms,
      issueDate: r.issue_date,
      validUntil: r.valid_until,
      currency: r.currency,
      discountType: r.discount_type,
      discountValue: r.discount_value,
      subtotal: toFixedString(priced.subtotal),
      discountTotal: r.discount_total,
      netTotal: r.net_total,
      vatTotal: r.vat_total,
      grossTotal: r.gross_total,
      items,
      vatBreakdown: priced.vatBreakdown.map((g) => ({
        vatRateCode: g.vatRateCode,
        vatRatePercent: toFixedString(g.vatRatePercent, 4),
        netAmount: toFixedString(g.netAmount),
        vatAmount: toFixedString(g.vatAmount),
        grossAmount: toFixedString(g.grossAmount),
      })),
      sentAt: r.sent_at?.toISOString() ?? null,
      decidedAt: r.decided_at?.toISOString() ?? null,
      decidedBy: r.decided_by ? { id: r.decided_by, fullName: r.decided_by_name ?? '' } : null,
      decisionNote: r.decision_note,
      lockedAt: r.locked_at?.toISOString() ?? null,
      hasPdf: r.pdf_file_id !== null,
      calcEngineVersion: r.calc_engine_version,
      sourceEstimate: await this.sourceEstimate(r.source_ce_revision_id),
      version: r.version,
    };
  }

  private async sourceEstimate(
    revisionId: string | null,
  ): Promise<QuotationRevision['sourceEstimate']> {
    if (!revisionId) return null;
    const [row] = await this.query<
      {
        estimate_id: string;
        estimate_no: string;
        revision_no: number;
        net_price: string;
      }[]
    >(
      `SELECT e.id AS estimate_id, e.estimate_no, r.revision_no, r.net_price::text
         FROM cost_estimate_revisions r JOIN cost_estimates e ON e.id = r.cost_estimate_id
        WHERE r.id = $1`,
      [revisionId],
    );
    return row
      ? {
          estimateId: row.estimate_id,
          estimateNo: row.estimate_no,
          revisionId,
          revisionNo: row.revision_no,
          netPrice: row.net_price,
        }
      : null;
  }

  // ------------------------------------------------------------------ writing

  @Transactional()
  async create(user: AuthUser, dto: CreateQuotationDto): Promise<Quotation> {
    const kind = dto.kind ?? 'original';
    await this.assertCustomer(dto.customerId);
    if (dto.projectId) await this.assertProject(user, dto.projectId, dto.customerId);
    if (kind !== 'original' && !dto.projectId) {
      throw new ValidationProblem([
        { field: 'projectId', code: 'required', message: 'A change order belongs to a project.' },
      ]);
    }
    const [defaults] = await this.query<
      {
        today: string;
        validity: number;
        currency: string;
        payment_terms: string | null;
        terms: string | null;
      }[]
    >(
      `SELECT ${TODAY}::text AS today, quotation_validity_days AS validity, default_currency AS currency,
              default_payment_terms AS payment_terms, default_quotation_terms AS terms
         FROM company_profile WHERE id = 1`,
    );
    const issueDate = dto.issueDate ?? defaults!.today;
    const validUntil = dto.validUntil ?? addDays(issueDate, defaults!.validity);
    checkValidity(issueDate, validUntil);
    const items = await this.resolveItems(dto.items ?? []);
    const quotationNo = await this.numbering.next(QUOTATION_NUMBER);

    const [q] = await this.query<{ id: string }[]>(
      `INSERT INTO quotations (quotation_no, customer_id, project_id, kind, title, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
      [quotationNo, dto.customerId, dto.projectId ?? null, kind, dto.title.trim(), this.userId],
    );
    const revisionId = await this.insertRevision(q!.id, 1, {
      title: dto.title.trim(),
      description: clean(dto.description) ?? null,
      notes: defaults!.terms,
      paymentTerms: defaults!.payment_terms,
      issueDate,
      validUntil,
      currency: defaults!.currency,
      discountType: 'none',
      discountValue: '0',
    });
    await this.writeItems(revisionId, items, 'none', '0');
    await this.query(`UPDATE quotations SET current_revision_id = $1 WHERE id = $2`, [
      revisionId,
      q!.id,
    ]);
    await this.activity.record({
      action: 'quotation.created',
      entityType: 'quotation',
      entityId: q!.id,
      projectId: dto.projectId ?? null,
      summary: `Új ajánlat: ${quotationNo} ${dto.title.trim()}`,
    });
    return this.load(await this.header(user, q!.id, 'quotations.read'));
  }

  /**
   * W2: a draft quotation from a finalized estimate revision. The caller (cost estimates)
   * has checked the estimate; this checks the parties and writes the quotation.
   */
  @Transactional()
  async createGenerated(user: AuthUser, g: GeneratedQuotation): Promise<Quotation> {
    if (!user.permissions['quotations.create']) throw forbidden();
    await this.assertCustomer(g.customerId);
    if (g.projectId) await this.assertProject(user, g.projectId, g.customerId);
    if (g.kind !== 'original' && !g.projectId) {
      throw new ValidationProblem([
        { field: 'projectId', code: 'required', message: 'A change order belongs to a project.' },
      ]);
    }
    const codes = [...new Set(g.lines.filter((l) => !l.unitId).map((l) => l.unitCode))];
    const byCode = new Map(
      (
        await this.query<{ id: string; code: string }[]>(
          `SELECT id, code FROM units WHERE code = ANY($1::text[]) AND is_active`,
          [codes],
        )
      ).map((u) => [u.code, u.id]),
    );
    const missing = codes.filter((c) => !byCode.has(c));
    if (missing.length > 0) {
      throw new BusinessRuleProblem(`Unknown unit: ${missing.join(', ')}.`, [
        { field: 'unitCode', code: 'notFound', message: 'Unknown unit.' },
      ]);
    }
    const resolved = await this.resolveItems(
      g.lines.map((l) => ({
        description: l.description,
        quantity: l.quantity,
        unitId: l.unitId ?? byCode.get(l.unitCode)!,
        unitPrice: l.unitPrice,
        vatRateId: g.vatRateId,
      })),
    );
    const items = resolved.map((item, i) => ({
      ...item,
      sourceCeSectionId: g.lines[i]!.sourceSectionId,
      sourceCeItemId: g.lines[i]!.sourceItemId,
    }));
    const [defaults] = await this.query<
      { today: string; validity: number; payment_terms: string | null; terms: string | null }[]
    >(
      `SELECT ${TODAY}::text AS today, quotation_validity_days AS validity,
              default_payment_terms AS payment_terms, default_quotation_terms AS terms
         FROM company_profile WHERE id = 1`,
    );
    const quotationNo = await this.numbering.next(QUOTATION_NUMBER);
    const [q] = await this.query<{ id: string }[]>(
      `INSERT INTO quotations (quotation_no, customer_id, project_id, kind, title, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
      [quotationNo, g.customerId, g.projectId, g.kind, g.title, this.userId],
    );
    const revisionId = await this.insertRevision(q!.id, 1, {
      title: g.title,
      description: null,
      notes: defaults!.terms,
      paymentTerms: defaults!.payment_terms,
      issueDate: defaults!.today,
      validUntil: addDays(defaults!.today, defaults!.validity),
      currency: g.currency,
      discountType: 'none',
      discountValue: '0',
    });
    await this.query(`UPDATE quotation_revisions SET source_ce_revision_id = $1 WHERE id = $2`, [
      g.sourceCeRevisionId,
      revisionId,
    ]);
    await this.writeItems(revisionId, items, 'none', '0');
    await this.query(`UPDATE quotations SET current_revision_id = $1 WHERE id = $2`, [
      revisionId,
      q!.id,
    ]);
    await this.activity.record({
      action: 'quotation.created',
      entityType: 'quotation',
      entityId: q!.id,
      projectId: g.projectId,
      summary: `Ajánlat költségvetésből: ${quotationNo} ${g.title}`,
    });
    return this.load(await this.header(user, q!.id, 'quotations.read'));
  }

  @Transactional()
  async updateDraft(user: AuthUser, id: string, dto: UpdateQuotationDraftDto): Promise<Quotation> {
    const h = await this.header(user, id, 'quotations.update', true);
    const rev = await this.lockedRevision(h.current_revision_id, dto.version);
    if (rev.status !== 'draft') throw notDraft();

    const issueDate = dto.issueDate ?? rev.issue_date;
    const validUntil = dto.validUntil ?? rev.valid_until;
    checkValidity(issueDate, validUntil);
    const discountType = dto.discountType ?? rev.discount_type;
    const discountValue = discountType === 'none' ? '0' : (dto.discountValue ?? rev.discount_value);
    if (discountType === 'percent' && dec(discountValue).greaterThan(100)) {
      throw new ValidationProblem([
        { field: 'discountValue', code: 'max', message: 'A percentage discount is at most 100.' },
      ]);
    }

    if (dto.projectId !== undefined && dto.projectId !== h.project_id) {
      if (rev.revision_no > 1) {
        throw new BusinessRuleProblem('The project of a sent quotation cannot change.', [
          { field: 'projectId', code: 'locked', message: 'Already sent with this project.' },
        ]);
      }
      if (dto.projectId) await this.assertProject(user, dto.projectId, h.customer_id);
      else if (h.kind !== 'original') {
        throw new ValidationProblem([
          { field: 'projectId', code: 'required', message: 'A change order belongs to a project.' },
        ]);
      }
      await this.query(`UPDATE quotations SET project_id = $1 WHERE id = $2`, [dto.projectId, id]);
    }

    const title = dto.title?.trim() ?? rev.title;
    await this.query(
      `UPDATE quotation_revisions
          SET title = $1, description = $2, notes = $3, payment_terms = $4, issue_date = $5, valid_until = $6,
              discount_type = $7, discount_value = $8, updated_by = $9, version = version + 1
        WHERE id = $10`,
      [
        title,
        dto.description !== undefined ? (clean(dto.description) ?? null) : rev.description,
        dto.notes !== undefined ? (clean(dto.notes) ?? null) : rev.notes,
        dto.paymentTerms !== undefined ? (clean(dto.paymentTerms) ?? null) : rev.payment_terms,
        issueDate,
        validUntil,
        discountType,
        discountValue,
        this.userId,
        rev.id,
      ],
    );
    if (dto.items) {
      await this.query(`DELETE FROM quotation_items WHERE revision_id = $1`, [rev.id]);
      await this.writeItems(
        rev.id,
        await this.resolveItems(dto.items),
        discountType,
        discountValue,
      );
    } else {
      await this.reprice(rev.id, discountType, discountValue);
    }
    await this.query(
      `UPDATE quotations SET title = $1, updated_by = $2, version = version + 1 WHERE id = $3`,
      [title, this.userId, id],
    );
    return this.load(await this.header(user, id, 'quotations.read'));
  }

  /** Locks the draft, stores snapshots and the PDF, and marks it sent. */
  @Transactional()
  async send(user: AuthUser, id: string, version: number): Promise<Quotation> {
    const h = await this.header(user, id, 'quotations.send', true);
    const rev = await this.lockedRevision(h.current_revision_id, version);
    if (rev.status !== 'draft') throw notDraft();
    const [count] = await this.query<{ n: number; invalid_vat: number }[]>(
      `SELECT count(*)::int AS n,
              count(*) FILTER (WHERE v.id IS NULL OR NOT v.is_active
                 OR (v.valid_from IS NOT NULL AND v.valid_from > $2)
                 OR (v.valid_to IS NOT NULL AND v.valid_to <= $2))::int AS invalid_vat
         FROM quotation_items i LEFT JOIN vat_rates v ON v.id = i.vat_rate_id
        WHERE i.revision_id = $1`,
      [rev.id, rev.issue_date],
    );
    if (!count || count.n === 0) {
      throw new BusinessRuleProblem('A quotation needs at least one line before sending.', [
        { field: 'items', code: 'noItems', message: 'Add at least one line.' },
      ]);
    }
    if (count.invalid_vat > 0) {
      throw new BusinessRuleProblem('A VAT rate is not valid on the issue date.', [
        {
          field: 'items',
          code: 'vatRateNotValid',
          message: 'A VAT rate is not valid on the issue date.',
        },
      ]);
    }
    // Reprice with the current engine so stored totals match what is printed.
    await this.reprice(rev.id, rev.discount_type, rev.discount_value);

    const customer = await this.customerSnapshot(h.customer_id);
    const company = await this.companySnapshot();
    const html = renderQuotationHtml(
      await this.pdfData(h, rev.id, { customer, company: company.snapshot }, false, company),
    );
    const pdf = await this.pdf.render(html, {
      footer: quotationFooter(h.quotation_no, rev.revision_no),
    });
    const file = await this.files.store(pdf, `${h.quotation_no}-v${rev.revision_no}.pdf`, {
      allowed: ['application/pdf'],
      maxBytes: PDF_MAX_BYTES,
    });

    await this.query(
      `UPDATE quotation_revisions
          SET status = 'sent', sent_at = now(), locked_at = now(), customer_snapshot = $1, company_snapshot = $2,
              pdf_file_id = $3, calc_engine_version = $4, updated_by = $5, version = version + 1
        WHERE id = $6`,
      [customer, company.snapshot, file.id, QUOTATION_CALC_ENGINE_VERSION, this.userId, rev.id],
    );
    await this.setStatus(id, 'sent');
    await this.activity.record({
      action: 'quotation.sent',
      entityType: 'quotation',
      entityId: id,
      projectId: h.project_id,
      summary: `Ajánlat kiküldve: ${h.quotation_no} (${rev.revision_no}. változat)`,
    });
    return this.load(await this.header(user, id, 'quotations.read'));
  }

  /** Starts revision n+1 as a draft copy of the current one (W3). */
  @Transactional()
  async revise(user: AuthUser, id: string, version: number): Promise<Quotation> {
    const h = await this.header(user, id, 'quotations.update', true);
    const rev = await this.lockedRevision(h.current_revision_id, version);
    if (rev.status === 'draft') {
      throw new BusinessRuleProblem('The current revision is still a draft; edit it instead.', [
        { field: 'status', code: 'isDraft', message: 'Still a draft.' },
      ]);
    }
    if (rev.status === 'accepted') {
      throw new BusinessRuleProblem('Accepted terms never change: record a change order instead.', [
        { field: 'status', code: 'accepted', message: 'Already accepted.' },
      ]);
    }
    const newId = await this.copyRevision(rev, id, rev.revision_no + 1);
    if (rev.status === 'sent' || rev.status === 'viewed') {
      await this.query(
        `UPDATE quotation_revisions SET status = 'superseded', updated_by = $1, version = version + 1 WHERE id = $2`,
        [this.userId, rev.id],
      );
    }
    await this.query(`UPDATE quotations SET current_revision_id = $1 WHERE id = $2`, [newId, id]);
    await this.setStatus(id, 'draft');
    await this.activity.record({
      action: 'quotation.revised',
      entityType: 'quotation',
      entityId: id,
      projectId: h.project_id,
      summary: `Új változat: ${h.quotation_no} (${rev.revision_no + 1}. változat)`,
    });
    return this.load(await this.header(user, id, 'quotations.read'));
  }

  /** Records the customer's answer to the sent revision; acceptance runs project setup (W4). */
  @Transactional()
  async decide(user: AuthUser, id: string, dto: QuotationDecisionDto): Promise<Quotation> {
    const h = await this.header(user, id, 'quotations.approve', true);
    const rev = await this.lockedRevision(h.current_revision_id, dto.version);
    if (rev.status !== 'sent' && rev.status !== 'viewed') {
      throw new BusinessRuleProblem('Only a sent quotation can be accepted or rejected.', [
        { field: 'status', code: 'notSent', message: 'Not sent.' },
      ]);
    }
    await this.query(
      `UPDATE quotation_revisions
          SET status = $1, decided_at = now(), decided_by = $2, decision_note = $3, updated_by = $2,
              version = version + 1
        WHERE id = $4`,
      [dto.decision, this.userId, clean(dto.note) ?? null, rev.id],
    );
    if (dto.decision === 'accepted') {
      await this.query(`UPDATE quotations SET accepted_revision_id = $1 WHERE id = $2`, [
        rev.id,
        id,
      ]);
    }
    await this.setStatus(id, dto.decision);
    // W4/W8: project, status, budget and material requirements, in this transaction.
    if (dto.decision === 'accepted') await this.projectSetup.quotationAccepted(id);
    await this.activity.record({
      action: `quotation.${dto.decision}`,
      entityType: 'quotation',
      entityId: id,
      projectId: (await this.header(user, id, 'quotations.read')).project_id,
      summary:
        dto.decision === 'accepted'
          ? `Ajánlat elfogadva: ${h.quotation_no}`
          : `Ajánlat elutasítva: ${h.quotation_no}`,
    });
    const after = await this.header(user, id, 'quotations.read');
    // Whoever prepared the quotation hears the customer's answer.
    await this.notifications.toUsers([h.created_by], {
      type: 'quotation.decided',
      title:
        dto.decision === 'accepted'
          ? `Elfogadták: ${h.quotation_no}`
          : `Elutasították: ${h.quotation_no}`,
      body: `${h.customer_name} · ${h.title}`,
      entityType: 'quotation',
      entityId: id,
      projectId: after.project_id,
    });
    return this.load(after);
  }

  /** Cancels the current draft. A never-sent quotation is better deleted. */
  @Transactional()
  async cancel(user: AuthUser, id: string, version: number): Promise<Quotation> {
    const h = await this.header(user, id, 'quotations.update', true);
    const rev = await this.lockedRevision(h.current_revision_id, version);
    if (rev.status !== 'draft') throw notDraft();
    await this.query(
      `UPDATE quotation_revisions SET status = 'cancelled', updated_by = $1, version = version + 1 WHERE id = $2`,
      [this.userId, rev.id],
    );
    await this.setStatus(id, 'cancelled');
    await this.activity.record({
      action: 'quotation.cancelled',
      entityType: 'quotation',
      entityId: id,
      projectId: h.project_id,
      summary: `Ajánlat visszavonva: ${h.quotation_no}`,
    });
    return this.load(await this.header(user, id, 'quotations.read'));
  }

  /** A new quotation (new number, revision 1 draft) with the content of the shown revision. */
  @Transactional()
  async duplicate(user: AuthUser, id: string, revisionId?: string): Promise<Quotation> {
    if (!user.permissions['quotations.create']) throw forbidden();
    const h = await this.header(user, id, 'quotations.read');
    const sourceId = revisionId ?? h.current_revision_id;
    const [rev] = await this.query<RevisionRow[]>(
      `SELECT * FROM quotation_revisions WHERE id = $1 AND quotation_id = $2`,
      [sourceId, id],
    );
    if (!rev) throw new NotFoundException('Revision not found.');
    const [today] = await this.query<{ today: string; validity: number }[]>(
      `SELECT ${TODAY}::text AS today, quotation_validity_days AS validity FROM company_profile WHERE id = 1`,
    );
    const quotationNo = await this.numbering.next(QUOTATION_NUMBER);
    const [q] = await this.query<{ id: string }[]>(
      `INSERT INTO quotations (quotation_no, customer_id, project_id, kind, title, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
      [quotationNo, h.customer_id, h.project_id, h.kind, rev.title, this.userId],
    );
    const newRev = await this.copyRevision(
      { ...rev, issue_date: today!.today, valid_until: addDays(today!.today, today!.validity) },
      q!.id,
      1,
    );
    await this.query(`UPDATE quotations SET current_revision_id = $1 WHERE id = $2`, [
      newRev,
      q!.id,
    ]);
    await this.activity.record({
      action: 'quotation.created',
      entityType: 'quotation',
      entityId: q!.id,
      projectId: h.project_id,
      summary: `Ajánlat másolva: ${h.quotation_no} → ${quotationNo}`,
    });
    return this.load(await this.header(user, q!.id, 'quotations.read'));
  }

  /** Soft-deletes a quotation that was never sent. */
  @Transactional()
  async remove(user: AuthUser, id: string): Promise<void> {
    const h = await this.header(user, id, 'quotations.delete', true);
    const [sent] = await this.query<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM quotation_revisions WHERE quotation_id = $1 AND sent_at IS NOT NULL`,
      [id],
    );
    if ((sent?.n ?? 0) > 0) {
      throw new BusinessRuleProblem(
        'A sent quotation is kept as evidence; cancel or revise it instead.',
        [{ field: 'status', code: 'wasSent', message: 'Already sent.' }],
      );
    }
    await this.query(`UPDATE quotations SET deleted_at = now(), updated_by = $1 WHERE id = $2`, [
      this.userId,
      id,
    ]);
    await this.activity.record({
      action: 'quotation.deleted',
      entityType: 'quotation',
      entityId: id,
      projectId: h.project_id,
      summary: `Ajánlat törölve: ${h.quotation_no}`,
    });
  }

  /**
   * The PDF of a revision: the archived file for sent revisions, or a fresh preview with a
   * "draft" watermark for drafts.
   */
  async pdfFile(
    user: AuthUser,
    id: string,
    revisionId?: string,
  ): Promise<{ name: string; buffer?: Buffer; fileId?: string }> {
    const h = await this.header(user, id, 'quotations.read');
    const revId = revisionId ?? h.current_revision_id;
    const [rev] = await this.query<
      { revision_no: number; pdf_file_id: string | null; locked_at: Date | null }[]
    >(
      `SELECT revision_no, pdf_file_id, locked_at FROM quotation_revisions WHERE id = $1 AND quotation_id = $2`,
      [revId, id],
    );
    if (!rev) throw new NotFoundException('Revision not found.');
    const name = `${h.quotation_no}-v${rev.revision_no}.pdf`;
    if (rev.pdf_file_id) return { name, fileId: rev.pdf_file_id };
    const company = await this.companySnapshot();
    const html = renderQuotationHtml(
      await this.pdfData(
        h,
        revId,
        { customer: await this.customerSnapshot(h.customer_id), company: company.snapshot },
        true,
        company,
      ),
    );
    return {
      name,
      buffer: await this.pdf.render(html, {
        footer: quotationFooter(h.quotation_no, rev.revision_no),
      }),
    };
  }

  openFile(fileId: string) {
    return this.files.open(fileId);
  }

  // ------------------------------------------------------------------ helpers

  private async lockedRevision(id: string, version: number): Promise<RevisionRow> {
    const [rev] = await this.query<RevisionRow[]>(
      `SELECT r.*, NULL AS decided_by_name FROM quotation_revisions r WHERE r.id = $1 FOR UPDATE`,
      [id],
    );
    if (!rev) throw new NotFoundException('Revision not found.');
    if (rev.version !== version) throw new StaleVersionProblem();
    return rev;
  }

  private async setStatus(id: string, status: QuotationStatus): Promise<void> {
    await this.query(
      `UPDATE quotations SET status = $1, updated_by = $2, version = version + 1 WHERE id = $3`,
      [status, this.userId, id],
    );
  }

  private async insertRevision(
    quotationId: string,
    revisionNo: number,
    v: {
      title: string;
      description: string | null;
      notes: string | null;
      paymentTerms: string | null;
      issueDate: string;
      validUntil: string;
      currency: string;
      discountType: DiscountType;
      discountValue: string;
    },
  ): Promise<string> {
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO quotation_revisions (quotation_id, revision_no, title, description, notes, payment_terms,
                                        issue_date, valid_until, currency, discount_type, discount_value,
                                        calc_engine_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13) RETURNING id`,
      [
        quotationId,
        revisionNo,
        v.title,
        v.description,
        v.notes,
        v.paymentTerms,
        v.issueDate,
        v.validUntil,
        v.currency,
        v.discountType,
        v.discountValue,
        QUOTATION_CALC_ENGINE_VERSION,
        this.userId,
      ],
    );
    return row!.id;
  }

  /** Copies a revision's content and items into a new draft revision. */
  private async copyRevision(
    rev: RevisionRow,
    quotationId: string,
    revisionNo: number,
  ): Promise<string> {
    const newId = await this.insertRevision(quotationId, revisionNo, {
      title: rev.title,
      description: rev.description,
      notes: rev.notes,
      paymentTerms: rev.payment_terms,
      issueDate: rev.issue_date,
      validUntil: rev.valid_until < rev.issue_date ? rev.issue_date : rev.valid_until,
      currency: rev.currency,
      discountType: rev.discount_type,
      discountValue: rev.discount_value,
    });
    if (rev.source_ce_revision_id) {
      await this.query(`UPDATE quotation_revisions SET source_ce_revision_id = $1 WHERE id = $2`, [
        rev.source_ce_revision_id,
        newId,
      ]);
    }
    await this.query(
      `INSERT INTO quotation_items (revision_id, sort_order, category, description, quantity, unit_id, unit_code,
                                    unit_price, discount_percent, vat_rate_id, vat_rate_code, vat_rate_percent,
                                    net_amount, document_discount_amount, vat_amount, gross_amount,
                                    source_ce_section_id, source_ce_item_id)
       SELECT $1, sort_order, category, description, quantity, unit_id, unit_code, unit_price, discount_percent,
              vat_rate_id, vat_rate_code, vat_rate_percent, net_amount, document_discount_amount, vat_amount,
              gross_amount, source_ce_section_id, source_ce_item_id
         FROM quotation_items WHERE revision_id = $2`,
      [newId, rev.id],
    );
    await this.reprice(newId, rev.discount_type, rev.discount_value);
    return newId;
  }

  /** Looks up units and VAT rates and snapshots their codes and percentages. */
  private async resolveItems(items: QuotationItemDto[]): Promise<PricedItem[]> {
    if (items.length === 0) return [];
    const unitIds = [...new Set(items.map((i) => i.unitId))];
    const vatIds = [...new Set(items.map((i) => i.vatRateId))];
    const units = new Map(
      (
        await this.query<{ id: string; code: string; allows_decimal: boolean }[]>(
          `SELECT id, code, allows_decimal FROM units WHERE id = ANY($1::uuid[]) AND is_active`,
          [unitIds],
        )
      ).map((u) => [u.id, u]),
    );
    const vats = new Map(
      (
        await this.query<{ id: string; code: string; rate_percent: string }[]>(
          `SELECT id, code, rate_percent FROM vat_rates WHERE id = ANY($1::uuid[]) AND is_active`,
          [vatIds],
        )
      ).map((v) => [v.id, v]),
    );
    const errors = items.flatMap((item, i) => [
      ...(units.has(item.unitId)
        ? []
        : [{ field: `items.${i}.unitId`, code: 'notFound', message: 'Unknown or inactive unit.' }]),
      ...(units.get(item.unitId)?.allows_decimal === false && !dec(item.quantity).isInteger()
        ? [
            {
              field: `items.${i}.quantity`,
              code: 'wholeNumber',
              message: 'This unit needs a whole number.',
            },
          ]
        : []),
      ...(vats.has(item.vatRateId)
        ? []
        : [
            {
              field: `items.${i}.vatRateId`,
              code: 'notFound',
              message: 'Unknown or inactive VAT rate.',
            },
          ]),
    ]);
    if (errors.length > 0) throw new ValidationProblem(errors);
    return items.map((item) => {
      const vat = vats.get(item.vatRateId)!;
      return {
        category: item.category ?? null,
        description: item.description.trim(),
        quantity: item.quantity,
        unitId: item.unitId,
        unitCode: units.get(item.unitId)!.code,
        unitPrice: item.unitPrice,
        discountPercent: item.discountPercent ?? '0',
        vatRateId: item.vatRateId,
        vatRateCode: vat.code,
        vatRatePercent: vat.rate_percent,
      };
    });
  }

  private async writeItems(
    revisionId: string,
    items: PricedItem[],
    discountType: EngineDiscountType,
    discountValue: string,
  ): Promise<void> {
    const zero = items.flatMap((item, i) =>
      dec(item.quantity).isZero()
        ? [{ field: `items.${i}.quantity`, code: 'min', message: 'Must be more than 0.' }]
        : [],
    );
    if (zero.length > 0) throw new ValidationProblem(zero);
    const priced = priceQuotation(items, discountType, discountValue);
    for (const [i, item] of items.entries()) {
      const p = priced.lines[i]!;
      await this.query(
        `INSERT INTO quotation_items (revision_id, sort_order, category, description, quantity, unit_id, unit_code,
                                      unit_price, discount_percent, vat_rate_id, vat_rate_code, vat_rate_percent,
                                      net_amount, document_discount_amount, vat_amount, gross_amount,
                                      source_ce_section_id, source_ce_item_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
        [
          revisionId,
          i + 1,
          item.category,
          item.description,
          item.quantity,
          item.unitId,
          item.unitCode,
          item.unitPrice,
          item.discountPercent,
          item.vatRateId,
          item.vatRateCode,
          item.vatRatePercent,
          toFixedString(p.netAmount),
          toFixedString(p.documentDiscountAmount),
          toFixedString(p.vatAmount),
          toFixedString(p.grossAmount),
          item.sourceCeSectionId ?? null,
          item.sourceCeItemId ?? null,
        ],
      );
    }
    await this.storeTotals(revisionId, priced);
  }

  /** Recalculates stored line and document amounts of a draft revision from its items. */
  private async reprice(
    revisionId: string,
    discountType: EngineDiscountType,
    discountValue: string,
  ): Promise<void> {
    const rows = await this.query<ItemRow[]>(
      `SELECT * FROM quotation_items WHERE revision_id = $1 ORDER BY sort_order, id`,
      [revisionId],
    );
    const priced = priceQuotation(
      rows.map((r) => ({
        quantity: r.quantity,
        unitPrice: r.unit_price,
        discountPercent: r.discount_percent,
        vatRatePercent: r.vat_rate_percent,
        vatRateCode: r.vat_rate_code,
      })),
      discountType,
      discountValue,
    );
    for (const [i, r] of rows.entries()) {
      const p = priced.lines[i]!;
      await this.query(
        `UPDATE quotation_items SET net_amount = $1, document_discount_amount = $2, vat_amount = $3, gross_amount = $4
          WHERE id = $5`,
        [
          toFixedString(p.netAmount),
          toFixedString(p.documentDiscountAmount),
          toFixedString(p.vatAmount),
          toFixedString(p.grossAmount),
          r.id,
        ],
      );
    }
    await this.storeTotals(revisionId, priced);
  }

  private async storeTotals(
    revisionId: string,
    priced: ReturnType<typeof priceQuotation>,
  ): Promise<void> {
    await this.query(
      `UPDATE quotation_revisions SET net_total = $1, discount_total = $2, vat_total = $3, gross_total = $4,
              calc_engine_version = $5
        WHERE id = $6`,
      [
        toFixedString(priced.netTotal),
        toFixedString(priced.discountTotal),
        toFixedString(priced.vatTotal),
        toFixedString(priced.grossTotal),
        QUOTATION_CALC_ENGINE_VERSION,
        revisionId,
      ],
    );
  }

  private async assertCustomer(customerId: string): Promise<void> {
    const [row] = await this.query<{ is_active: boolean }[]>(
      `SELECT is_active FROM customers WHERE id = $1 AND deleted_at IS NULL`,
      [customerId],
    );
    if (!row) {
      throw new ValidationProblem([
        { field: 'customerId', code: 'notFound', message: 'Customer not found.' },
      ]);
    }
  }

  private async assertProject(
    user: AuthUser,
    projectId: string,
    customerId: string,
  ): Promise<void> {
    if (!(await this.access.can(user, projectId, 'projects.read'))) {
      throw new ValidationProblem([
        { field: 'projectId', code: 'notFound', message: 'Project not found.' },
      ]);
    }
    const [row] = await this.query<{ customer_id: string }[]>(
      `SELECT customer_id FROM projects WHERE id = $1`,
      [projectId],
    );
    if (row?.customer_id !== customerId) {
      throw new ValidationProblem([
        {
          field: 'projectId',
          code: 'customerMismatch',
          message: 'The project belongs to another customer.',
        },
      ]);
    }
  }

  private async customerSnapshot(customerId: string): Promise<QuotationPartySnapshot> {
    const [c] = await this.query<
      {
        name: string;
        tax_number: string | null;
        eu_vat_number: string | null;
        registration_number: string | null;
        billing_postal_code: string | null;
        billing_city: string | null;
        billing_street: string | null;
        billing_country: string;
        phone: string | null;
        email: string | null;
        contact_name: string | null;
      }[]
    >(
      `SELECT c.name, c.tax_number, c.eu_vat_number, c.registration_number, c.billing_postal_code, c.billing_city,
              c.billing_street, c.billing_country, c.phone, c.email,
              (SELECT name FROM customer_contacts WHERE customer_id = c.id AND is_primary LIMIT 1) AS contact_name
         FROM customers c WHERE c.id = $1`,
      [customerId],
    );
    if (!c) throw new NotFoundException('Customer not found.');
    return {
      name: c.name,
      taxNumber: c.tax_number,
      euVatNumber: c.eu_vat_number,
      registrationNumber: c.registration_number,
      address: {
        postalCode: c.billing_postal_code,
        city: c.billing_city,
        street: c.billing_street,
        country: c.billing_country,
      },
      phone: c.phone,
      email: c.email,
      contactName: c.contact_name,
    };
  }

  private async companySnapshot(): Promise<{
    snapshot: QuotationPartySnapshot;
    logoFileId: string | null;
    primaryColor: string;
  }> {
    const [c] = await this.query<
      {
        legal_name: string;
        tax_number: string | null;
        eu_vat_number: string | null;
        registration_number: string | null;
        address_postal_code: string | null;
        address_city: string | null;
        address_street: string | null;
        address_country: string;
        phone: string | null;
        email: string | null;
        website: string | null;
        bank_account: string | null;
        logo_file_id: string | null;
        primary_color: string;
      }[]
    >(`SELECT * FROM company_profile WHERE id = 1`);
    if (!c) throw new NotFoundException('Company profile missing.');
    return {
      snapshot: {
        name: c.legal_name,
        taxNumber: c.tax_number,
        euVatNumber: c.eu_vat_number,
        registrationNumber: c.registration_number,
        address: {
          postalCode: c.address_postal_code,
          city: c.address_city,
          street: c.address_street,
          country: c.address_country,
        },
        phone: c.phone,
        email: c.email,
        website: c.website,
        bankAccount: c.bank_account,
      },
      logoFileId: c.logo_file_id,
      primaryColor: c.primary_color,
    };
  }

  private async pdfData(
    h: HeaderRow,
    revisionId: string,
    parties: { customer: QuotationPartySnapshot; company: QuotationPartySnapshot },
    draft: boolean,
    company: { logoFileId: string | null; primaryColor: string },
  ): Promise<QuotationPdfData> {
    const rev = await this.revision(revisionId);
    const [rc] = await this.query<{ any: boolean }[]>(
      `SELECT EXISTS (SELECT 1 FROM quotation_items i JOIN vat_rates v ON v.id = i.vat_rate_id
                       WHERE i.revision_id = $1 AND v.kind = 'reverse_charge') AS any`,
      [revisionId],
    );
    let logoDataUri: string | null = null;
    if (company.logoFileId) {
      const file = await this.files.open(company.logoFileId).catch(() => null);
      if (file)
        logoDataUri = `data:${file.mimeType};base64,${(await readAll(file.stream)).toString('base64')}`;
    }
    return {
      quotationNo: h.quotation_no,
      revisionNo: rev.revisionNo,
      kind: h.kind,
      title: rev.title,
      description: rev.description,
      notes: rev.notes,
      paymentTerms: rev.paymentTerms,
      issueDate: rev.issueDate,
      validUntil: rev.validUntil,
      currency: rev.currency,
      company: parties.company,
      customer: parties.customer,
      projectLabel: h.project_id ? `${h.project_no} ${h.project_name}` : null,
      logoDataUri,
      primaryColor: company.primaryColor,
      items: rev.items,
      subtotal: rev.subtotal,
      discountTotal: rev.discountTotal,
      netTotal: rev.netTotal,
      vatTotal: rev.vatTotal,
      grossTotal: rev.grossTotal,
      vatBreakdown: rev.vatBreakdown,
      reverseCharge: rc?.any ?? false,
      draft,
    };
  }
}

/** 403 for a visible quotation the user may not change. */
function forbidden(): ForbiddenException {
  return new ForbiddenException('You may not change this quotation.');
}

function notDraft(): BusinessRuleProblem {
  return new BusinessRuleProblem('Only a draft can be changed; start a new revision instead.', [
    { field: 'status', code: 'notDraft', message: 'Not a draft.' },
  ]);
}

function checkValidity(issueDate: string, validUntil: string): void {
  if (validUntil < issueDate) {
    throw new ValidationProblem([
      { field: 'validUntil', code: 'beforeStart', message: 'Must not be before the issue date.' },
    ]);
  }
}

/** Adds days to a YYYY-MM-DD date (calendar arithmetic in UTC, no time zone shifts). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
