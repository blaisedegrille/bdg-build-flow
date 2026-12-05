import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  ListResponse,
  MaterialSummary,
  Supplier,
  SupplierKind,
  SupplierSummary,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams, clean, containsPattern, searchCondition } from '../../common/database/sql.js';
import {
  BusinessRuleProblem,
  ConflictProblem,
  StaleVersionProblem,
} from '../../common/errors/problem.exception.js';
import { pageOffset, parseSort, toListResponse } from '../../common/pagination/pagination.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService, diffChanges } from '../activity-log/activity-log.service.js';
import { normalizeTaxNumber } from '../customers/customers.service.js';
import type { CreateSupplierDto, SupplierQueryDto, UpdateSupplierDto } from './suppliers.dto.js';

interface SupplierRow {
  id: string;
  name: string;
  kind: SupplierKind;
  tax_number: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  postal_code: string | null;
  city: string | null;
  street: string | null;
  country: string;
  notes: string | null;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
  version: number;
}

const SORTABLE = { name: 's.name', city: 's.city', materialCount: 'material_count' } as const;

@Injectable()
export class SuppliersService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  async list(q: SupplierQueryDto): Promise<ListResponse<SupplierSummary>> {
    const params = new SqlParams();
    const where = ['s.deleted_at IS NULL'];
    if (q.kind) where.push(`s.kind = ${params.add(q.kind)}`);
    if (q.active) where.push(`s.is_active = ${params.add(q.active === 'true')}`);
    if (q.search?.trim()) {
      const term = q.search.trim();
      where.push(`(${searchCondition('s.name', term, params)}
        OR s.contact_name ILIKE ${params.add(containsPattern(term))}
        OR s.email ILIKE ${params.add(containsPattern(term))})`);
    }
    const order = parseSort(q.sort, SORTABLE, [{ column: 's.name', direction: 'ASC' }])
      .map((t) => `${t.column} ${t.direction}`)
      .join(', ');
    const rows = await this.query<(SupplierRow & { material_count: number; total: string })[]>(
      `SELECT s.*, count(*) OVER () AS total,
              (SELECT count(*)::int FROM supplier_materials sm WHERE sm.supplier_id = s.id) AS material_count
         FROM suppliers s
        WHERE ${where.join(' AND ')}
        ORDER BY ${order}, s.id
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    let total = rows[0] ? Number(rows[0].total) : 0;
    if (!rows[0] && q.page > 1) {
      const [c] = await this.query<{ count: string }[]>(
        `SELECT count(*) FROM suppliers s WHERE ${where.join(' AND ')}`,
        params.values.slice(0, -2),
      );
      total = Number(c?.count ?? 0);
    }
    return toListResponse(
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        kind: r.kind,
        taxNumber: r.tax_number,
        contactName: r.contact_name,
        email: r.email,
        phone: r.phone,
        city: r.city,
        materialCount: r.material_count,
        isActive: r.is_active,
      })),
      total,
      q,
    );
  }

  async get(id: string): Promise<Supplier> {
    const [r] = await this.query<SupplierRow[]>(
      'SELECT * FROM suppliers WHERE id = $1 AND deleted_at IS NULL',
      [id],
    );
    if (!r) throw new NotFoundException('Supplier not found.');
    return {
      id: r.id,
      name: r.name,
      kind: r.kind,
      taxNumber: r.tax_number,
      contactName: r.contact_name,
      email: r.email,
      phone: r.phone,
      website: r.website,
      address: { postalCode: r.postal_code, city: r.city, street: r.street, country: r.country },
      notes: r.notes,
      isActive: r.is_active,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
      version: r.version,
    };
  }

  /** Materials this supplier delivers, with its latest recorded purchase price. */
  async materials(id: string): Promise<(MaterialSummary & { lastPrice: string | null })[]> {
    await this.assertExists(id);
    const rows = await this.query<
      {
        id: string;
        sku: string;
        name: string;
        category_id: string | null;
        category_name: string | null;
        unit_id: string;
        unit_code: string;
        current_purchase_price: string | null;
        default_selling_price: string | null;
        currency: string;
        is_stock_tracked: boolean;
        is_active: boolean;
        last_price: string | null;
      }[]
    >(
      `SELECT m.id, m.sku, m.name, m.category_id, mc.name AS category_name, m.unit_id, u.code AS unit_code,
              m.current_purchase_price::text, m.default_selling_price::text, m.currency,
              m.is_stock_tracked, m.is_active,
              (SELECT mp.unit_price::text FROM material_prices mp
                WHERE mp.material_id = m.id AND mp.supplier_id = sm.supplier_id AND mp.price_type = 'purchase'
                ORDER BY mp.valid_from DESC, mp.id DESC LIMIT 1) AS last_price
         FROM supplier_materials sm
         JOIN materials m ON m.id = sm.material_id
         JOIN units u ON u.id = m.unit_id
         LEFT JOIN material_categories mc ON mc.id = m.category_id
        WHERE sm.supplier_id = $1
        ORDER BY m.name`,
      [id],
    );
    return rows.map((r) => ({
      id: r.id,
      sku: r.sku,
      name: r.name,
      category: r.category_id ? { id: r.category_id, name: r.category_name! } : null,
      unitId: r.unit_id,
      unitCode: r.unit_code,
      currentPurchasePrice: r.current_purchase_price,
      defaultSellingPrice: r.default_selling_price,
      currency: r.currency,
      defaultSupplier: null,
      isStockTracked: r.is_stock_tracked,
      isActive: r.is_active,
      lastPrice: r.last_price,
    }));
  }

  @Transactional()
  async create(dto: CreateSupplierDto): Promise<Supplier> {
    const taxNumber = clean(dto.taxNumber) ?? null;
    if (taxNumber) await this.assertTaxNumberFree(taxNumber, null);
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO suppliers (name, kind, tax_number, contact_name, email, phone, website,
                              postal_code, city, street, country, notes, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13) RETURNING id`,
      [
        dto.name.trim(),
        dto.kind,
        taxNumber,
        clean(dto.contactName) ?? null,
        clean(dto.email) ?? null,
        clean(dto.phone) ?? null,
        clean(dto.website) ?? null,
        clean(dto.address?.postalCode) ?? null,
        clean(dto.address?.city) ?? null,
        clean(dto.address?.street) ?? null,
        dto.address?.country ?? 'HU',
        clean(dto.notes) ?? null,
        this.context.userId,
      ],
    );
    const supplier = await this.get(row!.id);
    await this.activity.record({
      action: 'supplier.created',
      entityType: 'supplier',
      entityId: supplier.id,
      summary: `Új szállító: ${supplier.name}`,
    });
    return supplier;
  }

  @Transactional()
  async update(id: string, dto: UpdateSupplierDto): Promise<Supplier> {
    const [locked] = await this.query<{ version: number }[]>(
      'SELECT version FROM suppliers WHERE id = $1 AND deleted_at IS NULL FOR UPDATE',
      [id],
    );
    if (!locked) throw new NotFoundException('Supplier not found.');
    if (locked.version !== dto.version) throw new StaleVersionProblem();
    const before = await this.get(id);
    const params = new SqlParams();
    const sets: string[] = [];
    const set = (column: string, value: unknown): void => {
      if (value !== undefined) sets.push(`${column} = ${params.add(value)}`);
    };
    if (dto.taxNumber !== undefined) {
      const taxNumber = clean(dto.taxNumber);
      if (taxNumber) await this.assertTaxNumberFree(taxNumber, id);
      set('tax_number', taxNumber);
    }
    set('name', dto.name?.trim());
    set('kind', dto.kind);
    set('contact_name', clean(dto.contactName));
    set('email', clean(dto.email));
    set('phone', clean(dto.phone));
    set('website', clean(dto.website));
    set('notes', clean(dto.notes));
    set('is_active', dto.isActive);
    if (dto.address) {
      set('postal_code', clean(dto.address.postalCode));
      set('city', clean(dto.address.city));
      set('street', clean(dto.address.street));
      set('country', dto.address.country);
    }
    set('updated_by', this.context.userId);
    await this.query(
      `UPDATE suppliers SET ${sets.join(', ')}, version = version + 1 WHERE id = ${params.add(id)}`,
      params.values,
    );
    const after = await this.get(id);
    const snapshot = (s: Supplier): Record<string, unknown> => ({
      name: s.name,
      kind: s.kind,
      taxNumber: s.taxNumber,
      contactName: s.contactName,
      email: s.email,
      phone: s.phone,
      website: s.website,
      address: s.address,
      notes: s.notes,
      isActive: s.isActive,
    });
    await this.activity.record({
      action: 'supplier.updated',
      entityType: 'supplier',
      entityId: id,
      summary: `Szállító módosítva: ${after.name}`,
      changes: diffChanges(snapshot(before), snapshot(after)),
    });
    return after;
  }

  /** Soft delete, only while nothing refers to the supplier; otherwise deactivate it. */
  @Transactional()
  async remove(id: string): Promise<void> {
    const [row] = await this.query<{ name: string; used: boolean }[]>(
      `SELECT s.name,
              EXISTS (SELECT 1 FROM supplier_materials WHERE supplier_id = s.id)
           OR EXISTS (SELECT 1 FROM material_prices WHERE supplier_id = s.id)
           OR EXISTS (SELECT 1 FROM materials WHERE default_supplier_id = s.id) AS used
         FROM suppliers s WHERE s.id = $1 AND s.deleted_at IS NULL FOR UPDATE`,
      [id],
    );
    if (!row) throw new NotFoundException('Supplier not found.');
    if (row.used) {
      throw new BusinessRuleProblem(
        'This supplier is linked to materials or prices. Deactivate it instead.',
        [{ field: 'id', code: 'inUse', message: 'The supplier is in use.' }],
      );
    }
    await this.query(
      'UPDATE suppliers SET deleted_at = now(), updated_by = $2, version = version + 1 WHERE id = $1',
      [id, this.context.userId],
    );
    await this.activity.record({
      action: 'supplier.deleted',
      entityType: 'supplier',
      entityId: id,
      summary: `Szállító törölve: ${row.name}`,
    });
  }

  async assertExists(id: string): Promise<void> {
    const [row] = await this.query<unknown[]>(
      'SELECT 1 FROM suppliers WHERE id = $1 AND deleted_at IS NULL',
      [id],
    );
    if (!row) throw new NotFoundException('Supplier not found.');
  }

  private async assertTaxNumberFree(taxNumber: string, exceptId: string | null): Promise<void> {
    const [row] = await this.query<{ name: string }[]>(
      `SELECT name FROM suppliers
        WHERE regexp_replace(tax_number, '[^0-9A-Za-z]', '', 'g') = $1 AND deleted_at IS NULL
          AND ($2::uuid IS NULL OR id <> $2)`,
      [normalizeTaxNumber(taxNumber), exceptId],
    );
    if (row) {
      throw new ConflictProblem(`A supplier with this tax number already exists: ${row.name}.`, [
        { field: 'taxNumber', code: 'taken', message: `Already used by ${row.name}.` },
      ]);
    }
  }
}
