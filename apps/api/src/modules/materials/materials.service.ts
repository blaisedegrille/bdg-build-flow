import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  ListResponse,
  Material,
  MaterialCategory,
  MaterialPrice,
  MaterialSummary,
  PriceSource,
  PriceType,
  SupplierMaterial,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams, clean, containsPattern, searchCondition } from '../../common/database/sql.js';
import { dec } from '../../common/decimal/decimal.js';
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
  CreateMaterialDto,
  MaterialQueryDto,
  RecordMaterialPriceDto,
  SaveMaterialCategoryDto,
  SupplierMaterialDto,
  UpdateMaterialDto,
} from './materials.dto.js';

interface MaterialRow {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  category_id: string | null;
  category_name: string | null;
  unit_id: string;
  unit_code: string;
  is_stock_tracked: boolean;
  default_supplier_id: string | null;
  default_supplier_name: string | null;
  current_purchase_price: string | null;
  default_selling_price: string | null;
  currency: string;
  min_stock_level: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
  version: number;
}

const MATERIAL_SELECT = `
  SELECT m.id, m.sku, m.name, m.description, m.category_id, mc.name AS category_name,
         m.unit_id, u.code AS unit_code, m.is_stock_tracked,
         m.default_supplier_id, s.name AS default_supplier_name,
         m.current_purchase_price::text, m.default_selling_price::text, m.currency,
         m.min_stock_level::text, m.notes, m.is_active, m.created_at, m.updated_at, m.version
    FROM materials m
    JOIN units u ON u.id = m.unit_id
    LEFT JOIN material_categories mc ON mc.id = m.category_id
    LEFT JOIN suppliers s ON s.id = m.default_supplier_id`;

/** Sort columns of the wrapped list query (`x` = MATERIAL_SELECT). */
const SORTABLE = {
  name: 'x.name',
  sku: 'x.sku',
  purchasePrice: 'x.current_purchase_price::numeric',
  category: 'x.category_name',
} as const;

function toSummary(r: MaterialRow): MaterialSummary {
  return {
    id: r.id,
    sku: r.sku,
    name: r.name,
    category: r.category_id ? { id: r.category_id, name: r.category_name! } : null,
    unitId: r.unit_id,
    unitCode: r.unit_code,
    currentPurchasePrice: r.current_purchase_price,
    defaultSellingPrice: r.default_selling_price,
    currency: r.currency,
    defaultSupplier: r.default_supplier_id
      ? { id: r.default_supplier_id, name: r.default_supplier_name! }
      : null,
    isStockTracked: r.is_stock_tracked,
    isActive: r.is_active,
  };
}

/** Same decimal value, whatever the formatting ("1500" = "1500.0000"). */
const sameDecimal = (a: string | null, b: string | null): boolean =>
  a === null || b === null ? a === b : dec(a).equals(dec(b));

/**
 * Material catalogue (docs/architecture.md 4.8). Prices are an append-only history;
 * `materials.current_purchase_price` and `default_selling_price` cache the latest price
 * without a supplier. Price rows are never future-dated, so the cache is always current.
 */
@Injectable()
export class MaterialsService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  // Categories ----------------------------------------------------------------------------

  async categories(): Promise<MaterialCategory[]> {
    return this.query<MaterialCategory[]>(
      `SELECT c.id, c.parent_id AS "parentId", c.name, c.sort_order AS "sortOrder", c.version,
              (SELECT count(*)::int FROM materials m WHERE m.category_id = c.id) AS "materialCount"
         FROM material_categories c
        ORDER BY c.sort_order, c.name`,
    );
  }

  @Transactional()
  async saveCategory(id: string | null, dto: SaveMaterialCategoryDto): Promise<MaterialCategory> {
    const parentId = dto.parentId ?? null;
    if (parentId) await this.assertCategoryParent(id, parentId);
    const name = dto.name.trim();
    const [clash] = await this.query<unknown[]>(
      `SELECT 1 FROM material_categories
        WHERE parent_id IS NOT DISTINCT FROM $1 AND lower(name) = lower($2) AND ($3::uuid IS NULL OR id <> $3)`,
      [parentId, name, id],
    );
    if (clash) {
      throw new ConflictProblem('A category with this name already exists here.', [
        { field: 'name', code: 'taken', message: 'Name already used.' },
      ]);
    }
    if (id) {
      const [row] = await this.query<{ version: number }[]>(
        'SELECT version FROM material_categories WHERE id = $1 FOR UPDATE',
        [id],
      );
      if (!row) throw new NotFoundException('Category not found.');
      if (dto.version !== undefined && row.version !== dto.version) throw new StaleVersionProblem();
      await this.query(
        `UPDATE material_categories SET parent_id = $2, name = $3, sort_order = coalesce($4, sort_order),
                updated_by = $5, version = version + 1 WHERE id = $1`,
        [id, parentId, name, dto.sortOrder ?? null, this.context.userId],
      );
    } else {
      const [row] = await this.query<{ id: string }[]>(
        `INSERT INTO material_categories (parent_id, name, sort_order, created_by, updated_by)
         VALUES ($1, $2, coalesce($3, 100), $4, $4) RETURNING id`,
        [parentId, name, dto.sortOrder ?? null, this.context.userId],
      );
      id = row!.id;
    }
    const category = (await this.categories()).find((c) => c.id === id)!;
    return category;
  }

  @Transactional()
  async removeCategory(id: string): Promise<void> {
    const [row] = await this.query<{ used: boolean }[]>(
      `SELECT EXISTS (SELECT 1 FROM materials WHERE category_id = c.id)
           OR EXISTS (SELECT 1 FROM material_categories WHERE parent_id = c.id) AS used
         FROM material_categories c WHERE c.id = $1 FOR UPDATE`,
      [id],
    );
    if (!row) throw new NotFoundException('Category not found.');
    if (row.used) {
      throw new BusinessRuleProblem('The category has materials or subcategories.', [
        { field: 'id', code: 'inUse', message: 'The category is in use.' },
      ]);
    }
    await this.query('DELETE FROM material_categories WHERE id = $1', [id]);
  }

  /** The parent must exist and must not be the category itself or one of its descendants. */
  private async assertCategoryParent(id: string | null, parentId: string): Promise<void> {
    const [row] = await this.query<{ found: boolean; cycle: boolean }[]>(
      `WITH RECURSIVE up AS (
         SELECT id, parent_id FROM material_categories WHERE id = $1
         UNION ALL
         SELECT c.id, c.parent_id FROM material_categories c JOIN up ON c.id = up.parent_id
       )
       SELECT count(*) > 0 AS found, coalesce(bool_or(id = $2), false) AS cycle FROM up`,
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

  // Materials -----------------------------------------------------------------------------

  async list(q: MaterialQueryDto): Promise<ListResponse<MaterialSummary>> {
    const params = new SqlParams();
    const where: string[] = ['TRUE'];
    if (q.active) where.push(`m.is_active = ${params.add(q.active === 'true')}`);
    if (q.categoryId) {
      // The category and everything below it.
      where.push(`m.category_id IN (
        WITH RECURSIVE down AS (
          SELECT id FROM material_categories WHERE id = ${params.add(q.categoryId)}
          UNION ALL
          SELECT c.id FROM material_categories c JOIN down ON c.parent_id = down.id
        ) SELECT id FROM down)`);
    }
    if (q.supplierId) {
      where.push(
        `EXISTS (SELECT 1 FROM supplier_materials sm WHERE sm.material_id = m.id AND sm.supplier_id = ${params.add(q.supplierId)})`,
      );
    }
    if (q.search?.trim()) {
      const term = q.search.trim();
      where.push(
        `(${searchCondition('m.name', term, params)} OR m.sku ILIKE ${params.add(containsPattern(term))})`,
      );
    }
    const order = parseSort(q.sort, SORTABLE, [{ column: 'x.name', direction: 'ASC' }])
      .map((t) => `${t.column} ${t.direction} NULLS LAST`)
      .join(', ');
    const rows = await this.query<(MaterialRow & { total: string })[]>(
      `SELECT x.*, count(*) OVER () AS total FROM (${MATERIAL_SELECT} WHERE ${where.join(' AND ')}) x
        ORDER BY ${order}, x.id
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    let total = rows[0] ? Number(rows[0].total) : 0;
    if (!rows[0] && q.page > 1) {
      const [c] = await this.query<{ count: string }[]>(
        `SELECT count(*) FROM materials m WHERE ${where.join(' AND ')}`,
        params.values.slice(0, -2),
      );
      total = Number(c?.count ?? 0);
    }
    return toListResponse(rows.map(toSummary), total, q);
  }

  async get(id: string): Promise<Material> {
    const [r] = await this.query<MaterialRow[]>(`${MATERIAL_SELECT} WHERE m.id = $1`, [id]);
    if (!r) throw new NotFoundException('Material not found.');
    const suppliers = await this.query<
      {
        id: string;
        supplier_id: string;
        supplier_name: string;
        supplier_sku: string | null;
        pack_size: string | null;
        lead_time_days: number | null;
        is_preferred: boolean;
        last_price: string | null;
        last_price_at: Date | null;
      }[]
    >(
      `SELECT sm.id, sm.supplier_id, s.name AS supplier_name, sm.supplier_sku, sm.pack_size::text,
              sm.lead_time_days, sm.is_preferred, lp.unit_price::text AS last_price, lp.valid_from AS last_price_at
         FROM supplier_materials sm
         JOIN suppliers s ON s.id = sm.supplier_id
         LEFT JOIN LATERAL (
           SELECT unit_price, valid_from FROM material_prices mp
            WHERE mp.material_id = sm.material_id AND mp.supplier_id = sm.supplier_id AND mp.price_type = 'purchase'
            ORDER BY mp.valid_from DESC, mp.id DESC LIMIT 1) lp ON TRUE
        WHERE sm.material_id = $1
        ORDER BY sm.is_preferred DESC, s.name`,
      [id],
    );
    return {
      ...toSummary(r),
      description: r.description,
      minStockLevel: r.min_stock_level,
      notes: r.notes,
      suppliers: suppliers.map((s): SupplierMaterial => ({
        id: s.id,
        supplier: { id: s.supplier_id, name: s.supplier_name },
        supplierSku: s.supplier_sku,
        packSize: s.pack_size,
        leadTimeDays: s.lead_time_days,
        isPreferred: s.is_preferred,
        lastPrice: s.last_price,
        lastPriceAt: s.last_price_at?.toISOString() ?? null,
      })),
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
      version: r.version,
    };
  }

  @Transactional()
  async create(dto: CreateMaterialDto): Promise<Material> {
    const sku = dto.sku.trim();
    await this.assertSkuFree(sku, null);
    await this.assertReferences(dto);
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO materials (sku, name, description, category_id, unit_id, is_stock_tracked,
                              default_supplier_id, min_stock_level, notes, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING id`,
      [
        sku,
        dto.name.trim(),
        clean(dto.description) ?? null,
        dto.categoryId ?? null,
        dto.unitId,
        dto.isStockTracked ?? true,
        dto.defaultSupplierId ?? null,
        dto.minStockLevel ?? null,
        clean(dto.notes) ?? null,
        this.context.userId,
      ],
    );
    const id = row!.id;
    if (dto.defaultSupplierId) await this.linkSupplier(id, dto.defaultSupplierId, {});
    if (dto.purchasePrice)
      await this.insertPrice(id, 'purchase', null, dto.purchasePrice, null, 'manual', null);
    if (dto.sellingPrice)
      await this.insertPrice(id, 'selling', null, dto.sellingPrice, null, 'manual', null);
    await this.refreshPriceCache(id);
    const material = await this.get(id);
    await this.activity.record({
      action: 'material.created',
      entityType: 'material',
      entityId: id,
      summary: `Új anyag: ${material.sku} ${material.name}`,
    });
    return material;
  }

  @Transactional()
  async update(id: string, dto: UpdateMaterialDto): Promise<Material> {
    const [locked] = await this.query<{ version: number }[]>(
      'SELECT version FROM materials WHERE id = $1 FOR UPDATE',
      [id],
    );
    if (!locked) throw new NotFoundException('Material not found.');
    if (locked.version !== dto.version) throw new StaleVersionProblem();
    const before = await this.get(id);
    if (dto.sku !== undefined) await this.assertSkuFree(dto.sku.trim(), id);
    await this.assertReferences(dto);

    const params = new SqlParams();
    const sets: string[] = [];
    const set = (column: string, value: unknown): void => {
      if (value !== undefined) sets.push(`${column} = ${params.add(value)}`);
    };
    set('sku', dto.sku?.trim());
    set('name', dto.name?.trim());
    set('description', clean(dto.description));
    set('category_id', dto.categoryId);
    set('unit_id', dto.unitId);
    set('is_stock_tracked', dto.isStockTracked);
    set('default_supplier_id', dto.defaultSupplierId);
    set('min_stock_level', dto.minStockLevel);
    set('notes', clean(dto.notes));
    set('is_active', dto.isActive);
    set('updated_by', this.context.userId);
    await this.query(
      `UPDATE materials SET ${sets.join(', ')}, version = version + 1 WHERE id = ${params.add(id)}`,
      params.values,
    );
    if (dto.defaultSupplierId) await this.linkSupplier(id, dto.defaultSupplierId, {});
    // A changed price in the form becomes a new history row; an unchanged one adds nothing.
    if (dto.purchasePrice && !sameDecimal(dto.purchasePrice, before.currentPurchasePrice)) {
      await this.insertPrice(id, 'purchase', null, dto.purchasePrice, null, 'manual', null);
    }
    if (dto.sellingPrice && !sameDecimal(dto.sellingPrice, before.defaultSellingPrice)) {
      await this.insertPrice(id, 'selling', null, dto.sellingPrice, null, 'manual', null);
    }
    await this.refreshPriceCache(id);

    const after = await this.get(id);
    const snapshot = (m: Material): Record<string, unknown> => ({
      sku: m.sku,
      name: m.name,
      description: m.description,
      category: m.category?.name ?? null,
      unit: m.unitCode,
      isStockTracked: m.isStockTracked,
      defaultSupplier: m.defaultSupplier?.name ?? null,
      currentPurchasePrice: m.currentPurchasePrice,
      defaultSellingPrice: m.defaultSellingPrice,
      minStockLevel: m.minStockLevel,
      notes: m.notes,
      isActive: m.isActive,
    });
    await this.activity.record({
      action: 'material.updated',
      entityType: 'material',
      entityId: id,
      summary: `Anyag módosítva: ${after.sku} ${after.name}`,
      changes: diffChanges(snapshot(before), snapshot(after)),
    });
    return after;
  }

  // Prices --------------------------------------------------------------------------------

  async prices(id: string): Promise<MaterialPrice[]> {
    await this.assertExists(id);
    const rows = await this.query<
      {
        id: string;
        price_type: PriceType;
        supplier_id: string | null;
        supplier_name: string | null;
        unit_price: string;
        currency: string;
        valid_from: Date;
        source: PriceSource;
        note: string | null;
        created_by: string | null;
        created_by_name: string | null;
        created_at: Date;
      }[]
    >(
      `SELECT mp.id, mp.price_type, mp.supplier_id, s.name AS supplier_name, mp.unit_price::text,
              mp.currency, mp.valid_from, mp.source, mp.note, mp.created_by,
              us.full_name AS created_by_name, mp.created_at
         FROM material_prices mp
         LEFT JOIN suppliers s ON s.id = mp.supplier_id
         LEFT JOIN users us ON us.id = mp.created_by
        WHERE mp.material_id = $1
        ORDER BY mp.valid_from DESC, mp.id DESC
        LIMIT 500`,
      [id],
    );
    return rows.map((r) => ({
      id: r.id,
      priceType: r.price_type,
      supplier: r.supplier_id ? { id: r.supplier_id, name: r.supplier_name! } : null,
      unitPrice: r.unit_price,
      currency: r.currency,
      validFrom: r.valid_from.toISOString(),
      source: r.source,
      note: r.note,
      createdBy: r.created_by ? { id: r.created_by, fullName: r.created_by_name ?? '' } : null,
      createdAt: r.created_at.toISOString(),
    }));
  }

  @Transactional()
  async recordPrice(id: string, dto: RecordMaterialPriceDto): Promise<Material> {
    const [m] = await this.query<{ sku: string; name: string }[]>(
      'SELECT sku, name FROM materials WHERE id = $1 FOR UPDATE',
      [id],
    );
    if (!m) throw new NotFoundException('Material not found.');
    const supplierId = dto.supplierId ?? null;
    if (supplierId && dto.priceType === 'selling') {
      throw new ValidationProblem([
        {
          field: 'supplierId',
          code: 'sellingNoSupplier',
          message: 'Selling prices have no supplier.',
        },
      ]);
    }
    if (supplierId) await this.assertSupplier(supplierId, 'supplierId');
    if (dto.validFrom) {
      const [check] = await this.query<{ future: boolean }[]>(
        "SELECT $1::timestamptz > now() + interval '1 minute' AS future",
        [dto.validFrom],
      );
      if (check?.future) {
        throw new ValidationProblem([
          { field: 'validFrom', code: 'future', message: 'Prices cannot start in the future.' },
        ]);
      }
    }
    await this.insertPrice(
      id,
      dto.priceType,
      supplierId,
      dto.unitPrice,
      dto.validFrom ?? null,
      'manual',
      clean(dto.note) ?? null,
    );
    if (supplierId) await this.linkSupplier(id, supplierId, {});
    await this.refreshPriceCache(id);
    await this.query('UPDATE materials SET version = version + 1, updated_by = $2 WHERE id = $1', [
      id,
      this.context.userId,
    ]);
    await this.activity.record({
      action: 'material.price_recorded',
      entityType: 'material',
      entityId: id,
      summary: `Ár rögzítve: ${m.sku} ${m.name}`,
      changes: {
        [dto.priceType === 'purchase' ? 'purchasePrice' : 'sellingPrice']: {
          from: null,
          to: dto.unitPrice,
        },
      },
    });
    return this.get(id);
  }

  /** Inserts a history row. `source` other than manual comes from receipts and expenses later. */
  async insertPrice(
    materialId: string,
    priceType: PriceType,
    supplierId: string | null,
    unitPrice: string,
    validFrom: string | null,
    source: PriceSource,
    note: string | null,
    sourceRefId: string | null = null,
  ): Promise<void> {
    await this.query(
      `INSERT INTO material_prices (material_id, supplier_id, price_type, unit_price, valid_from, source, source_ref_id, note, created_by)
       VALUES ($1, $2, $3, $4, coalesce($5::timestamptz, now()), $6, $7, $8, $9)`,
      [
        materialId,
        supplierId,
        priceType,
        unitPrice,
        validFrom,
        source,
        sourceRefId,
        note,
        this.context.userId,
      ],
    );
  }

  /** W5: a warehouse receipt becomes the latest purchase price (supplier-specific if given). */
  async recordReceiptPrice(
    materialId: string,
    supplierId: string | null,
    unitPrice: string,
    occurredAt: string,
    movementId: string,
  ): Promise<void> {
    await this.insertPrice(
      materialId,
      'purchase',
      supplierId,
      unitPrice,
      occurredAt,
      'receipt',
      null,
      movementId,
    );
    await this.refreshPriceCache(materialId);
  }

  private async refreshPriceCache(materialId: string): Promise<void> {
    await this.query(
      `UPDATE materials m SET
          current_purchase_price = coalesce((SELECT unit_price FROM material_prices
             WHERE material_id = m.id AND price_type = 'purchase' AND supplier_id IS NULL
             ORDER BY valid_from DESC, id DESC LIMIT 1), m.current_purchase_price),
          default_selling_price = coalesce((SELECT unit_price FROM material_prices
             WHERE material_id = m.id AND price_type = 'selling'
             ORDER BY valid_from DESC, id DESC LIMIT 1), m.default_selling_price)
        WHERE m.id = $1`,
      [materialId],
    );
  }

  // Supplier links ------------------------------------------------------------------------

  @Transactional()
  async saveSupplierLink(
    materialId: string,
    supplierId: string,
    dto: SupplierMaterialDto,
  ): Promise<Material> {
    await this.assertExists(materialId);
    await this.assertSupplier(supplierId, 'supplierId');
    await this.linkSupplier(materialId, supplierId, dto);
    return this.get(materialId);
  }

  @Transactional()
  async removeSupplierLink(materialId: string, supplierId: string): Promise<Material> {
    await this.assertExists(materialId);
    await this.query('DELETE FROM supplier_materials WHERE material_id = $1 AND supplier_id = $2', [
      materialId,
      supplierId,
    ]);
    await this.query(
      'UPDATE materials SET default_supplier_id = NULL, version = version + 1 WHERE id = $1 AND default_supplier_id = $2',
      [materialId, supplierId],
    );
    return this.get(materialId);
  }

  private async linkSupplier(
    materialId: string,
    supplierId: string,
    dto: SupplierMaterialDto,
  ): Promise<void> {
    if (dto.isPreferred) {
      await this.query(
        'UPDATE supplier_materials SET is_preferred = false WHERE material_id = $1 AND supplier_id <> $2',
        [materialId, supplierId],
      );
    }
    await this.query(
      `INSERT INTO supplier_materials (material_id, supplier_id, supplier_sku, pack_size, lead_time_days, is_preferred, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, coalesce($6, false), $7, $7)
       ON CONFLICT (supplier_id, material_id) DO UPDATE SET
         supplier_sku = CASE WHEN $8 THEN EXCLUDED.supplier_sku ELSE supplier_materials.supplier_sku END,
         pack_size = CASE WHEN $9 THEN EXCLUDED.pack_size ELSE supplier_materials.pack_size END,
         lead_time_days = CASE WHEN $10 THEN EXCLUDED.lead_time_days ELSE supplier_materials.lead_time_days END,
         is_preferred = coalesce($6, supplier_materials.is_preferred),
         updated_by = EXCLUDED.updated_by`,
      [
        materialId,
        supplierId,
        clean(dto.supplierSku) ?? null,
        dto.packSize ?? null,
        dto.leadTimeDays ?? null,
        dto.isPreferred ?? null,
        this.context.userId,
        dto.supplierSku !== undefined,
        dto.packSize !== undefined,
        dto.leadTimeDays !== undefined,
      ],
    );
  }

  // Checks --------------------------------------------------------------------------------

  async assertExists(id: string): Promise<void> {
    const [row] = await this.query<unknown[]>('SELECT 1 FROM materials WHERE id = $1', [id]);
    if (!row) throw new NotFoundException('Material not found.');
  }

  private async assertSkuFree(sku: string, exceptId: string | null): Promise<void> {
    const [row] = await this.query<{ name: string }[]>(
      'SELECT name FROM materials WHERE lower(sku) = lower($1) AND ($2::uuid IS NULL OR id <> $2)',
      [sku, exceptId],
    );
    if (row) {
      throw new ConflictProblem(`This SKU is already used by ${row.name}.`, [
        { field: 'sku', code: 'taken', message: `Already used by ${row.name}.` },
      ]);
    }
  }

  private async assertReferences(dto: Partial<CreateMaterialDto>): Promise<void> {
    if (dto.unitId) {
      const [unit] = await this.query<unknown[]>(
        'SELECT 1 FROM units WHERE id = $1 AND is_active',
        [dto.unitId],
      );
      if (!unit) {
        throw new ValidationProblem([
          { field: 'unitId', code: 'notFound', message: 'Unknown or inactive unit.' },
        ]);
      }
    }
    if (dto.categoryId) {
      const [cat] = await this.query<unknown[]>('SELECT 1 FROM material_categories WHERE id = $1', [
        dto.categoryId,
      ]);
      if (!cat) {
        throw new ValidationProblem([
          { field: 'categoryId', code: 'notFound', message: 'Unknown category.' },
        ]);
      }
    }
    if (dto.defaultSupplierId)
      await this.assertSupplier(dto.defaultSupplierId, 'defaultSupplierId');
  }

  private async assertSupplier(id: string, field: string): Promise<void> {
    const [row] = await this.query<unknown[]>(
      'SELECT 1 FROM suppliers WHERE id = $1 AND deleted_at IS NULL',
      [id],
    );
    if (!row)
      throw new ValidationProblem([{ field, code: 'notFound', message: 'Unknown supplier.' }]);
  }
}
