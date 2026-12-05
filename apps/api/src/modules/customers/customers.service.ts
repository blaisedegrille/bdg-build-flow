import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  Customer,
  CustomerContact,
  CustomerSummary,
  CustomerType,
  ListResponse,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams, clean, searchCondition } from '../../common/database/sql.js';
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
  CreateCustomerDto,
  CustomerContactDto,
  CustomerQueryDto,
  UpdateCustomerDto,
} from './customers.dto.js';

interface CustomerRow {
  id: string;
  type: CustomerType;
  name: string;
  tax_number: string | null;
  eu_vat_number: string | null;
  registration_number: string | null;
  email: string | null;
  phone: string | null;
  billing_postal_code: string | null;
  billing_city: string | null;
  billing_street: string | null;
  billing_country: string;
  notes: string | null;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
  version: number;
}

const SORTABLE = {
  name: 'c.name',
  createdAt: 'c.created_at',
  city: 'c.billing_city',
  projectCount: 'project_count',
} as const;

/** Digits and letters only, so "12345678-2-41" and "12345678241" are the same tax number. */
export const normalizeTaxNumber = (value: string): string => value.replace(/[^0-9A-Za-z]/g, '');

/** At most one primary contact; if none is marked, the first becomes primary. */
export function normalizeContacts(contacts: CustomerContactDto[]): CustomerContactDto[] {
  if (contacts.filter((c) => c.isPrimary).length > 1) {
    throw new ValidationProblem([
      { field: 'contacts', code: 'onePrimary', message: 'Only one contact can be primary.' },
    ]);
  }
  const hasPrimary = contacts.some((c) => c.isPrimary);
  return contacts.map((c, i) => ({
    id: c.id,
    name: c.name,
    role: c.role,
    email: c.email,
    phone: c.phone,
    isPrimary: c.isPrimary || (!hasPrimary && i === 0),
  }));
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  async list(q: CustomerQueryDto): Promise<ListResponse<CustomerSummary>> {
    const params = new SqlParams();
    const where = ['c.deleted_at IS NULL'];
    if (q.type) where.push(`c.type = ${params.add(q.type)}`);
    if (q.active) where.push(`c.is_active = ${params.add(q.active === 'true')}`);
    if (q.search?.trim()) {
      const term = q.search.trim();
      const digits = normalizeTaxNumber(term);
      where.push(`(${searchCondition('c.name', term, params)}
        OR c.email ILIKE ${params.add(`%${term.replace(/[\\%_]/g, '\\$&')}%`)}
        OR regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g') LIKE ${params.add(digits.length >= 3 ? `%${digits}%` : '\u0000')}
        OR regexp_replace(coalesce(c.tax_number, ''), '[^0-9A-Za-z]', '', 'g') LIKE ${params.add(digits.length >= 3 ? `%${digits}%` : '\u0000')})`);
    }
    const order = parseSort(q.sort, SORTABLE, [{ column: 'c.name', direction: 'ASC' }])
      .map((t) => `${t.column} ${t.direction}`)
      .join(', ');
    const rows = await this.query<
      (CustomerRow & { project_count: number; primary_contact: string | null; total: string })[]
    >(
      `SELECT c.*, count(*) OVER () AS total,
              (SELECT count(*)::int FROM projects p WHERE p.customer_id = c.id AND p.deleted_at IS NULL) AS project_count,
              (SELECT cc.name FROM customer_contacts cc WHERE cc.customer_id = c.id AND cc.is_primary) AS primary_contact
         FROM customers c
        WHERE ${where.join(' AND ')}
        ORDER BY ${order}, c.id
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    const total = rows[0] ? Number(rows[0].total) : await this.count(where, params);
    return toListResponse(
      rows.map((r) => ({
        id: r.id,
        type: r.type,
        name: r.name,
        taxNumber: r.tax_number,
        email: r.email,
        phone: r.phone,
        city: r.billing_city,
        primaryContact: r.primary_contact,
        isActive: r.is_active,
        projectCount: r.project_count,
        createdAt: r.created_at.toISOString(),
      })),
      total,
      q,
    );
  }

  /** Total when the requested page is past the end (no row carried the window count). */
  private async count(where: string[], params: SqlParams): Promise<number> {
    const values = params.values.slice(0, -2);
    const [row] = await this.query<{ count: string }[]>(
      `SELECT count(*) FROM customers c WHERE ${where.join(' AND ')}`,
      values,
    );
    return Number(row?.count ?? 0);
  }

  async get(id: string): Promise<Customer> {
    const [row] = await this.query<CustomerRow[]>(
      'SELECT * FROM customers WHERE id = $1 AND deleted_at IS NULL',
      [id],
    );
    if (!row) throw new NotFoundException('Customer not found.');
    const contacts = await this.query<
      {
        id: string;
        name: string;
        role: string | null;
        email: string | null;
        phone: string | null;
        is_primary: boolean;
      }[]
    >(
      'SELECT id, name, role, email, phone, is_primary FROM customer_contacts WHERE customer_id = $1 ORDER BY is_primary DESC, sort_order, name',
      [id],
    );
    return {
      id: row.id,
      type: row.type,
      name: row.name,
      taxNumber: row.tax_number,
      euVatNumber: row.eu_vat_number,
      registrationNumber: row.registration_number,
      email: row.email,
      phone: row.phone,
      billingAddress: {
        postalCode: row.billing_postal_code,
        city: row.billing_city,
        street: row.billing_street,
        country: row.billing_country,
      },
      notes: row.notes,
      isActive: row.is_active,
      contacts: contacts.map((c): CustomerContact => ({
        id: c.id,
        name: c.name,
        role: c.role,
        email: c.email,
        phone: c.phone,
        isPrimary: c.is_primary,
      })),
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      version: row.version,
    };
  }

  @Transactional()
  async create(dto: CreateCustomerDto): Promise<Customer> {
    const taxNumber = clean(dto.taxNumber) ?? null;
    if (taxNumber) await this.assertTaxNumberFree(taxNumber, null);
    const userId = this.context.userId;
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO customers (type, name, tax_number, eu_vat_number, registration_number, email, phone,
                              billing_postal_code, billing_city, billing_street, billing_country, notes,
                              created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13) RETURNING id`,
      [
        dto.type,
        dto.name.trim(),
        taxNumber,
        clean(dto.euVatNumber) ?? null,
        clean(dto.registrationNumber) ?? null,
        clean(dto.email) ?? null,
        clean(dto.phone) ?? null,
        clean(dto.billingAddress?.postalCode) ?? null,
        clean(dto.billingAddress?.city) ?? null,
        clean(dto.billingAddress?.street) ?? null,
        dto.billingAddress?.country ?? 'HU',
        clean(dto.notes) ?? null,
        userId,
      ],
    );
    const id = row!.id;
    if (dto.contacts?.length) await this.replaceContacts(id, dto.contacts);
    const customer = await this.get(id);
    await this.activity.record({
      action: 'customer.created',
      entityType: 'customer',
      entityId: id,
      summary: `Új ügyfél: ${customer.name}`,
    });
    return customer;
  }

  @Transactional()
  async update(id: string, dto: UpdateCustomerDto): Promise<Customer> {
    const [locked] = await this.query<{ version: number }[]>(
      'SELECT version FROM customers WHERE id = $1 AND deleted_at IS NULL FOR UPDATE',
      [id],
    );
    if (!locked) throw new NotFoundException('Customer not found.');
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
    set('type', dto.type);
    set('name', dto.name?.trim());
    set('eu_vat_number', clean(dto.euVatNumber));
    set('registration_number', clean(dto.registrationNumber));
    set('email', clean(dto.email));
    set('phone', clean(dto.phone));
    set('notes', clean(dto.notes));
    set('is_active', dto.isActive);
    if (dto.billingAddress) {
      set('billing_postal_code', clean(dto.billingAddress.postalCode));
      set('billing_city', clean(dto.billingAddress.city));
      set('billing_street', clean(dto.billingAddress.street));
      set('billing_country', dto.billingAddress.country);
    }
    set('updated_by', this.context.userId);
    await this.query(
      `UPDATE customers SET ${sets.join(', ')}, version = version + 1 WHERE id = ${params.add(id)}`,
      params.values,
    );
    if (dto.contacts) await this.replaceContacts(id, dto.contacts);

    const after = await this.get(id);
    const snapshot = (c: Customer): Record<string, unknown> => ({
      type: c.type,
      name: c.name,
      taxNumber: c.taxNumber,
      euVatNumber: c.euVatNumber,
      registrationNumber: c.registrationNumber,
      email: c.email,
      phone: c.phone,
      billingAddress: c.billingAddress,
      notes: c.notes,
      isActive: c.isActive,
      contacts: c.contacts.map((x) => x.name),
    });
    await this.activity.record({
      action: 'customer.updated',
      entityType: 'customer',
      entityId: id,
      summary: `Ügyfél módosítva: ${after.name}`,
      changes: diffChanges(snapshot(before), snapshot(after)),
    });
    return after;
  }

  /** Soft delete. Customers with projects are kept: deactivate them instead. */
  @Transactional()
  async remove(id: string): Promise<void> {
    const [row] = await this.query<{ name: string; projects: number }[]>(
      `SELECT c.name, (SELECT count(*)::int FROM projects p WHERE p.customer_id = c.id AND p.deleted_at IS NULL) AS projects
         FROM customers c WHERE c.id = $1 AND c.deleted_at IS NULL FOR UPDATE`,
      [id],
    );
    if (!row) throw new NotFoundException('Customer not found.');
    if (row.projects > 0) {
      throw new BusinessRuleProblem('This customer has projects. Deactivate the customer instead.');
    }
    await this.query(
      'UPDATE customers SET deleted_at = now(), updated_by = $2, version = version + 1 WHERE id = $1',
      [id, this.context.userId],
    );
    await this.activity.record({
      action: 'customer.deleted',
      entityType: 'customer',
      entityId: id,
      summary: `Ügyfél törölve: ${row.name}`,
    });
  }

  async assertExists(id: string): Promise<void> {
    const [row] = await this.query<unknown[]>(
      'SELECT 1 FROM customers WHERE id = $1 AND deleted_at IS NULL',
      [id],
    );
    if (!row) throw new NotFoundException('Customer not found.');
  }

  private async assertTaxNumberFree(taxNumber: string, exceptId: string | null): Promise<void> {
    const [row] = await this.query<{ name: string }[]>(
      `SELECT name FROM customers
        WHERE regexp_replace(tax_number, '[^0-9A-Za-z]', '', 'g') = $1 AND deleted_at IS NULL
          AND ($2::uuid IS NULL OR id <> $2)`,
      [normalizeTaxNumber(taxNumber), exceptId],
    );
    if (row) {
      throw new ConflictProblem(`A customer with this tax number already exists: ${row.name}.`, [
        { field: 'taxNumber', code: 'taken', message: `Already used by ${row.name}.` },
      ]);
    }
  }

  /** Replaces the contact list: rows with a known id are updated, others added, the rest removed. */
  private async replaceContacts(customerId: string, input: CustomerContactDto[]): Promise<void> {
    const contacts = normalizeContacts(input);
    const keep = contacts.map((c) => c.id).filter((x): x is string => !!x);
    await this.query(
      'DELETE FROM customer_contacts WHERE customer_id = $1 AND NOT (id = ANY($2::uuid[]))',
      [customerId, keep],
    );
    // Clear the primary flag first so the partial unique index holds while rows change.
    await this.query('UPDATE customer_contacts SET is_primary = false WHERE customer_id = $1', [
      customerId,
    ]);
    const existing = new Set(
      (
        await this.query<{ id: string }[]>(
          'SELECT id FROM customer_contacts WHERE customer_id = $1',
          [customerId],
        )
      ).map((r) => r.id),
    );
    const userId = this.context.userId;
    for (const [i, c] of contacts.entries()) {
      const values = [
        c.name.trim(),
        clean(c.role) ?? null,
        clean(c.email) ?? null,
        clean(c.phone) ?? null,
        c.isPrimary,
        i,
        userId,
        customerId,
      ];
      if (c.id && existing.has(c.id)) {
        await this.query(
          `UPDATE customer_contacts SET name = $1, role = $2, email = $3, phone = $4, is_primary = $5,
                  sort_order = $6, updated_by = $7
            WHERE customer_id = $8 AND id = $9`,
          [...values, c.id],
        );
      } else {
        // Unknown ids (e.g. from another customer) are ignored: the contact is added as new.
        await this.query(
          `INSERT INTO customer_contacts (name, role, email, phone, is_primary, sort_order, created_by, updated_by, customer_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8)`,
          values,
        );
      }
    }
  }
}
