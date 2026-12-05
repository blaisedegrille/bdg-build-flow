import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  ADDITION_COST_CLASS,
  type AdditionBase,
  type AdditionKind,
  type AdditionMethod,
  type CostAddition,
  type CostClass,
  type CostEstimate,
  type CostEstimateSummary,
  type EstimateEquipmentLine,
  type EstimateItem,
  type EstimateLaborLine,
  type EstimateMaterialLine,
  type EstimatePriceSource,
  type EstimateRevision,
  type EstimateSection,
  type EstimateStatus,
  type ListResponse,
  type PermissionKey,
  type PricingMode,
  type RateBasis,
  type UsageMode,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams, clean, searchCondition } from '../../common/database/sql.js';
import { dec, round, toFixedString } from '../../common/decimal/decimal.js';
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
import { NumberingService } from '../numbering/numbering.service.js';
import {
  ESTIMATE_CALC_ENGINE_VERSION,
  type ItemInput,
  allocateToLast,
  calculateEstimate,
} from '../pricing-engine/estimate-pricing.js';
import type {
  CostEstimateQueryDto,
  CreateCostEstimateDto,
  EstimateEquipmentDto,
  EstimateLaborDto,
  EstimateMaterialDto,
  MoveDto,
  RefreshPricesDto,
  SaveAdditionsDto,
  SaveItemDto,
  SaveSectionDto,
  UpdateCostEstimateDto,
} from './cost-estimates.dto.js';

export const ESTIMATE_NUMBER = { key: 'cost_estimate', prefix: 'KV' } as const;
const TODAY = `(now() AT TIME ZONE 'Europe/Budapest')::date`;
const MAX_ITEMS = 2000;

/** Default labels for additions, stored with the line (they are data, not UI text). */
export const ADDITION_LABELS: Record<AdditionKind, string> = {
  indirect: 'Közvetett költség',
  overhead: 'Rezsi',
  transport: 'Szállítás',
  waste_management: 'Hulladékkezelés',
  logistics: 'Logisztika',
  administrative: 'Adminisztráció',
  risk: 'Kockázat',
  profit: 'Nyereség',
};

interface HeaderRow {
  id: string;
  estimate_no: string;
  name: string;
  status: EstimateStatus;
  customer_id: string | null;
  customer_name: string | null;
  project_id: string | null;
  project_no: string | null;
  project_name: string | null;
  current_revision_id: string;
  created_at: Date;
  updated_at: Date;
  allowed: boolean;
}

interface RevisionRow {
  id: string;
  revision_no: number;
  status: EstimateStatus;
  currency: string;
  vat_rate_id: string | null;
  vat_rate_percent: string;
  notes: string | null;
  material_cost: string;
  labor_cost: string;
  equipment_cost: string;
  other_direct_cost: string;
  direct_cost: string;
  indirect_cost: string;
  overhead_cost: string;
  total_cost: string;
  profit: string;
  net_price: string;
  vat_amount: string;
  gross_price: string;
  total_labor_hours: string;
  calc_engine_version: string;
  calculated_at: Date;
  finalized_at: Date | null;
  finalized_by: string | null;
  finalized_by_name: string | null;
  version: number;
}

interface SectionRow {
  id: string;
  code: string | null;
  name: string;
  work_category_id: string | null;
  sort_order: number;
  subtotal: string;
}

interface ItemRow {
  id: string;
  section_id: string;
  code: string | null;
  name: string;
  description: string | null;
  unit_id: string | null;
  unit_code: string;
  quantity: string;
  pricing_mode: PricingMode;
  unit_labor_cost: string;
  unit_material_cost: string;
  unit_machine_cost: string;
  unit_additional_cost: string;
  total_labor_cost: string;
  total_material_cost: string;
  total_machine_cost: string;
  total_additional_cost: string;
  total_cost: string;
  labor_hours: string;
  template_id: string | null;
  notes: string | null;
  sort_order: number;
}

interface MaterialRow {
  id: string;
  item_id: string;
  material_id: string | null;
  sku: string | null;
  name: string;
  unit_code: string;
  norm_qty: string;
  waste_pct: string;
  required_qty: string;
  unit_price: string;
  price_source: EstimatePriceSource;
  supplier_id: string | null;
  supplier_name: string | null;
  price_captured_at: Date;
  total_cost: string;
}

interface LaborRow {
  id: string;
  item_id: string;
  labor_category_id: string | null;
  name: string;
  norm_hours: string;
  hourly_rate: string;
  total_hours: string;
  total_cost: string;
}

interface EquipmentRow {
  id: string;
  item_id: string;
  rate_card_id: string | null;
  name: string;
  rate_basis: RateBasis;
  usage_mode: UsageMode;
  usage_qty: string;
  usage_total: string;
  rate: string;
  total_cost: string;
}

interface AdditionRow {
  id: string;
  kind: AdditionKind;
  cost_class: CostClass;
  label: string;
  method: AdditionMethod;
  base: AdditionBase;
  percent: string | null;
  fixed_amount: string | null;
  calculated_amount: string;
}

/** A material, labor or equipment line before it is written: catalogue figures copied in. */
interface MaterialLine {
  material_id: string | null;
  sku: string | null;
  name: string;
  unit_code: string;
  norm_qty: string;
  waste_pct: string;
  unit_price: string;
  price_source: EstimatePriceSource;
  supplier_id: string | null;
  price_captured_at: Date | null;
}
interface LaborLine {
  labor_category_id: string | null;
  name: string;
  norm_hours: string;
  hourly_rate: string;
}
interface EquipmentLine {
  rate_card_id: string | null;
  name: string;
  rate_basis: RateBasis;
  usage_mode: UsageMode;
  usage_qty: string;
  rate: string;
}

const fieldError = (field: string, code: string, message: string) =>
  new ValidationProblem([{ field, code, message }]);

const notDraft = () =>
  new BusinessRuleProblem('Only a draft revision can be changed; start a new revision instead.', [
    { field: 'status', code: 'notDraft', message: 'Not a draft.' },
  ]);

@Injectable()
export class CostEstimatesService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly access: ProjectAccessPolicy,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
    private readonly numbering: NumberingService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  private get userId(): string | null {
    return this.context.userId;
  }

  static internal(user: AuthUser): boolean {
    return Boolean(user.permissions['cost-estimation.view-internal']);
  }

  /**
   * Estimates the user may see with `permission`: scope `all` sees every one; narrower
   * scopes see estimates of projects they can access, plus the ones they created.
   */
  private visibility(user: AuthUser, permission: PermissionKey, params: SqlParams): string {
    const scope = user.permissions[permission];
    if (!scope) return 'FALSE';
    if (scope === 'all') return 'TRUE';
    const project = this.access.condition(user, 'projects.read', 'p', params);
    return `((e.project_id IS NOT NULL AND ${project}) OR e.created_by = ${params.add(user.id)})`;
  }

  // ------------------------------------------------------------------ reading

  async list(user: AuthUser, q: CostEstimateQueryDto): Promise<ListResponse<CostEstimateSummary>> {
    const internal = CostEstimatesService.internal(user);
    const params = new SqlParams();
    const where = ['e.deleted_at IS NULL', this.visibility(user, 'cost-estimation.read', params)];
    if (q.status) where.push(`e.status = ${params.add(q.status)}`);
    if (q.customerId) where.push(`e.customer_id = ${params.add(q.customerId)}`);
    if (q.projectId) where.push(`e.project_id = ${params.add(q.projectId)}`);
    if (q.search?.trim()) {
      const term = q.search.trim();
      where.push(`(${searchCondition('e.name', term, params)}
        OR ${searchCondition('e.estimate_no', term, params)}
        OR ${searchCondition("coalesce(c.name, '')", term, params)})`);
    }
    const order = parseSort(
      q.sort,
      {
        estimateNo: 'e.estimate_no',
        name: 'e.name',
        netPrice: 'r.net_price',
        updatedAt: 'e.updated_at',
      },
      [{ column: 'e.updated_at', direction: 'DESC' }],
    )
      .map((t) => `${t.column} ${t.direction} NULLS LAST`)
      .join(', ');
    const from = `FROM cost_estimates e
      JOIN cost_estimate_revisions r ON r.id = e.current_revision_id
      LEFT JOIN customers c ON c.id = e.customer_id
      LEFT JOIN projects p ON p.id = e.project_id
     WHERE ${where.join(' AND ')}`;
    const countValues = [...params.values];
    const rows = await this.query<
      {
        id: string;
        estimate_no: string;
        name: string;
        status: EstimateStatus;
        customer_id: string | null;
        customer_name: string | null;
        project_id: string | null;
        project_no: string | null;
        project_name: string | null;
        revision_no: number;
        currency: string;
        net_price: string;
        gross_price: string;
        total_cost: string;
        updated_at: Date;
      }[]
    >(
      `SELECT e.id, e.estimate_no, e.name, e.status, e.customer_id, c.name AS customer_name,
              e.project_id, p.project_no, p.name AS project_name, r.revision_no, r.currency,
              r.net_price::text, r.gross_price::text, r.total_cost::text, e.updated_at
         ${from}
        ORDER BY ${order}, e.id
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    const [count] = await this.query<{ count: string }[]>(`SELECT count(*) ${from}`, countValues);
    return toListResponse(
      rows.map((r) => ({
        id: r.id,
        estimateNo: r.estimate_no,
        name: r.name,
        status: r.status,
        customer: r.customer_id ? { id: r.customer_id, name: r.customer_name ?? '' } : null,
        project: r.project_id
          ? { id: r.project_id, projectNo: r.project_no ?? '', name: r.project_name ?? '' }
          : null,
        revisionNo: r.revision_no,
        currency: r.currency,
        netPrice: r.net_price,
        grossPrice: r.gross_price,
        totalCost: internal ? r.total_cost : null,
        updatedAt: r.updated_at.toISOString(),
      })),
      Number(count?.count ?? 0),
      q,
    );
  }

  async get(user: AuthUser, id: string, revisionId?: string): Promise<CostEstimate> {
    const h = await this.header(user, id, 'cost-estimation.read');
    return this.load(h, CostEstimatesService.internal(user), revisionId);
  }

  /** The estimate if visible with `permission`: 404 when not visible at all, 403 when read-only. */
  private async header(
    user: AuthUser,
    id: string,
    permission: PermissionKey,
    lock = false,
  ): Promise<HeaderRow> {
    const params = new SqlParams();
    const idParam = params.add(id);
    const allowed = this.visibility(user, permission, params);
    const readable =
      permission === 'cost-estimation.read'
        ? allowed
        : this.visibility(user, 'cost-estimation.read', params);
    const [row] = await this.query<HeaderRow[]>(
      `SELECT e.id, e.estimate_no, e.name, e.status, e.customer_id, c.name AS customer_name,
              e.project_id, p.project_no, p.name AS project_name, e.current_revision_id,
              e.created_at, e.updated_at, (${allowed}) AS allowed
         FROM cost_estimates e
         LEFT JOIN customers c ON c.id = e.customer_id
         LEFT JOIN projects p ON p.id = e.project_id
        WHERE e.id = ${idParam} AND e.deleted_at IS NULL AND (${readable})
        ${lock ? 'FOR UPDATE OF e' : ''}`,
      params.values,
    );
    if (!row) throw new NotFoundException('Cost estimate not found.');
    if (!row.allowed) throw new ForbiddenException('You may not change this cost estimate.');
    return row;
  }

  private async load(h: HeaderRow, internal: boolean, revisionId?: string): Promise<CostEstimate> {
    const revId = revisionId ?? h.current_revision_id;
    const [rev] = await this.query<RevisionRow[]>(
      `SELECT r.*, r.vat_rate_percent::text, r.material_cost::text, r.labor_cost::text,
              r.equipment_cost::text, r.other_direct_cost::text, r.direct_cost::text,
              r.indirect_cost::text, r.overhead_cost::text, r.total_cost::text, r.profit::text,
              r.net_price::text, r.vat_amount::text, r.gross_price::text, r.total_labor_hours::text,
              u.full_name AS finalized_by_name
         FROM cost_estimate_revisions r
         LEFT JOIN users u ON u.id = r.finalized_by
        WHERE r.id = $1 AND r.cost_estimate_id = $2`,
      [revId, h.id],
    );
    if (!rev) throw new NotFoundException('Revision not found.');
    const revisions = await this.query<
      {
        id: string;
        revision_no: number;
        status: EstimateStatus;
        net_price: string;
        finalized_at: Date | null;
      }[]
    >(
      `SELECT id, revision_no, status, net_price::text, finalized_at
         FROM cost_estimate_revisions WHERE cost_estimate_id = $1 ORDER BY revision_no DESC`,
      [h.id],
    );
    return {
      id: h.id,
      estimateNo: h.estimate_no,
      name: h.name,
      status: h.status,
      customer: h.customer_id ? { id: h.customer_id, name: h.customer_name ?? '' } : null,
      project: h.project_id
        ? { id: h.project_id, projectNo: h.project_no ?? '', name: h.project_name ?? '' }
        : null,
      currentRevisionId: h.current_revision_id,
      revisions: revisions.map((r) => ({
        id: r.id,
        revisionNo: r.revision_no,
        status: r.status,
        netPrice: r.net_price,
        finalizedAt: r.finalized_at?.toISOString() ?? null,
      })),
      revision: await this.revisionContent(rev, internal),
      internal,
      createdAt: h.created_at.toISOString(),
      updatedAt: h.updated_at.toISOString(),
    };
  }

  private async revisionContent(rev: RevisionRow, internal: boolean): Promise<EstimateRevision> {
    const sections = await this.query<SectionRow[]>(
      `SELECT id, code, name, work_category_id, sort_order, subtotal::text
         FROM ce_sections WHERE revision_id = $1 ORDER BY sort_order, id`,
      [rev.id],
    );
    const items = await this.itemRows(rev.id);
    const materials = await this.query<MaterialRow[]>(
      `SELECT m.id, m.item_id, m.material_id, m.sku, m.name, m.unit_code, m.norm_qty::text,
              m.waste_pct::text, m.required_qty::text, m.unit_price::text, m.price_source,
              m.supplier_id, s.name AS supplier_name, m.price_captured_at, m.total_cost::text
         FROM ce_item_materials m
         JOIN ce_items i ON i.id = m.item_id
         LEFT JOIN suppliers s ON s.id = m.supplier_id
        WHERE i.revision_id = $1 ORDER BY m.sort_order, m.id`,
      [rev.id],
    );
    const labor = await this.query<LaborRow[]>(
      `SELECT l.id, l.item_id, l.labor_category_id, l.name, l.norm_hours::text, l.hourly_rate::text,
              l.total_hours::text, l.total_cost::text
         FROM ce_item_labor l JOIN ce_items i ON i.id = l.item_id
        WHERE i.revision_id = $1 ORDER BY l.sort_order, l.id`,
      [rev.id],
    );
    const equipment = await this.query<EquipmentRow[]>(
      `SELECT x.id, x.item_id, x.rate_card_id, x.name, x.rate_basis, x.usage_mode, x.usage_qty::text,
              x.usage_total::text, x.rate::text, x.total_cost::text
         FROM ce_item_equipment x JOIN ce_items i ON i.id = x.item_id
        WHERE i.revision_id = $1 ORDER BY x.sort_order, x.id`,
      [rev.id],
    );
    const additions = await this.query<AdditionRow[]>(
      `SELECT id, kind, cost_class, label, method, base, percent::text, fixed_amount::text,
              calculated_amount::text
         FROM ce_cost_additions WHERE revision_id = $1 ORDER BY sort_order, id`,
      [rev.id],
    );

    // Items in display order (section order, then item order) carry the selling shares.
    const ordered = sections.flatMap((s) => items.filter((i) => i.section_id === s.id));
    const selling = allocateToLast(
      dec(rev.net_price),
      ordered.map((i) => dec(i.total_cost)),
    );
    const sellingById = new Map(ordered.map((i, n) => [i.id, selling[n]!]));
    const hide = <T>(v: T): T | null => (internal ? v : null);

    const toItem = (i: ItemRow): EstimateItem => {
      const sellingTotal = sellingById.get(i.id) ?? dec(0);
      return {
        id: i.id,
        sectionId: i.section_id,
        code: i.code,
        name: i.name,
        description: i.description,
        unitId: i.unit_id,
        unitCode: i.unit_code,
        quantity: i.quantity,
        pricingMode: i.pricing_mode,
        templateId: i.template_id,
        notes: i.notes,
        laborHours: i.labor_hours,
        laborHoursPerUnit: toFixedString(dec(i.labor_hours).dividedBy(dec(i.quantity)), 6),
        unitLaborCost: hide(i.unit_labor_cost),
        unitMaterialCost: hide(i.unit_material_cost),
        unitMachineCost: hide(i.unit_machine_cost),
        unitAdditionalCost: hide(i.unit_additional_cost),
        totalLaborCost: hide(i.total_labor_cost),
        totalMaterialCost: hide(i.total_material_cost),
        totalMachineCost: hide(i.total_machine_cost),
        totalAdditionalCost: hide(i.total_additional_cost),
        totalCost: hide(i.total_cost),
        sellingUnitPrice: toFixedString(round(sellingTotal.dividedBy(dec(i.quantity)))),
        sellingTotal: toFixedString(sellingTotal),
        materials: materials
          .filter((m) => m.item_id === i.id)
          .map((m): EstimateMaterialLine => ({
            id: m.id,
            materialId: m.material_id,
            sku: m.sku,
            name: m.name,
            unitCode: m.unit_code,
            normQty: m.norm_qty,
            wastePct: m.waste_pct,
            requiredQty: m.required_qty,
            unitPrice: hide(m.unit_price),
            priceSource: m.price_source,
            supplier: m.supplier_id ? { id: m.supplier_id, name: m.supplier_name ?? '' } : null,
            priceCapturedAt: m.price_captured_at.toISOString(),
            totalCost: hide(m.total_cost),
          })),
        labor: labor
          .filter((l) => l.item_id === i.id)
          .map((l): EstimateLaborLine => ({
            id: l.id,
            laborCategoryId: l.labor_category_id,
            name: l.name,
            normHours: l.norm_hours,
            totalHours: l.total_hours,
            hourlyRate: hide(l.hourly_rate),
            totalCost: hide(l.total_cost),
          })),
        equipment: equipment
          .filter((x) => x.item_id === i.id)
          .map((x): EstimateEquipmentLine => ({
            id: x.id,
            rateCardId: x.rate_card_id,
            name: x.name,
            rateBasis: x.rate_basis,
            usageMode: x.usage_mode,
            usageQty: x.usage_qty,
            usageTotal: x.usage_total,
            rate: hide(x.rate),
            totalCost: hide(x.total_cost),
          })),
      };
    };

    return {
      id: rev.id,
      revisionNo: rev.revision_no,
      status: rev.status,
      currency: rev.currency,
      vatRateId: rev.vat_rate_id,
      vatRatePercent: rev.vat_rate_percent,
      notes: rev.notes,
      totals: internal
        ? {
            materialCost: rev.material_cost,
            laborCost: rev.labor_cost,
            equipmentCost: rev.equipment_cost,
            otherDirectCost: rev.other_direct_cost,
            directCost: rev.direct_cost,
            indirectCost: rev.indirect_cost,
            overheadCost: rev.overhead_cost,
            totalCost: rev.total_cost,
            profit: rev.profit,
          }
        : null,
      additions: internal
        ? additions.map((a): CostAddition => ({
            id: a.id,
            kind: a.kind,
            costClass: a.cost_class,
            label: a.label,
            method: a.method,
            base: a.base,
            percent: a.percent,
            fixedAmount: a.fixed_amount,
            calculatedAmount: a.calculated_amount,
          }))
        : [],
      netPrice: rev.net_price,
      vatAmount: rev.vat_amount,
      grossPrice: rev.gross_price,
      totalLaborHours: rev.total_labor_hours,
      calcEngineVersion: rev.calc_engine_version,
      calculatedAt: rev.calculated_at.toISOString(),
      finalizedAt: rev.finalized_at?.toISOString() ?? null,
      finalizedBy: rev.finalized_by
        ? { id: rev.finalized_by, fullName: rev.finalized_by_name ?? '' }
        : null,
      sections: sections.map((s): EstimateSection => {
        const own = items.filter((i) => i.section_id === s.id).map(toItem);
        return {
          id: s.id,
          code: s.code,
          name: s.name,
          workCategoryId: s.work_category_id,
          sortOrder: s.sort_order,
          subtotal: hide(s.subtotal),
          sellingTotal: toFixedString(
            own.reduce((acc, i) => acc.plus(dec(i.sellingTotal)), dec(0)),
          ),
          items: own,
        };
      }),
      version: rev.version,
    };
  }

  private itemRows(revisionId: string): Promise<ItemRow[]> {
    return this.query<ItemRow[]>(
      `SELECT id, section_id, code, name, description, unit_id, unit_code, quantity::text, pricing_mode,
              unit_labor_cost::text, unit_material_cost::text, unit_machine_cost::text,
              unit_additional_cost::text, total_labor_cost::text, total_material_cost::text,
              total_machine_cost::text, total_additional_cost::text, total_cost::text,
              labor_hours::text, template_id, notes, sort_order
         FROM ce_items WHERE revision_id = $1 ORDER BY sort_order, id`,
      [revisionId],
    );
  }

  // ------------------------------------------------------------------ header

  @Transactional()
  async create(user: AuthUser, dto: CreateCostEstimateDto): Promise<CostEstimate> {
    const { customerId, projectId } = await this.parties(
      user,
      dto.customerId ?? null,
      dto.projectId ?? null,
    );
    const vat = await this.vatRate(dto.vatRateId ?? null);
    const estimateNo = await this.numbering.next(ESTIMATE_NUMBER);
    const [estimate] = await this.query<{ id: string }[]>(
      `INSERT INTO cost_estimates (estimate_no, name, customer_id, project_id, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $5) RETURNING id`,
      [estimateNo, dto.name.trim(), customerId, projectId, this.userId],
    );
    const id = estimate!.id;
    const [rev] = await this.query<{ id: string }[]>(
      `INSERT INTO cost_estimate_revisions
         (cost_estimate_id, revision_no, vat_rate_id, vat_rate_percent, notes, calc_engine_version, created_by, updated_by)
       VALUES ($1, 1, $2, $3, $4, $5, $6, $6) RETURNING id`,
      [
        id,
        vat.id,
        vat.percent,
        clean(dto.notes) ?? null,
        ESTIMATE_CALC_ENGINE_VERSION,
        this.userId,
      ],
    );
    await this.query(`UPDATE cost_estimates SET current_revision_id = $1 WHERE id = $2`, [
      rev!.id,
      id,
    ]);
    await this.activity.record({
      action: 'cost_estimate.created',
      entityType: 'cost_estimate',
      entityId: id,
      projectId,
      summary: `Költségvetés létrehozva: ${estimateNo} ${dto.name.trim()}`,
    });
    return this.get(user, id);
  }

  @Transactional()
  async update(user: AuthUser, id: string, dto: UpdateCostEstimateDto): Promise<CostEstimate> {
    const { header: h, revisionId } = await this.draft(user, id, dto.version);
    if (dto.name !== undefined || dto.customerId !== undefined || dto.projectId !== undefined) {
      const { customerId, projectId } = await this.parties(
        user,
        dto.customerId !== undefined ? dto.customerId : h.customer_id,
        dto.projectId !== undefined ? dto.projectId : h.project_id,
      );
      await this.query(
        `UPDATE cost_estimates SET name = $1, customer_id = $2, project_id = $3, updated_by = $4,
                version = version + 1 WHERE id = $5`,
        [dto.name?.trim() ?? h.name, customerId, projectId, this.userId, id],
      );
    }
    if (dto.vatRateId !== undefined) {
      const vat = await this.vatRate(dto.vatRateId);
      await this.query(
        `UPDATE cost_estimate_revisions SET vat_rate_id = $1, vat_rate_percent = $2 WHERE id = $3`,
        [vat.id, vat.percent, revisionId],
      );
    }
    if (dto.notes !== undefined) {
      await this.query(`UPDATE cost_estimate_revisions SET notes = $1 WHERE id = $2`, [
        clean(dto.notes) ?? null,
        revisionId,
      ]);
    }
    await this.recalculate(id, revisionId);
    return this.get(user, id);
  }

  @Transactional()
  async remove(user: AuthUser, id: string): Promise<void> {
    const h = await this.header(user, id, 'cost-estimation.update', true);
    const [used] = await this.query<{ finalized: boolean }[]>(
      `SELECT EXISTS (SELECT 1 FROM cost_estimate_revisions
                       WHERE cost_estimate_id = $1 AND status <> 'draft') AS finalized`,
      [id],
    );
    if (used?.finalized) {
      throw new BusinessRuleProblem('A finalized cost estimate is kept; archive it instead.', [
        { field: 'status', code: 'finalized', message: 'Has a finalized revision.' },
      ]);
    }
    await this.query(
      `UPDATE cost_estimates SET deleted_at = now(), updated_by = $1 WHERE id = $2`,
      [this.userId, id],
    );
    await this.activity.record({
      action: 'cost_estimate.deleted',
      entityType: 'cost_estimate',
      entityId: id,
      projectId: h.project_id,
      summary: `Költségvetés törölve: ${h.estimate_no} ${h.name}`,
    });
  }

  // ------------------------------------------------------------------ sections

  @Transactional()
  async addSection(user: AuthUser, id: string, dto: SaveSectionDto): Promise<CostEstimate> {
    const { revisionId } = await this.draft(user, id, dto.version);
    await this.assertWorkCategory(dto.workCategoryId ?? null);
    await this.query(
      `INSERT INTO ce_sections (revision_id, code, name, work_category_id, sort_order)
       VALUES ($1, $2, $3, $4,
               (SELECT coalesce(max(sort_order), 0) + 10 FROM ce_sections WHERE revision_id = $1))`,
      [revisionId, clean(dto.code) ?? null, dto.name.trim(), dto.workCategoryId ?? null],
    );
    await this.recalculate(id, revisionId);
    return this.get(user, id);
  }

  @Transactional()
  async updateSection(
    user: AuthUser,
    id: string,
    sectionId: string,
    dto: SaveSectionDto,
  ): Promise<CostEstimate> {
    const { revisionId } = await this.draft(user, id, dto.version);
    await this.assertWorkCategory(dto.workCategoryId ?? null);
    const rows = await this.query<unknown[]>(
      `UPDATE ce_sections SET code = $1, name = $2, work_category_id = $3
        WHERE id = $4 AND revision_id = $5 RETURNING id`,
      [clean(dto.code) ?? null, dto.name.trim(), dto.workCategoryId ?? null, sectionId, revisionId],
    );
    if (rows.length === 0) throw new NotFoundException('Section not found.');
    await this.recalculate(id, revisionId);
    return this.get(user, id);
  }

  @Transactional()
  async removeSection(
    user: AuthUser,
    id: string,
    sectionId: string,
    version: number,
  ): Promise<CostEstimate> {
    const { revisionId } = await this.draft(user, id, version);
    const rows = await this.query<unknown[]>(
      `DELETE FROM ce_sections WHERE id = $1 AND revision_id = $2 RETURNING id`,
      [sectionId, revisionId],
    );
    if (rows.length === 0) throw new NotFoundException('Section not found.');
    await this.recalculate(id, revisionId);
    return this.get(user, id);
  }

  @Transactional()
  async moveSection(
    user: AuthUser,
    id: string,
    sectionId: string,
    dto: MoveDto,
  ): Promise<CostEstimate> {
    const { revisionId } = await this.draft(user, id, dto.version);
    await this.move('ce_sections', 'revision_id', revisionId, sectionId, dto.direction);
    await this.recalculate(id, revisionId);
    return this.get(user, id);
  }

  // ------------------------------------------------------------------ items

  @Transactional()
  async addItem(user: AuthUser, id: string, dto: SaveItemDto): Promise<CostEstimate> {
    const { revisionId } = await this.draft(user, id, dto.version);
    await this.assertSection(revisionId, dto.sectionId);
    const [count] = await this.query<{ count: string }[]>(
      `SELECT count(*) FROM ce_items WHERE revision_id = $1`,
      [revisionId],
    );
    if (Number(count?.count ?? 0) >= MAX_ITEMS) {
      throw new BusinessRuleProblem(`A revision holds at most ${MAX_ITEMS} items.`, [
        { field: 'items', code: 'tooMany', message: 'Too many items.' },
      ]);
    }

    let base: {
      code: string | null;
      name: string;
      description: string | null;
      unitId: string;
      unitAdditionalCost: string;
      materials: MaterialLine[];
      labor: LaborLine[];
      equipment: EquipmentLine[];
    } | null = null;
    if (dto.templateId) base = await this.fromTemplate(dto.templateId);

    const unitId = dto.unitId ?? base?.unitId;
    const name = dto.name?.trim() ?? base?.name;
    if (!unitId) throw fieldError('unitId', 'required', 'unitId is required.');
    if (!name) throw fieldError('name', 'required', 'name is required.');
    const unitCode = await this.unitCode(unitId);
    const mode: PricingMode = dto.pricingMode ?? 'components';

    const materials =
      dto.materials !== undefined
        ? await this.materialLines(dto.materials, [])
        : (base?.materials ?? []);
    const labor =
      dto.labor !== undefined ? await this.laborLines(dto.labor, []) : (base?.labor ?? []);
    const equipment =
      dto.equipment !== undefined
        ? await this.equipmentLines(dto.equipment, [])
        : (base?.equipment ?? []);

    const [item] = await this.query<{ id: string }[]>(
      `INSERT INTO ce_items (revision_id, section_id, code, name, description, unit_id, unit_code, quantity,
                             pricing_mode, unit_labor_cost, unit_material_cost, unit_machine_cost,
                             unit_additional_cost, labor_hours, template_id, notes, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
               (SELECT coalesce(max(sort_order), 0) + 10 FROM ce_items WHERE section_id = $2))
       RETURNING id`,
      [
        revisionId,
        dto.sectionId,
        dto.code !== undefined ? clean(dto.code) : (base?.code ?? null),
        name,
        dto.description !== undefined ? clean(dto.description) : (base?.description ?? null),
        unitId,
        unitCode,
        dto.quantity,
        mode,
        dto.unitLaborCost ?? '0',
        dto.unitMaterialCost ?? '0',
        dto.unitMachineCost ?? '0',
        dto.unitAdditionalCost ?? base?.unitAdditionalCost ?? '0',
        mode === 'manual'
          ? toFixedString(dec(dto.laborHoursPerUnit ?? '0').times(dec(dto.quantity)), 4)
          : '0',
        dto.templateId ?? null,
        clean(dto.notes) ?? null,
      ],
    );
    await this.writeLines(item!.id, materials, labor, equipment);
    await this.recalculate(id, revisionId);
    return this.get(user, id);
  }

  @Transactional()
  async updateItem(
    user: AuthUser,
    id: string,
    itemId: string,
    dto: SaveItemDto,
  ): Promise<CostEstimate> {
    const { revisionId } = await this.draft(user, id, dto.version);
    const [current] = (await this.itemRows(revisionId)).filter((i) => i.id === itemId);
    if (!current) throw new NotFoundException('Item not found.');
    if (dto.sectionId !== current.section_id) await this.assertSection(revisionId, dto.sectionId);
    const unitId = dto.unitId ?? current.unit_id;
    const unitCode = unitId ? await this.unitCode(unitId) : current.unit_code;
    const mode = dto.pricingMode ?? current.pricing_mode;
    const quantity = dec(dto.quantity);

    // Manual labor hours: the per-unit figure when given, otherwise scaled with the quantity.
    const laborHours =
      mode !== 'manual'
        ? '0'
        : dto.laborHoursPerUnit !== undefined
          ? toFixedString(dec(dto.laborHoursPerUnit).times(quantity), 4)
          : toFixedString(
              dec(current.labor_hours).times(quantity).dividedBy(dec(current.quantity)),
              4,
            );

    await this.query(
      `UPDATE ce_items SET section_id = $1, code = $2, name = $3, description = $4, unit_id = $5,
              unit_code = $6, quantity = $7, pricing_mode = $8, unit_labor_cost = $9,
              unit_material_cost = $10, unit_machine_cost = $11, unit_additional_cost = $12,
              labor_hours = $13, notes = $14,
              sort_order = CASE WHEN section_id = $1 THEN sort_order
                ELSE (SELECT coalesce(max(sort_order), 0) + 10 FROM ce_items WHERE section_id = $1) END
        WHERE id = $15`,
      [
        dto.sectionId,
        dto.code !== undefined ? clean(dto.code) : current.code,
        dto.name?.trim() || current.name,
        dto.description !== undefined ? clean(dto.description) : current.description,
        unitId,
        unitCode,
        dto.quantity,
        mode,
        dto.unitLaborCost ?? current.unit_labor_cost,
        dto.unitMaterialCost ?? current.unit_material_cost,
        dto.unitMachineCost ?? current.unit_machine_cost,
        dto.unitAdditionalCost ?? current.unit_additional_cost,
        laborHours,
        dto.notes !== undefined ? clean(dto.notes) : current.notes,
        itemId,
      ],
    );

    if (dto.materials !== undefined) {
      const existing = await this.query<(MaterialLine & { price_captured_at: Date })[]>(
        `SELECT material_id, sku, name, unit_code, norm_qty::text, waste_pct::text, unit_price::text,
                price_source, supplier_id, price_captured_at
           FROM ce_item_materials WHERE item_id = $1`,
        [itemId],
      );
      const lines = await this.materialLines(dto.materials, existing);
      await this.query(`DELETE FROM ce_item_materials WHERE item_id = $1`, [itemId]);
      await this.writeLines(itemId, lines, null, null);
    }
    if (dto.labor !== undefined) {
      const existing = await this.query<LaborLine[]>(
        `SELECT labor_category_id, name, norm_hours::text, hourly_rate::text FROM ce_item_labor WHERE item_id = $1`,
        [itemId],
      );
      const lines = await this.laborLines(dto.labor, existing);
      await this.query(`DELETE FROM ce_item_labor WHERE item_id = $1`, [itemId]);
      await this.writeLines(itemId, null, lines, null);
    }
    if (dto.equipment !== undefined) {
      const existing = await this.query<EquipmentLine[]>(
        `SELECT rate_card_id, name, rate_basis, usage_mode, usage_qty::text, rate::text
           FROM ce_item_equipment WHERE item_id = $1`,
        [itemId],
      );
      const lines = await this.equipmentLines(dto.equipment, existing);
      await this.query(`DELETE FROM ce_item_equipment WHERE item_id = $1`, [itemId]);
      await this.writeLines(itemId, null, null, lines);
    }
    await this.recalculate(id, revisionId);
    return this.get(user, id);
  }

  @Transactional()
  async removeItem(
    user: AuthUser,
    id: string,
    itemId: string,
    version: number,
  ): Promise<CostEstimate> {
    const { revisionId } = await this.draft(user, id, version);
    const rows = await this.query<unknown[]>(
      `DELETE FROM ce_items WHERE id = $1 AND revision_id = $2 RETURNING id`,
      [itemId, revisionId],
    );
    if (rows.length === 0) throw new NotFoundException('Item not found.');
    await this.recalculate(id, revisionId);
    return this.get(user, id);
  }

  @Transactional()
  async moveItem(user: AuthUser, id: string, itemId: string, dto: MoveDto): Promise<CostEstimate> {
    const { revisionId } = await this.draft(user, id, dto.version);
    const [item] = await this.query<{ section_id: string }[]>(
      `SELECT section_id FROM ce_items WHERE id = $1 AND revision_id = $2`,
      [itemId, revisionId],
    );
    if (!item) throw new NotFoundException('Item not found.');
    await this.move('ce_items', 'section_id', item.section_id, itemId, dto.direction);
    await this.recalculate(id, revisionId);
    return this.get(user, id);
  }

  // ------------------------------------------------------------------ additions and prices

  @Transactional()
  async saveAdditions(user: AuthUser, id: string, dto: SaveAdditionsDto): Promise<CostEstimate> {
    const { revisionId } = await this.draft(user, id, dto.version);
    dto.additions.forEach((a, i) => {
      if (a.method === 'percent' && (a.percent === undefined || a.percent === null)) {
        throw fieldError(`additions.${i}.percent`, 'required', 'percent is required.');
      }
      if (a.method === 'fixed' && (a.fixedAmount === undefined || a.fixedAmount === null)) {
        throw fieldError(`additions.${i}.fixedAmount`, 'required', 'fixedAmount is required.');
      }
    });
    await this.query(`DELETE FROM ce_cost_additions WHERE revision_id = $1`, [revisionId]);
    for (const [i, a] of dto.additions.entries()) {
      await this.query(
        `INSERT INTO ce_cost_additions (revision_id, sort_order, kind, cost_class, label, method, base, percent, fixed_amount)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          revisionId,
          (i + 1) * 10,
          a.kind,
          ADDITION_COST_CLASS[a.kind],
          clean(a.label) ?? ADDITION_LABELS[a.kind],
          a.method,
          a.method === 'fixed' ? 'direct' : (a.base ?? 'direct'),
          a.method === 'percent' ? a.percent : null,
          a.method === 'fixed' ? a.fixedAmount : null,
        ],
      );
    }
    await this.recalculate(id, revisionId);
    return this.get(user, id);
  }

  /** Copies today's catalogue prices and rates into the draft's lines. */
  @Transactional()
  async refreshPrices(user: AuthUser, id: string, dto: RefreshPricesDto): Promise<CostEstimate> {
    const { revisionId } = await this.draft(user, id, dto.version);
    if (dto.materials) {
      // Catalogue lines take the current default price; supplier lines that supplier's latest.
      await this.query(
        `UPDATE ce_item_materials m
            SET unit_price = coalesce(
                  CASE WHEN m.price_source = 'supplier' THEN
                    (SELECT mp.unit_price FROM material_prices mp
                      WHERE mp.material_id = m.material_id AND mp.supplier_id = m.supplier_id
                        AND mp.price_type = 'purchase'
                      ORDER BY mp.valid_from DESC, mp.id DESC LIMIT 1)
                  ELSE (SELECT mat.current_purchase_price FROM materials mat WHERE mat.id = m.material_id)
                  END,
                  m.unit_price),
                price_captured_at = now()
           FROM ce_items i
          WHERE i.id = m.item_id AND i.revision_id = $1 AND m.material_id IS NOT NULL
            AND m.price_source <> 'manual'`,
        [revisionId],
      );
    }
    if (dto.labor) {
      await this.query(
        `UPDATE ce_item_labor l SET hourly_rate = coalesce(
             (SELECT x.hourly_rate FROM labor_rates x
               WHERE x.labor_category_id = l.labor_category_id AND x.valid_from <= ${TODAY}
               ORDER BY x.valid_from DESC LIMIT 1), l.hourly_rate)
           FROM ce_items i
          WHERE i.id = l.item_id AND i.revision_id = $1 AND l.labor_category_id IS NOT NULL`,
        [revisionId],
      );
    }
    if (dto.equipment) {
      await this.query(
        `UPDATE ce_item_equipment x SET rate = c.rate
           FROM ce_items i, equipment_rate_cards c
          WHERE i.id = x.item_id AND i.revision_id = $1 AND c.id = x.rate_card_id`,
        [revisionId],
      );
    }
    await this.recalculate(id, revisionId);
    return this.get(user, id);
  }

  // ------------------------------------------------------------------ lifecycle

  @Transactional()
  async finalize(user: AuthUser, id: string, version: number): Promise<CostEstimate> {
    const { header: h, revisionId } = await this.draft(user, id, version);
    const [count] = await this.query<{ count: string }[]>(
      `SELECT count(*) FROM ce_items WHERE revision_id = $1`,
      [revisionId],
    );
    if (Number(count?.count ?? 0) === 0) {
      throw new BusinessRuleProblem('An estimate needs at least one item to be finalized.', [
        { field: 'items', code: 'empty', message: 'No items.' },
      ]);
    }
    await this.recalculate(id, revisionId);
    await this.query(
      `UPDATE cost_estimate_revisions SET status = 'finalized', finalized_at = now(), finalized_by = $1,
              updated_by = $1 WHERE id = $2`,
      [this.userId, revisionId],
    );
    await this.query(
      `UPDATE cost_estimates SET status = 'finalized', updated_by = $1 WHERE id = $2`,
      [this.userId, id],
    );
    const [rev] = await this.query<{ revision_no: number; net_price: string }[]>(
      `SELECT revision_no, net_price::text FROM cost_estimate_revisions WHERE id = $1`,
      [revisionId],
    );
    await this.activity.record({
      action: 'cost_estimate.finalized',
      entityType: 'cost_estimate',
      entityId: id,
      projectId: h.project_id,
      summary: `Költségvetés véglegesítve: ${h.estimate_no} (${rev?.revision_no}. változat)`,
      changes: { netPrice: { from: null, to: rev?.net_price } },
    });
    return this.get(user, id);
  }

  /** Starts revision n+1 as a draft copy of the finalized current revision. */
  @Transactional()
  async revise(user: AuthUser, id: string): Promise<CostEstimate> {
    const h = await this.header(user, id, 'cost-estimation.update', true);
    const [rev] = await this.query<{ id: string; status: EstimateStatus; revision_no: number }[]>(
      `SELECT id, status, revision_no FROM cost_estimate_revisions WHERE id = $1`,
      [h.current_revision_id],
    );
    if (!rev || rev.status !== 'finalized') {
      throw new BusinessRuleProblem('Only a finalized estimate can be revised.', [
        { field: 'status', code: 'notFinalized', message: 'Not finalized.' },
      ]);
    }
    const newId = await this.copyRevision(rev.id, id, rev.revision_no + 1);
    await this.query(`UPDATE cost_estimate_revisions SET status = 'superseded' WHERE id = $1`, [
      rev.id,
    ]);
    await this.query(
      `UPDATE cost_estimates SET current_revision_id = $1, status = 'draft', updated_by = $2 WHERE id = $3`,
      [newId, this.userId, id],
    );
    await this.activity.record({
      action: 'cost_estimate.revised',
      entityType: 'cost_estimate',
      entityId: id,
      projectId: h.project_id,
      summary: `Új változat: ${h.estimate_no} (${rev.revision_no + 1}. változat)`,
    });
    return this.get(user, id);
  }

  @Transactional()
  async archive(user: AuthUser, id: string): Promise<CostEstimate> {
    const h = await this.header(user, id, 'cost-estimation.update', true);
    if (h.status !== 'finalized') {
      throw new BusinessRuleProblem('Only a finalized estimate can be archived.', [
        { field: 'status', code: 'notFinalized', message: 'Not finalized.' },
      ]);
    }
    await this.query(`UPDATE cost_estimate_revisions SET status = 'archived' WHERE id = $1`, [
      h.current_revision_id,
    ]);
    await this.query(
      `UPDATE cost_estimates SET status = 'archived', updated_by = $1 WHERE id = $2`,
      [this.userId, id],
    );
    await this.activity.record({
      action: 'cost_estimate.archived',
      entityType: 'cost_estimate',
      entityId: id,
      projectId: h.project_id,
      summary: `Költségvetés archiválva: ${h.estimate_no}`,
    });
    return this.get(user, id);
  }

  /** A new estimate whose first draft copies the given (default: current) revision. */
  @Transactional()
  async duplicate(user: AuthUser, id: string, revisionId?: string): Promise<CostEstimate> {
    const h = await this.header(user, id, 'cost-estimation.read');
    const sourceId = revisionId ?? h.current_revision_id;
    const [source] = await this.query<unknown[]>(
      `SELECT 1 FROM cost_estimate_revisions WHERE id = $1 AND cost_estimate_id = $2`,
      [sourceId, id],
    );
    if (!source) throw new NotFoundException('Revision not found.');
    const estimateNo = await this.numbering.next(ESTIMATE_NUMBER);
    const [created] = await this.query<{ id: string }[]>(
      `INSERT INTO cost_estimates (estimate_no, name, customer_id, project_id, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $5) RETURNING id`,
      [estimateNo, `${h.name} (másolat)`, h.customer_id, h.project_id, this.userId],
    );
    const newId = await this.copyRevision(sourceId, created!.id, 1);
    await this.query(`UPDATE cost_estimates SET current_revision_id = $1 WHERE id = $2`, [
      newId,
      created!.id,
    ]);
    await this.activity.record({
      action: 'cost_estimate.created',
      entityType: 'cost_estimate',
      entityId: created!.id,
      projectId: h.project_id,
      summary: `Költségvetés másolva: ${h.estimate_no} → ${estimateNo}`,
    });
    return this.get(user, created!.id);
  }

  // ------------------------------------------------------------------ calculation

  /**
   * Recalculates a draft revision from its stored inputs and writes every derived figure
   * back; bumps the revision version. The engine is the only source of the numbers.
   */
  private async recalculate(estimateId: string, revisionId: string): Promise<void> {
    const sections = await this.query<{ id: string }[]>(
      `SELECT id FROM ce_sections WHERE revision_id = $1 ORDER BY sort_order, id`,
      [revisionId],
    );
    const items = await this.itemRows(revisionId);
    const ordered = sections.flatMap((s) => items.filter((i) => i.section_id === s.id));
    const materials = await this.query<MaterialRow[]>(
      `SELECT m.id, m.item_id, m.norm_qty::text, m.waste_pct::text, m.unit_price::text
         FROM ce_item_materials m JOIN ce_items i ON i.id = m.item_id
        WHERE i.revision_id = $1 ORDER BY m.sort_order, m.id`,
      [revisionId],
    );
    const labor = await this.query<LaborRow[]>(
      `SELECT l.id, l.item_id, l.norm_hours::text, l.hourly_rate::text
         FROM ce_item_labor l JOIN ce_items i ON i.id = l.item_id
        WHERE i.revision_id = $1 ORDER BY l.sort_order, l.id`,
      [revisionId],
    );
    const equipment = await this.query<EquipmentRow[]>(
      `SELECT x.id, x.item_id, x.usage_mode, x.usage_qty::text, x.rate::text
         FROM ce_item_equipment x JOIN ce_items i ON i.id = x.item_id
        WHERE i.revision_id = $1 ORDER BY x.sort_order, x.id`,
      [revisionId],
    );
    const additions = await this.query<AdditionRow[]>(
      `SELECT id, cost_class, method, base, percent::text, fixed_amount::text
         FROM ce_cost_additions WHERE revision_id = $1 ORDER BY sort_order, id`,
      [revisionId],
    );
    const [rev] = await this.query<{ vat_rate_percent: string }[]>(
      `SELECT vat_rate_percent::text FROM cost_estimate_revisions WHERE id = $1`,
      [revisionId],
    );

    const inputs: ItemInput[] = ordered.map((i) => {
      const manual = i.pricing_mode === 'manual';
      return {
        quantity: i.quantity,
        pricingMode: i.pricing_mode,
        unitAdditionalCost: i.unit_additional_cost,
        unitLaborCost: i.unit_labor_cost,
        unitMaterialCost: i.unit_material_cost,
        unitMachineCost: i.unit_machine_cost,
        // Manual hours are stored as a total; keep them exactly.
        laborHoursPerUnit: manual ? dec(i.labor_hours).dividedBy(dec(i.quantity)) : undefined,
        materials: materials
          .filter((m) => m.item_id === i.id)
          .map((m) => ({ normQty: m.norm_qty, wastePct: m.waste_pct, unitPrice: m.unit_price })),
        labor: labor
          .filter((l) => l.item_id === i.id)
          .map((l) => ({ normHours: l.norm_hours, hourlyRate: l.hourly_rate })),
        equipment: equipment
          .filter((x) => x.item_id === i.id)
          .map((x) => ({ usageMode: x.usage_mode, usageQty: x.usage_qty, rate: x.rate })),
      };
    });
    const result = calculateEstimate(
      inputs,
      additions.map((a) => ({
        costClass: a.cost_class,
        method: a.method,
        base: a.base,
        percent: a.percent,
        fixedAmount: a.fixed_amount,
      })),
      rev?.vat_rate_percent ?? '0',
    );

    const s4 = (v: { toString(): string }) => toFixedString(dec(v.toString()), 4);
    const s2 = (v: { toString(): string }) => toFixedString(dec(v.toString()));
    const lineUpdates = {
      materials: [] as string[][],
      labor: [] as string[][],
      equipment: [] as string[][],
    };
    ordered.forEach((item, n) => {
      const calc = result.items[n]!;
      materials
        .filter((m) => m.item_id === item.id)
        .forEach((m, k) => {
          const c = calc.materials[k];
          lineUpdates.materials.push([m.id, s4(c?.requiredQty ?? 0), s2(c?.totalCost ?? 0)]);
        });
      labor
        .filter((l) => l.item_id === item.id)
        .forEach((l, k) => {
          const c = calc.labor[k];
          lineUpdates.labor.push([l.id, s4(c?.totalHours ?? 0), s2(c?.totalCost ?? 0)]);
        });
      equipment
        .filter((x) => x.item_id === item.id)
        .forEach((x, k) => {
          const c = calc.equipment[k];
          lineUpdates.equipment.push([x.id, s4(c?.usageTotal ?? 0), s2(c?.totalCost ?? 0)]);
        });
    });
    await this.bulkUpdate(
      'ce_item_materials',
      ['required_qty', 'total_cost'],
      lineUpdates.materials,
    );
    await this.bulkUpdate('ce_item_labor', ['total_hours', 'total_cost'], lineUpdates.labor);
    await this.bulkUpdate(
      'ce_item_equipment',
      ['usage_total', 'total_cost'],
      lineUpdates.equipment,
    );
    await this.bulkUpdate(
      'ce_items',
      [
        'unit_labor_cost',
        'unit_material_cost',
        'unit_machine_cost',
        'total_labor_cost',
        'total_material_cost',
        'total_machine_cost',
        'total_additional_cost',
        'total_cost',
        'labor_hours',
      ],
      ordered.map((item, n) => {
        const c = result.items[n]!;
        const manual = item.pricing_mode === 'manual';
        return [
          item.id,
          // Manual unit costs are the user's figures; components ones are derived.
          manual ? item.unit_labor_cost : s4(c.unitLaborCost),
          manual ? item.unit_material_cost : s4(c.unitMaterialCost),
          manual ? item.unit_machine_cost : s4(c.unitMachineCost),
          s2(c.totalLaborCost),
          s2(c.totalMaterialCost),
          s2(c.totalMachineCost),
          s2(c.totalAdditionalCost),
          s2(c.totalCost),
          manual ? item.labor_hours : s4(c.laborHours),
        ];
      }),
    );
    await this.bulkUpdate(
      'ce_cost_additions',
      ['calculated_amount'],
      additions.map((a, n) => [a.id, s2(result.additions[n]!)]),
    );
    await this.query(
      `UPDATE ce_sections s SET subtotal = coalesce(
         (SELECT sum(i.total_cost) FROM ce_items i WHERE i.section_id = s.id), 0)
        WHERE s.revision_id = $1`,
      [revisionId],
    );
    await this.query(
      `UPDATE cost_estimate_revisions SET
          material_cost = $1, labor_cost = $2, equipment_cost = $3, other_direct_cost = $4,
          direct_cost = $5, indirect_cost = $6, overhead_cost = $7, total_cost = $8, profit = $9,
          net_price = $10, vat_amount = $11, gross_price = $12, total_labor_hours = $13,
          calc_engine_version = $14, calculated_at = now(), updated_by = $15, version = version + 1
        WHERE id = $16`,
      [
        s2(result.materialCost),
        s2(result.laborCost),
        s2(result.equipmentCost),
        s2(result.otherDirectCost),
        s2(result.directCost),
        s2(result.indirectCost),
        s2(result.overheadCost),
        s2(result.totalCost),
        s2(result.profit),
        s2(result.netPrice),
        s2(result.vatAmount),
        s2(result.grossPrice),
        s4(result.totalLaborHours),
        ESTIMATE_CALC_ENGINE_VERSION,
        this.userId,
        revisionId,
      ],
    );
    await this.query(`UPDATE cost_estimates SET updated_by = $1 WHERE id = $2`, [
      this.userId,
      estimateId,
    ]);
  }

  /** One UPDATE for many rows: `rows` are `[id, ...values]` in `columns` order (all NUMERIC). */
  private async bulkUpdate(table: string, columns: string[], rows: string[][]): Promise<void> {
    if (rows.length === 0) return;
    const arrays = [rows.map((r) => r[0]), ...columns.map((_, c) => rows.map((r) => r[c + 1]))];
    const unnest = [
      'unnest($1::uuid[]) AS id',
      ...columns.map((col, c) => `unnest($${c + 2}::numeric[]) AS ${col}`),
    ].join(', ');
    await this.query(
      `UPDATE ${table} t SET ${columns.map((c) => `${c} = v.${c}`).join(', ')}
         FROM (SELECT ${unnest}) v WHERE t.id = v.id`,
      arrays,
    );
  }

  // ------------------------------------------------------------------ lines

  private async fromTemplate(templateId: string) {
    const [t] = await this.query<
      {
        code: string;
        name: string;
        description: string | null;
        unit_id: string;
        additional_unit_cost: string;
      }[]
    >(
      `SELECT code, name, description, unit_id, additional_unit_cost::text
         FROM work_item_templates WHERE id = $1`,
      [templateId],
    );
    if (!t) throw fieldError('templateId', 'notFound', 'Template not found.');
    const materials = await this.query<
      { material_id: string; norm_qty: string; waste_pct: string }[]
    >(
      `SELECT material_id, norm_qty::text, waste_pct::text FROM work_item_template_materials
        WHERE template_id = $1 ORDER BY sort_order, id`,
      [templateId],
    );
    const labor = await this.query<{ labor_category_id: string; norm_hours: string }[]>(
      `SELECT labor_category_id, norm_hours::text FROM work_item_template_labor
        WHERE template_id = $1 ORDER BY sort_order, id`,
      [templateId],
    );
    const equipment = await this.query<
      { rate_card_id: string; usage_mode: UsageMode; usage_norm: string }[]
    >(
      `SELECT rate_card_id, usage_mode, usage_norm::text FROM work_item_template_equipment
        WHERE template_id = $1 ORDER BY sort_order, id`,
      [templateId],
    );
    return {
      code: t.code,
      name: t.name,
      description: t.description,
      unitId: t.unit_id,
      unitAdditionalCost: t.additional_unit_cost,
      materials: await this.materialLines(
        materials.map((m) => ({
          materialId: m.material_id,
          normQty: m.norm_qty,
          wastePct: m.waste_pct,
        })),
        [],
      ),
      labor: await this.laborLines(
        labor.map((l) => ({ laborCategoryId: l.labor_category_id, normHours: l.norm_hours })),
        [],
      ),
      equipment: await this.equipmentLines(
        equipment.map((e) => ({
          rateCardId: e.rate_card_id,
          usageMode: e.usage_mode,
          usageQty: e.usage_norm,
        })),
        [],
      ),
    };
  }

  /**
   * Resolves material inputs into lines with a copied price. A line that matches an existing
   * one (same material and supplier) keeps its captured price unless a new one is given:
   * prices change only on purpose, never because the catalogue moved.
   */
  private async materialLines(
    inputs: EstimateMaterialDto[],
    existing: MaterialLine[],
  ): Promise<MaterialLine[]> {
    const ids = [...new Set(inputs.map((m) => m.materialId).filter((x): x is string => !!x))];
    const catalog = ids.length
      ? await this.query<
          { id: string; sku: string; name: string; unit_code: string; price: string | null }[]
        >(
          `SELECT m.id, m.sku, m.name, u.code AS unit_code, m.current_purchase_price::text AS price
             FROM materials m JOIN units u ON u.id = m.unit_id WHERE m.id = ANY($1::uuid[])`,
          [ids],
        )
      : [];
    const seen = new Set<string>();
    const lines: MaterialLine[] = [];
    for (const [i, input] of inputs.entries()) {
      const supplierId = input.supplierId ?? null;
      if (input.materialId) {
        const key = `${input.materialId}|${supplierId ?? ''}`;
        if (seen.has(key))
          throw fieldError(`materials.${i}`, 'duplicate', 'Duplicate material line.');
        seen.add(key);
      }
      const m = input.materialId ? catalog.find((c) => c.id === input.materialId) : undefined;
      if (input.materialId && !m)
        throw fieldError(`materials.${i}.materialId`, 'notFound', 'Material not found.');
      if (!m && (!input.name?.trim() || !input.unitCode?.trim())) {
        throw fieldError(
          `materials.${i}.name`,
          'required',
          'A free material line needs a name and unit.',
        );
      }
      const previous = existing.find(
        (e) =>
          (m ? e.material_id === m.id : e.material_id === null && e.name === input.name?.trim()) &&
          e.supplier_id === supplierId,
      );
      let unitPrice: string;
      let source: EstimatePriceSource;
      let capturedAt: Date | null = null;
      if (input.unitPrice !== undefined && input.unitPrice !== null) {
        unitPrice = input.unitPrice;
        if (previous && dec(previous.unit_price).equals(dec(unitPrice))) {
          source = previous.price_source;
          capturedAt = previous.price_captured_at;
        } else {
          source = 'manual';
        }
      } else if (previous) {
        unitPrice = previous.unit_price;
        source = previous.price_source;
        capturedAt = previous.price_captured_at;
      } else if (m && supplierId) {
        const [sp] = await this.query<{ unit_price: string }[]>(
          `SELECT unit_price::text FROM material_prices
            WHERE material_id = $1 AND supplier_id = $2 AND price_type = 'purchase'
            ORDER BY valid_from DESC, id DESC LIMIT 1`,
          [m.id, supplierId],
        );
        if (!sp) {
          const [known] = await this.query<unknown[]>(`SELECT 1 FROM suppliers WHERE id = $1`, [
            supplierId,
          ]);
          if (!known)
            throw fieldError(`materials.${i}.supplierId`, 'notFound', 'Supplier not found.');
        }
        unitPrice = sp?.unit_price ?? m.price ?? '0';
        source = sp ? 'supplier' : 'catalog';
      } else if (m) {
        unitPrice = m.price ?? '0';
        source = 'catalog';
      } else {
        unitPrice = '0';
        source = 'manual';
      }
      lines.push({
        material_id: m?.id ?? null,
        sku: m?.sku ?? null,
        name: m?.name ?? input.name!.trim(),
        unit_code: m?.unit_code ?? input.unitCode!.trim(),
        norm_qty: input.normQty,
        waste_pct: input.wastePct ?? '0',
        unit_price: unitPrice,
        price_source: source,
        supplier_id: supplierId,
        price_captured_at: capturedAt,
      });
    }
    return lines;
  }

  private async laborLines(
    inputs: EstimateLaborDto[],
    existing: LaborLine[],
  ): Promise<LaborLine[]> {
    const ids = [...new Set(inputs.map((l) => l.laborCategoryId).filter((x): x is string => !!x))];
    const categories = ids.length
      ? await this.query<{ id: string; name: string; rate: string | null }[]>(
          `SELECT c.id, c.name,
                  (SELECT r.hourly_rate::text FROM labor_rates r
                    WHERE r.labor_category_id = c.id AND r.valid_from <= ${TODAY}
                    ORDER BY r.valid_from DESC LIMIT 1) AS rate
             FROM labor_categories c WHERE c.id = ANY($1::uuid[])`,
          [ids],
        )
      : [];
    const seen = new Set<string>();
    return inputs.map((input, i) => {
      const c = input.laborCategoryId
        ? categories.find((x) => x.id === input.laborCategoryId)
        : undefined;
      if (input.laborCategoryId && !c) {
        throw fieldError(`labor.${i}.laborCategoryId`, 'notFound', 'Labor category not found.');
      }
      if (c) {
        if (seen.has(c.id)) throw fieldError(`labor.${i}`, 'duplicate', 'Duplicate labor line.');
        seen.add(c.id);
      } else if (!input.name?.trim()) {
        throw fieldError(`labor.${i}.name`, 'required', 'A free labor line needs a name.');
      }
      const previous = existing.find((e) =>
        c
          ? e.labor_category_id === c.id
          : e.labor_category_id === null && e.name === input.name?.trim(),
      );
      return {
        labor_category_id: c?.id ?? null,
        name: c?.name ?? input.name!.trim(),
        norm_hours: input.normHours,
        hourly_rate: input.hourlyRate ?? previous?.hourly_rate ?? c?.rate ?? '0',
      };
    });
  }

  private async equipmentLines(
    inputs: EstimateEquipmentDto[],
    existing: EquipmentLine[],
  ): Promise<EquipmentLine[]> {
    const ids = [...new Set(inputs.map((e) => e.rateCardId).filter((x): x is string => !!x))];
    const cards = ids.length
      ? await this.query<{ id: string; name: string; rate_basis: RateBasis; rate: string }[]>(
          `SELECT id, name, rate_basis, rate::text FROM equipment_rate_cards WHERE id = ANY($1::uuid[])`,
          [ids],
        )
      : [];
    const seen = new Set<string>();
    return inputs.map((input, i) => {
      const c = input.rateCardId ? cards.find((x) => x.id === input.rateCardId) : undefined;
      if (input.rateCardId && !c) {
        throw fieldError(`equipment.${i}.rateCardId`, 'notFound', 'Rate card not found.');
      }
      if (c) {
        if (seen.has(c.id))
          throw fieldError(`equipment.${i}`, 'duplicate', 'Duplicate equipment line.');
        seen.add(c.id);
      } else if (!input.name?.trim()) {
        throw fieldError(`equipment.${i}.name`, 'required', 'A free equipment line needs a name.');
      }
      const previous = existing.find((e) =>
        c ? e.rate_card_id === c.id : e.rate_card_id === null && e.name === input.name?.trim(),
      );
      return {
        rate_card_id: c?.id ?? null,
        name: c?.name ?? input.name!.trim(),
        rate_basis: c?.rate_basis ?? input.rateBasis ?? 'unit',
        usage_mode: input.usageMode ?? 'per_unit',
        usage_qty: input.usageQty,
        rate: input.rate ?? previous?.rate ?? c?.rate ?? '0',
      };
    });
  }

  private async writeLines(
    itemId: string,
    materials: MaterialLine[] | null,
    labor: LaborLine[] | null,
    equipment: EquipmentLine[] | null,
  ): Promise<void> {
    for (const [n, m] of (materials ?? []).entries()) {
      await this.query(
        `INSERT INTO ce_item_materials (item_id, material_id, sku, name, unit_code, norm_qty, waste_pct,
                                        required_qty, unit_price, price_source, supplier_id,
                                        price_captured_at, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9, $10, coalesce($11, now()), $12)`,
        [
          itemId,
          m.material_id,
          m.sku,
          m.name,
          m.unit_code,
          m.norm_qty,
          m.waste_pct,
          m.unit_price,
          m.price_source,
          m.supplier_id,
          m.price_captured_at,
          (n + 1) * 10,
        ],
      );
    }
    for (const [n, l] of (labor ?? []).entries()) {
      await this.query(
        `INSERT INTO ce_item_labor (item_id, labor_category_id, name, norm_hours, hourly_rate, total_hours, sort_order)
         VALUES ($1, $2, $3, $4, $5, 0, $6)`,
        [itemId, l.labor_category_id, l.name, l.norm_hours, l.hourly_rate, (n + 1) * 10],
      );
    }
    for (const [n, e] of (equipment ?? []).entries()) {
      await this.query(
        `INSERT INTO ce_item_equipment (item_id, rate_card_id, name, rate_basis, usage_mode, usage_qty,
                                        usage_total, rate, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8)`,
        [
          itemId,
          e.rate_card_id,
          e.name,
          e.rate_basis,
          e.usage_mode,
          e.usage_qty,
          e.rate,
          (n + 1) * 10,
        ],
      );
    }
  }

  // ------------------------------------------------------------------ helpers

  /** Locks the estimate and its draft revision and checks the revision version. */
  private async draft(
    user: AuthUser,
    id: string,
    version: number,
  ): Promise<{ header: HeaderRow; revisionId: string }> {
    const header = await this.header(user, id, 'cost-estimation.update', true);
    const [rev] = await this.query<{ status: EstimateStatus; version: number }[]>(
      `SELECT status, version FROM cost_estimate_revisions WHERE id = $1 FOR UPDATE`,
      [header.current_revision_id],
    );
    if (!rev) throw new NotFoundException('Revision not found.');
    if (rev.status !== 'draft') throw notDraft();
    if (rev.version !== version) throw new StaleVersionProblem();
    return { header, revisionId: header.current_revision_id };
  }

  /** Copies a revision (content and additions) into a new draft; returns its id. */
  private async copyRevision(
    sourceId: string,
    estimateId: string,
    revisionNo: number,
  ): Promise<string> {
    const [rev] = await this.query<{ id: string }[]>(
      `INSERT INTO cost_estimate_revisions
         (cost_estimate_id, revision_no, currency, vat_rate_id, vat_rate_percent, notes, calc_engine_version,
          created_by, updated_by)
       SELECT $1, $2, currency, vat_rate_id, vat_rate_percent, notes, $3, $4, $4
         FROM cost_estimate_revisions WHERE id = $5
       RETURNING id`,
      [estimateId, revisionNo, ESTIMATE_CALC_ENGINE_VERSION, this.userId, sourceId],
    );
    const target = rev!.id;
    // Old → new ids for sections and items, so parents and lines can be re-pointed.
    await this.query(
      `CREATE TEMP TABLE IF NOT EXISTS ce_copy_map (old_id uuid PRIMARY KEY, new_id uuid NOT NULL) ON COMMIT DROP`,
    );
    await this.query(`TRUNCATE ce_copy_map`);
    await this.query(
      `INSERT INTO ce_copy_map SELECT id, uuidv7() FROM ce_sections WHERE revision_id = $1
       UNION ALL SELECT id, uuidv7() FROM ce_items WHERE revision_id = $1`,
      [sourceId],
    );
    await this.query(
      `INSERT INTO ce_sections (id, revision_id, parent_id, code, name, work_category_id, sort_order, subtotal)
       SELECT m.new_id, $2, pm.new_id, s.code, s.name, s.work_category_id, s.sort_order, s.subtotal
         FROM ce_sections s JOIN ce_copy_map m ON m.old_id = s.id
         LEFT JOIN ce_copy_map pm ON pm.old_id = s.parent_id
        WHERE s.revision_id = $1`,
      [sourceId, target],
    );
    await this.query(
      `INSERT INTO ce_items (id, revision_id, section_id, code, name, description, unit_id, unit_code, quantity,
                             pricing_mode, unit_labor_cost, unit_material_cost, unit_machine_cost,
                             unit_additional_cost, total_labor_cost, total_material_cost, total_machine_cost,
                             total_additional_cost, total_cost, labor_hours, template_id, notes, sort_order)
       SELECT m.new_id, $2, sm.new_id, i.code, i.name, i.description, i.unit_id, i.unit_code, i.quantity,
              i.pricing_mode, i.unit_labor_cost, i.unit_material_cost, i.unit_machine_cost,
              i.unit_additional_cost, i.total_labor_cost, i.total_material_cost, i.total_machine_cost,
              i.total_additional_cost, i.total_cost, i.labor_hours, i.template_id, i.notes, i.sort_order
         FROM ce_items i JOIN ce_copy_map m ON m.old_id = i.id JOIN ce_copy_map sm ON sm.old_id = i.section_id
        WHERE i.revision_id = $1`,
      [sourceId, target],
    );
    await this.query(
      `INSERT INTO ce_item_materials (item_id, material_id, sku, name, unit_code, norm_qty, waste_pct, required_qty,
                                      unit_price, price_source, supplier_id, price_captured_at, total_cost, sort_order)
       SELECT m.new_id, x.material_id, x.sku, x.name, x.unit_code, x.norm_qty, x.waste_pct, x.required_qty,
              x.unit_price, x.price_source, x.supplier_id, x.price_captured_at, x.total_cost, x.sort_order
         FROM ce_item_materials x JOIN ce_copy_map m ON m.old_id = x.item_id`,
    );
    await this.query(
      `INSERT INTO ce_item_labor (item_id, labor_category_id, name, norm_hours, hourly_rate, total_hours,
                                  total_cost, sort_order)
       SELECT m.new_id, x.labor_category_id, x.name, x.norm_hours, x.hourly_rate, x.total_hours,
              x.total_cost, x.sort_order
         FROM ce_item_labor x JOIN ce_copy_map m ON m.old_id = x.item_id`,
    );
    await this.query(
      `INSERT INTO ce_item_equipment (item_id, rate_card_id, name, rate_basis, usage_mode, usage_qty,
                                      usage_total, rate, total_cost, sort_order)
       SELECT m.new_id, x.rate_card_id, x.name, x.rate_basis, x.usage_mode, x.usage_qty, x.usage_total,
              x.rate, x.total_cost, x.sort_order
         FROM ce_item_equipment x JOIN ce_copy_map m ON m.old_id = x.item_id`,
    );
    await this.query(
      `INSERT INTO ce_cost_additions (revision_id, sort_order, kind, cost_class, label, method, base,
                                      percent, fixed_amount, calculated_amount)
       SELECT $2, sort_order, kind, cost_class, label, method, base, percent, fixed_amount, calculated_amount
         FROM ce_cost_additions WHERE revision_id = $1`,
      [sourceId, target],
    );
    await this.recalculate(estimateId, target);
    return target;
  }

  /** Swaps a row with its neighbour in the given direction (sort_order within a parent). */
  private async move(
    table: 'ce_sections' | 'ce_items',
    parentColumn: 'revision_id' | 'section_id',
    parentId: string,
    rowId: string,
    direction: 'up' | 'down',
  ): Promise<void> {
    const rows = await this.query<{ id: string; sort_order: number }[]>(
      `SELECT id, sort_order FROM ${table} WHERE ${parentColumn} = $1 ORDER BY sort_order, id`,
      [parentId],
    );
    const index = rows.findIndex((r) => r.id === rowId);
    if (index < 0) throw new NotFoundException('Not found.');
    const other = direction === 'up' ? index - 1 : index + 1;
    if (other < 0 || other >= rows.length) return;
    // Renumber so equal sort orders cannot make the swap a no-op.
    const order = rows.map((r) => r.id);
    [order[index], order[other]] = [order[other]!, order[index]!];
    await this.query(
      `UPDATE ${table} t SET sort_order = v.n * 10
         FROM unnest($1::uuid[]) WITH ORDINALITY AS v(id, n) WHERE t.id = v.id`,
      [order],
    );
  }

  private async parties(
    user: AuthUser,
    customerId: string | null,
    projectId: string | null,
  ): Promise<{ customerId: string | null; projectId: string | null }> {
    if (projectId) {
      if (!(await this.access.can(user, projectId, 'projects.read'))) {
        throw fieldError('projectId', 'notFound', 'Project not found.');
      }
      const [p] = await this.query<{ customer_id: string }[]>(
        `SELECT customer_id FROM projects WHERE id = $1`,
        [projectId],
      );
      if (customerId && p?.customer_id !== customerId) {
        throw fieldError(
          'projectId',
          'customerMismatch',
          'The project belongs to another customer.',
        );
      }
      return { customerId: p?.customer_id ?? customerId, projectId };
    }
    if (customerId) {
      const [c] = await this.query<unknown[]>(
        `SELECT 1 FROM customers WHERE id = $1 AND deleted_at IS NULL`,
        [customerId],
      );
      if (!c) throw fieldError('customerId', 'notFound', 'Customer not found.');
    }
    return { customerId, projectId: null };
  }

  private async vatRate(id: string | null): Promise<{ id: string | null; percent: string }> {
    const [row] = await this.query<{ id: string; percent: string }[]>(
      id
        ? `SELECT id, rate_percent::text AS percent FROM vat_rates WHERE id = $1`
        : `SELECT v.id, v.rate_percent::text AS percent
             FROM company_profile c JOIN vat_rates v ON v.id = c.default_vat_rate_id WHERE c.id = 1`,
      id ? [id] : [],
    );
    if (!row) {
      if (id) throw fieldError('vatRateId', 'notFound', 'VAT rate not found.');
      return { id: null, percent: '27' };
    }
    return row;
  }

  private async unitCode(unitId: string): Promise<string> {
    const [u] = await this.query<{ code: string }[]>(`SELECT code FROM units WHERE id = $1`, [
      unitId,
    ]);
    if (!u) throw fieldError('unitId', 'notFound', 'Unit not found.');
    return u.code;
  }

  private async assertSection(revisionId: string, sectionId: string): Promise<void> {
    const [s] = await this.query<unknown[]>(
      `SELECT 1 FROM ce_sections WHERE id = $1 AND revision_id = $2`,
      [sectionId, revisionId],
    );
    if (!s) throw fieldError('sectionId', 'notFound', 'Section not found.');
  }

  private async assertWorkCategory(id: string | null): Promise<void> {
    if (!id) return;
    const [w] = await this.query<unknown[]>(`SELECT 1 FROM work_categories WHERE id = $1`, [id]);
    if (!w) throw fieldError('workCategoryId', 'notFound', 'Work category not found.');
  }
}
