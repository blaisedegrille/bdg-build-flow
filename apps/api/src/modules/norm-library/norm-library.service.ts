import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  EquipmentRateCard,
  LaborCategory,
  LaborRate,
  ListResponse,
  RateBasis,
  UsageMode,
  WorkCategory,
  WorkItemTemplate,
  WorkItemTemplateSummary,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams, clean, containsPattern, searchCondition } from '../../common/database/sql.js';
import {
  BusinessRuleProblem,
  ConflictProblem,
  StaleVersionProblem,
  ValidationProblem,
} from '../../common/errors/problem.exception.js';
import { pageOffset, parseSort, toListResponse } from '../../common/pagination/pagination.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService, diffChanges } from '../activity-log/activity-log.service.js';
import type {
  AddLaborRateDto,
  SaveEquipmentRateCardDto,
  SaveLaborCategoryDto,
  SaveWorkCategoryDto,
  SaveWorkItemTemplateDto,
  TemplateQueryDto,
} from './norm-library.dto.js';

const TODAY = `(now() AT TIME ZONE 'Europe/Budapest')::date`;

const taken = (field: string, what: string): ConflictProblem =>
  new ConflictProblem(`This ${what} is already used.`, [
    { field, code: 'taken', message: 'Already used.' },
  ]);

/** Reports the first duplicate id in a list of template lines as a field error. */
function assertUnique(ids: string[], field: string): void {
  const seen = new Set<string>();
  ids.forEach((id, i) => {
    if (seen.has(id)) {
      throw new ValidationProblem([
        { field: `${field}.${i}`, code: 'duplicate', message: 'Listed twice.' },
      ]);
    }
    seen.add(id);
  });
}

/**
 * Norm library (docs/architecture.md 4.7): labor categories with dated hourly rates,
 * equipment rate cards, work categories and work item templates with material, labor and
 * equipment norms. Estimates copy from here when a template is used; they never link live.
 */
@Injectable()
export class NormLibraryService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  // Labor categories and rates --------------------------------------------------------------

  async laborCategories(showRates: boolean): Promise<LaborCategory[]> {
    const categories = await this.query<Omit<LaborCategory, 'rates' | 'currentRate'>[]>(
      `SELECT id, code, name, description, is_active AS "isActive", version
         FROM labor_categories ORDER BY is_active DESC, name`,
    );
    const rates = showRates
      ? await this.query<(LaborRate & { categoryId: string; current: boolean })[]>(
          `SELECT r.id, r.labor_category_id AS "categoryId", r.hourly_rate::text AS "hourlyRate", r.currency,
                  to_char(r.valid_from, 'YYYY-MM-DD') AS "validFrom", r.note, r.created_at AS "createdAt",
                  r.valid_from = (SELECT max(x.valid_from) FROM labor_rates x
                                   WHERE x.labor_category_id = r.labor_category_id AND x.valid_from <= ${TODAY}) AS current
             FROM labor_rates r ORDER BY r.valid_from DESC`,
        )
      : [];
    return categories.map((c) => {
      const own = rates.filter((r) => r.categoryId === c.id);
      return {
        ...c,
        currentRate: own.find((r) => r.current)?.hourlyRate ?? null,
        rates: own.map(({ categoryId: _c, current: _x, createdAt, ...r }) => ({
          ...r,
          createdAt: new Date(createdAt).toISOString(),
        })),
      };
    });
  }

  private async laborCategory(id: string): Promise<LaborCategory> {
    const found = (await this.laborCategories(true)).find((c) => c.id === id);
    if (!found) throw new NotFoundException('Labor category not found.');
    return found;
  }

  @Transactional()
  async saveLaborCategory(id: string | null, dto: SaveLaborCategoryDto): Promise<LaborCategory> {
    const code = dto.code.trim();
    const [clash] = await this.query<unknown[]>(
      'SELECT 1 FROM labor_categories WHERE lower(code) = lower($1) AND ($2::uuid IS NULL OR id <> $2)',
      [code, id],
    );
    if (clash) throw taken('code', 'code');
    const userId = this.context.userId;
    if (id) {
      await this.lockVersion('labor_categories', id, dto.version);
      await this.query(
        `UPDATE labor_categories SET code = $2, name = $3, description = $4, is_active = coalesce($5, is_active),
                updated_by = $6, version = version + 1 WHERE id = $1`,
        [id, code, dto.name.trim(), clean(dto.description) ?? null, dto.isActive ?? null, userId],
      );
    } else {
      const [row] = await this.query<{ id: string }[]>(
        `INSERT INTO labor_categories (code, name, description, is_active, created_by, updated_by)
         VALUES ($1, $2, $3, coalesce($4, true), $5, $5) RETURNING id`,
        [code, dto.name.trim(), clean(dto.description) ?? null, dto.isActive ?? null, userId],
      );
      id = row!.id;
    }
    return this.laborCategory(id);
  }

  @Transactional()
  async addLaborRate(categoryId: string, dto: AddLaborRateDto): Promise<LaborCategory> {
    const category = await this.laborCategory(categoryId);
    if (category.rates.some((r) => r.validFrom === dto.validFrom)) {
      throw new ConflictProblem('A rate already starts on this day.', [
        { field: 'validFrom', code: 'taken', message: 'A rate already starts on this day.' },
      ]);
    }
    await this.query(
      `INSERT INTO labor_rates (labor_category_id, hourly_rate, valid_from, note, created_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [categoryId, dto.hourlyRate, dto.validFrom, clean(dto.note) ?? null, this.context.userId],
    );
    await this.activity.record({
      action: 'labor_rate.added',
      entityType: 'labor_category',
      entityId: categoryId,
      summary: `Óradíj rögzítve: ${category.name}`,
      changes: { hourlyRate: { from: category.currentRate, to: dto.hourlyRate } },
    });
    return this.laborCategory(categoryId);
  }

  @Transactional()
  async removeLaborRate(categoryId: string, rateId: string): Promise<LaborCategory> {
    const rows = await this.query<unknown[]>(
      'DELETE FROM labor_rates WHERE id = $1 AND labor_category_id = $2 RETURNING id',
      [rateId, categoryId],
    );
    if (!rows.length) throw new NotFoundException('Rate not found.');
    return this.laborCategory(categoryId);
  }

  // Equipment rate cards --------------------------------------------------------------------

  async rateCards(showRates: boolean): Promise<EquipmentRateCard[]> {
    const rows = await this.query<EquipmentRateCard[]>(
      `SELECT id, code, name, rate_basis AS "rateBasis", rate::text, currency,
              to_char(valid_from, 'YYYY-MM-DD') AS "validFrom", notes, is_active AS "isActive", version
         FROM equipment_rate_cards ORDER BY is_active DESC, name`,
    );
    return showRates ? rows : rows.map((r) => ({ ...r, rate: null }));
  }

  @Transactional()
  async saveRateCard(id: string | null, dto: SaveEquipmentRateCardDto): Promise<EquipmentRateCard> {
    const code = dto.code.trim();
    const [clash] = await this.query<unknown[]>(
      'SELECT 1 FROM equipment_rate_cards WHERE lower(code) = lower($1) AND ($2::uuid IS NULL OR id <> $2)',
      [code, id],
    );
    if (clash) throw taken('code', 'code');
    const values = [
      code,
      dto.name.trim(),
      dto.rateBasis,
      dto.rate,
      dto.validFrom ?? null,
      clean(dto.notes) ?? null,
      dto.isActive ?? null,
      this.context.userId,
    ];
    if (id) {
      const before = (await this.rateCards(true)).find((c) => c.id === id);
      await this.lockVersion('equipment_rate_cards', id, dto.version);
      await this.query(
        `UPDATE equipment_rate_cards SET code = $1, name = $2, rate_basis = $3, rate = $4,
                valid_from = coalesce($5, valid_from), notes = $6, is_active = coalesce($7, is_active),
                updated_by = $8, version = version + 1 WHERE id = $9`,
        [...values, id],
      );
      const after = (await this.rateCards(true)).find((c) => c.id === id)!;
      await this.activity.record({
        action: 'rate_card.updated',
        entityType: 'equipment_rate_card',
        entityId: id,
        summary: `Gépdíj módosítva: ${after.name}`,
        changes: diffChanges(
          {
            name: before?.name,
            rateBasis: before?.rateBasis,
            rate: before?.rate,
            isActive: before?.isActive,
          },
          {
            name: after.name,
            rateBasis: after.rateBasis,
            rate: after.rate,
            isActive: after.isActive,
          },
        ),
      });
      return after;
    }
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO equipment_rate_cards (code, name, rate_basis, rate, valid_from, notes, is_active, created_by, updated_by)
       VALUES ($1, $2, $3, $4, coalesce($5::date, ${TODAY}), $6, coalesce($7, true), $8, $8) RETURNING id`,
      values,
    );
    return (await this.rateCards(true)).find((c) => c.id === row!.id)!;
  }

  // Work categories -------------------------------------------------------------------------

  async workCategories(): Promise<WorkCategory[]> {
    return this.query<WorkCategory[]>(
      `SELECT c.id, c.parent_id AS "parentId", c.code, c.name, c.sort_order AS "sortOrder",
              c.is_active AS "isActive", c.version,
              (SELECT count(*)::int FROM work_item_templates t WHERE t.work_category_id = c.id) AS "templateCount"
         FROM work_categories c ORDER BY c.sort_order, c.code`,
    );
  }

  @Transactional()
  async saveWorkCategory(id: string | null, dto: SaveWorkCategoryDto): Promise<WorkCategory> {
    const parentId = dto.parentId ?? null;
    if (parentId) {
      const [row] = await this.query<{ found: boolean; cycle: boolean }[]>(
        `WITH RECURSIVE up AS (
           SELECT id, parent_id FROM work_categories WHERE id = $1
           UNION ALL
           SELECT c.id, c.parent_id FROM work_categories c JOIN up ON c.id = up.parent_id
         ) SELECT count(*) > 0 AS found, coalesce(bool_or(id = $2), false) AS cycle FROM up`,
        [parentId, id],
      );
      if (!row?.found) {
        throw new ValidationProblem([
          { field: 'parentId', code: 'notFound', message: 'Parent category not found.' },
        ]);
      }
      if (id && row.cycle) {
        throw new ValidationProblem([
          { field: 'parentId', code: 'cycle', message: 'A category cannot be inside itself.' },
        ]);
      }
    }
    const code = dto.code.trim();
    const [clash] = await this.query<unknown[]>(
      `SELECT 1 FROM work_categories WHERE parent_id IS NOT DISTINCT FROM $1 AND lower(code) = lower($2)
          AND ($3::uuid IS NULL OR id <> $3)`,
      [parentId, code, id],
    );
    if (clash) throw taken('code', 'code');
    const values = [
      parentId,
      code,
      dto.name.trim(),
      dto.sortOrder ?? null,
      dto.isActive ?? null,
      this.context.userId,
    ];
    if (id) {
      await this.lockVersion('work_categories', id, dto.version);
      await this.query(
        `UPDATE work_categories SET parent_id = $1, code = $2, name = $3, sort_order = coalesce($4, sort_order),
                is_active = coalesce($5, is_active), updated_by = $6, version = version + 1 WHERE id = $7`,
        [...values, id],
      );
    } else {
      const [row] = await this.query<{ id: string }[]>(
        `INSERT INTO work_categories (parent_id, code, name, sort_order, is_active, created_by, updated_by)
         VALUES ($1, $2, $3, coalesce($4, 100), coalesce($5, true), $6, $6) RETURNING id`,
        values,
      );
      id = row!.id;
    }
    return (await this.workCategories()).find((c) => c.id === id)!;
  }

  @Transactional()
  async removeWorkCategory(id: string): Promise<void> {
    const [row] = await this.query<{ used: boolean }[]>(
      `SELECT EXISTS (SELECT 1 FROM work_item_templates WHERE work_category_id = c.id)
           OR EXISTS (SELECT 1 FROM work_categories WHERE parent_id = c.id) AS used
         FROM work_categories c WHERE c.id = $1 FOR UPDATE`,
      [id],
    );
    if (!row) throw new NotFoundException('Work category not found.');
    if (row.used) {
      throw new BusinessRuleProblem(
        'The category has templates or subcategories. Deactivate it instead.',
        [{ field: 'id', code: 'inUse', message: 'The category is in use.' }],
      );
    }
    await this.query('DELETE FROM work_categories WHERE id = $1', [id]);
  }

  // Work item templates ---------------------------------------------------------------------

  async templates(q: TemplateQueryDto): Promise<ListResponse<WorkItemTemplateSummary>> {
    const params = new SqlParams();
    const where = ['TRUE'];
    if (q.active) where.push(`t.is_active = ${params.add(q.active === 'true')}`);
    if (q.workCategoryId) {
      where.push(`t.work_category_id IN (
        WITH RECURSIVE down AS (
          SELECT id FROM work_categories WHERE id = ${params.add(q.workCategoryId)}
          UNION ALL
          SELECT c.id FROM work_categories c JOIN down ON c.parent_id = down.id
        ) SELECT id FROM down)`);
    }
    if (q.search?.trim()) {
      const term = q.search.trim();
      where.push(
        `(${searchCondition('t.name', term, params)} OR t.code ILIKE ${params.add(containsPattern(term))})`,
      );
    }
    const order = parseSort(q.sort, { code: 't.code', name: 't.name' }, [
      { column: 't.code', direction: 'ASC' },
    ])
      .map((s) => `${s.column} ${s.direction}`)
      .join(', ');
    const rows = await this.query<
      {
        id: string;
        code: string;
        name: string;
        wc_id: string | null;
        wc_code: string | null;
        wc_name: string | null;
        unit_id: string;
        unit_code: string;
        material_count: number;
        labor_hours: string;
        is_active: boolean;
        total: string;
      }[]
    >(
      `SELECT t.id, t.code, t.name, wc.id AS wc_id, wc.code AS wc_code, wc.name AS wc_name,
              t.unit_id, u.code AS unit_code, t.is_active, count(*) OVER () AS total,
              (SELECT count(*)::int FROM work_item_template_materials m WHERE m.template_id = t.id) AS material_count,
              (SELECT coalesce(sum(l.norm_hours), 0)::text FROM work_item_template_labor l WHERE l.template_id = t.id) AS labor_hours
         FROM work_item_templates t
         JOIN units u ON u.id = t.unit_id
         LEFT JOIN work_categories wc ON wc.id = t.work_category_id
        WHERE ${where.join(' AND ')}
        ORDER BY ${order}, t.id
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    let total = rows[0] ? Number(rows[0].total) : 0;
    if (!rows[0] && q.page > 1) {
      const [c] = await this.query<{ count: string }[]>(
        `SELECT count(*) FROM work_item_templates t WHERE ${where.join(' AND ')}`,
        params.values.slice(0, -2),
      );
      total = Number(c?.count ?? 0);
    }
    return toListResponse(
      rows.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        workCategory: r.wc_id ? { id: r.wc_id, code: r.wc_code!, name: r.wc_name! } : null,
        unitId: r.unit_id,
        unitCode: r.unit_code,
        materialCount: r.material_count,
        laborHours: r.labor_hours,
        isActive: r.is_active,
      })),
      total,
      q,
    );
  }

  async template(id: string): Promise<WorkItemTemplate> {
    const [t] = await this.query<
      {
        id: string;
        code: string;
        name: string;
        description: string | null;
        wc_id: string | null;
        wc_code: string | null;
        wc_name: string | null;
        unit_id: string;
        unit_code: string;
        additional_unit_cost: string;
        notes: string | null;
        is_active: boolean;
        version: number;
      }[]
    >(
      `SELECT t.id, t.code, t.name, t.description, wc.id AS wc_id, wc.code AS wc_code, wc.name AS wc_name,
              t.unit_id, u.code AS unit_code, t.additional_unit_cost::text, t.notes, t.is_active, t.version
         FROM work_item_templates t
         JOIN units u ON u.id = t.unit_id
         LEFT JOIN work_categories wc ON wc.id = t.work_category_id
        WHERE t.id = $1`,
      [id],
    );
    if (!t) throw new NotFoundException('Template not found.');
    const materials = await this.query<WorkItemTemplate['materials']>(
      `SELECT x.id, x.material_id AS "materialId", m.sku, m.name, u.code AS "unitCode",
              x.norm_qty::text AS "normQty", x.waste_pct::text AS "wastePct",
              m.current_purchase_price::text AS "currentPrice"
         FROM work_item_template_materials x
         JOIN materials m ON m.id = x.material_id
         JOIN units u ON u.id = m.unit_id
        WHERE x.template_id = $1 ORDER BY x.sort_order`,
      [id],
    );
    const labor = await this.query<WorkItemTemplate['labor']>(
      `SELECT x.id, x.labor_category_id AS "laborCategoryId", c.code, c.name, x.norm_hours::text AS "normHours"
         FROM work_item_template_labor x JOIN labor_categories c ON c.id = x.labor_category_id
        WHERE x.template_id = $1 ORDER BY x.sort_order`,
      [id],
    );
    const equipment = await this.query<
      {
        id: string;
        rateCardId: string;
        code: string;
        name: string;
        rateBasis: RateBasis;
        usageMode: UsageMode;
        usageNorm: string;
      }[]
    >(
      `SELECT x.id, x.rate_card_id AS "rateCardId", c.code, c.name, c.rate_basis AS "rateBasis",
              x.usage_mode AS "usageMode", x.usage_norm::text AS "usageNorm"
         FROM work_item_template_equipment x JOIN equipment_rate_cards c ON c.id = x.rate_card_id
        WHERE x.template_id = $1 ORDER BY x.sort_order`,
      [id],
    );
    const [hours] = await this.query<{ h: string }[]>(
      'SELECT coalesce(sum(norm_hours), 0)::text AS h FROM work_item_template_labor WHERE template_id = $1',
      [id],
    );
    return {
      id: t.id,
      code: t.code,
      name: t.name,
      description: t.description,
      workCategory: t.wc_id ? { id: t.wc_id, code: t.wc_code!, name: t.wc_name! } : null,
      unitId: t.unit_id,
      unitCode: t.unit_code,
      additionalUnitCost: t.additional_unit_cost,
      notes: t.notes,
      isActive: t.is_active,
      materialCount: materials.length,
      laborHours: hours!.h,
      materials,
      labor,
      equipment,
      version: t.version,
    };
  }

  @Transactional()
  async saveTemplate(id: string | null, dto: SaveWorkItemTemplateDto): Promise<WorkItemTemplate> {
    const code = dto.code.trim();
    const [clash] = await this.query<unknown[]>(
      'SELECT 1 FROM work_item_templates WHERE lower(code) = lower($1) AND ($2::uuid IS NULL OR id <> $2)',
      [code, id],
    );
    if (clash) throw taken('code', 'code');
    await this.assertTemplateReferences(dto);
    const before = id ? await this.template(id) : null;
    const values = [
      code,
      dto.name.trim(),
      clean(dto.description) ?? null,
      dto.workCategoryId ?? null,
      dto.unitId,
      dto.additionalUnitCost ?? '0',
      clean(dto.notes) ?? null,
      dto.isActive ?? null,
      this.context.userId,
    ];
    if (id) {
      await this.lockVersion('work_item_templates', id, dto.version);
      await this.query(
        `UPDATE work_item_templates SET code = $1, name = $2, description = $3, work_category_id = $4,
                unit_id = $5, additional_unit_cost = $6, notes = $7, is_active = coalesce($8, is_active),
                updated_by = $9, version = version + 1 WHERE id = $10`,
        [...values, id],
      );
      for (const table of ['materials', 'labor', 'equipment']) {
        await this.query(`DELETE FROM work_item_template_${table} WHERE template_id = $1`, [id]);
      }
    } else {
      const [row] = await this.query<{ id: string }[]>(
        `INSERT INTO work_item_templates (code, name, description, work_category_id, unit_id,
                additional_unit_cost, notes, is_active, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, coalesce($8, true), $9, $9) RETURNING id`,
        values,
      );
      id = row!.id;
    }
    for (const [i, m] of dto.materials.entries()) {
      await this.query(
        `INSERT INTO work_item_template_materials (template_id, material_id, norm_qty, waste_pct, sort_order)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, m.materialId, m.normQty, m.wastePct ?? '0', i],
      );
    }
    for (const [i, l] of dto.labor.entries()) {
      await this.query(
        `INSERT INTO work_item_template_labor (template_id, labor_category_id, norm_hours, sort_order)
         VALUES ($1, $2, $3, $4)`,
        [id, l.laborCategoryId, l.normHours, i],
      );
    }
    for (const [i, e] of dto.equipment.entries()) {
      await this.query(
        `INSERT INTO work_item_template_equipment (template_id, rate_card_id, usage_mode, usage_norm, sort_order)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, e.rateCardId, e.usageMode ?? 'per_unit', e.usageNorm, i],
      );
    }
    const after = await this.template(id);
    const snapshot = (t: WorkItemTemplate): Record<string, unknown> => ({
      code: t.code,
      name: t.name,
      unit: t.unitCode,
      workCategory: t.workCategory?.code ?? null,
      additionalUnitCost: t.additionalUnitCost,
      isActive: t.isActive,
      materials: t.materials.map((m) => `${m.sku} ${m.normQty}`),
      labor: t.labor.map((l) => `${l.code} ${l.normHours}`),
      equipment: t.equipment.map((e) => `${e.code} ${e.usageNorm}`),
    });
    await this.activity.record({
      action: before ? 'work_item_template.updated' : 'work_item_template.created',
      entityType: 'work_item_template',
      entityId: id,
      summary: `${before ? 'Normatétel módosítva' : 'Új normatétel'}: ${after.code} ${after.name}`,
      changes: before ? diffChanges(snapshot(before), snapshot(after)) : undefined,
    });
    return after;
  }

  @Transactional()
  async removeTemplate(id: string): Promise<void> {
    const t = await this.template(id);
    await this.query('DELETE FROM work_item_templates WHERE id = $1', [id]);
    await this.activity.record({
      action: 'work_item_template.deleted',
      entityType: 'work_item_template',
      entityId: id,
      summary: `Normatétel törölve: ${t.code} ${t.name}`,
    });
  }

  private async assertTemplateReferences(dto: SaveWorkItemTemplateDto): Promise<void> {
    assertUnique(
      dto.materials.map((m) => m.materialId),
      'materials',
    );
    assertUnique(
      dto.labor.map((l) => l.laborCategoryId),
      'labor',
    );
    assertUnique(
      dto.equipment.map((e) => e.rateCardId),
      'equipment',
    );
    const [unit] = await this.query<unknown[]>('SELECT 1 FROM units WHERE id = $1 AND is_active', [
      dto.unitId,
    ]);
    if (!unit)
      throw new ValidationProblem([
        { field: 'unitId', code: 'notFound', message: 'Unknown or inactive unit.' },
      ]);
    if (dto.workCategoryId) {
      const [wc] = await this.query<unknown[]>('SELECT 1 FROM work_categories WHERE id = $1', [
        dto.workCategoryId,
      ]);
      if (!wc)
        throw new ValidationProblem([
          { field: 'workCategoryId', code: 'notFound', message: 'Unknown work category.' },
        ]);
    }
    const check = async (table: string, ids: string[], field: string): Promise<void> => {
      if (!ids.length) return;
      const found = new Set(
        (
          await this.query<{ id: string }[]>(`SELECT id FROM ${table} WHERE id = ANY($1::uuid[])`, [
            ids,
          ])
        ).map((r) => r.id),
      );
      const missing = ids.findIndex((x) => !found.has(x));
      if (missing >= 0) {
        throw new ValidationProblem([
          { field: `${field}.${missing}`, code: 'notFound', message: 'Not found.' },
        ]);
      }
    };
    await check(
      'materials',
      dto.materials.map((m) => m.materialId),
      'materials',
    );
    await check(
      'labor_categories',
      dto.labor.map((l) => l.laborCategoryId),
      'labor',
    );
    await check(
      'equipment_rate_cards',
      dto.equipment.map((e) => e.rateCardId),
      'equipment',
    );
  }

  private async lockVersion(table: string, id: string, version: number | undefined): Promise<void> {
    const [row] = await this.query<{ version: number }[]>(
      `SELECT version FROM ${table} WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!row) throw new NotFoundException('Record not found.');
    if (version === undefined) {
      throw new ValidationProblem([
        { field: 'version', code: 'required', message: 'version is required when updating.' },
      ]);
    }
    if (row.version !== version) throw new StaleVersionProblem();
  }
}
