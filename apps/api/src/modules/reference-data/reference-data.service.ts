import { Injectable, NotFoundException } from '@nestjs/common';
import type { ProjectStatus, Unit, VatRate } from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import {
  BusinessRuleProblem,
  ConflictProblem,
  StaleVersionProblem,
  ValidationProblem,
} from '../../common/errors/problem.exception.js';
import { dec } from '../../common/decimal/decimal.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService, diffChanges } from '../activity-log/activity-log.service.js';
import type {
  CreateProjectStatusDto,
  CreateUnitDto,
  CreateVatRateDto,
  UpdateProjectStatusDto,
  UpdateUnitDto,
  UpdateVatRateDto,
} from './reference-data.dto.js';

type Table = 'units' | 'vat_rates' | 'project_statuses';

const SELECT: Record<Table, string> = {
  units: `SELECT id, code, name, symbol, dimension, allows_decimal AS "allowsDecimal", is_active AS "isActive", version
            FROM units`,
  vat_rates: `SELECT id, code, label, rate_percent::text AS "ratePercent", kind,
                     to_char(valid_from, 'YYYY-MM-DD') AS "validFrom", to_char(valid_to, 'YYYY-MM-DD') AS "validTo",
                     is_active AS "isActive", version
                FROM vat_rates`,
  project_statuses: `SELECT id, key, name, category, color, sort_order AS "sortOrder", is_system AS "isSystem",
                            is_active AS "isActive", version
                       FROM project_statuses`,
};

const ORDER: Record<Table, string> = {
  units: 'ORDER BY is_active DESC, name',
  vat_rates: 'ORDER BY is_active DESC, rate_percent DESC, code',
  project_statuses: 'ORDER BY sort_order, name',
};

/** camelCase field → column, for updates. */
const COLUMNS: Record<string, string> = {
  name: 'name',
  symbol: 'symbol',
  dimension: 'dimension',
  allowsDecimal: 'allows_decimal',
  isActive: 'is_active',
  label: 'label',
  validFrom: 'valid_from',
  validTo: 'valid_to',
  color: 'color',
  sortOrder: 'sort_order',
};

const ZERO_RATE_KINDS = new Set(['zero', 'exempt', 'reverse_charge']);

/**
 * Configurable lists: units, VAT rates and project statuses. Records are never deleted
 * (documents refer to them); they are deactivated instead.
 */
@Injectable()
export class ReferenceDataService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  list<T>(table: Table, activeOnly: boolean): Promise<T[]> {
    return this.query<T[]>(
      `${SELECT[table]} ${activeOnly ? 'WHERE is_active' : ''} ${ORDER[table]}`,
    );
  }

  async get<T>(table: Table, id: string, lock = false): Promise<T> {
    const [row] = await this.query<T[]>(
      `${SELECT[table]} WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
      [id],
    );
    if (!row) throw new NotFoundException('Not found.');
    return row;
  }

  @Transactional()
  async createUnit(dto: CreateUnitDto): Promise<Unit> {
    const id = await this.insert('units', 'code', dto.code, {
      code: dto.code,
      name: dto.name.trim(),
      symbol: dto.symbol.trim(),
      dimension: dto.dimension,
      allows_decimal: dto.allowsDecimal,
      is_active: dto.isActive ?? true,
    });
    const unit = await this.get<Unit>('units', id);
    await this.activity.record({
      action: 'unit.created',
      entityType: 'unit',
      entityId: id,
      summary: `Mértékegység: ${unit.name}`,
    });
    return unit;
  }

  @Transactional()
  async updateUnit(id: string, dto: UpdateUnitDto): Promise<Unit> {
    return this.update<Unit>('units', 'unit', id, dto, (u) => `Mértékegység: ${u.name}`);
  }

  @Transactional()
  async createVatRate(dto: CreateVatRateDto): Promise<VatRate> {
    const rate = dec(dto.ratePercent);
    if (ZERO_RATE_KINDS.has(dto.kind) && !rate.isZero()) {
      throw new ValidationProblem([
        {
          field: 'ratePercent',
          code: 'mustBeZero',
          message: 'Zero-rated, exempt and reverse-charge VAT has a 0% rate.',
        },
      ]);
    }
    this.checkPeriod(dto.validFrom, dto.validTo);
    const id = await this.insert('vat_rates', 'code', dto.code, {
      code: dto.code,
      label: dto.label.trim(),
      rate_percent: rate.toFixed(4),
      kind: dto.kind,
      valid_from: dto.validFrom ?? null,
      valid_to: dto.validTo ?? null,
      is_active: dto.isActive ?? true,
    });
    const vat = await this.get<VatRate>('vat_rates', id);
    await this.activity.record({
      action: 'vat-rate.created',
      entityType: 'vat_rate',
      entityId: id,
      summary: `ÁFA-kulcs: ${vat.label}`,
    });
    return vat;
  }

  @Transactional()
  async updateVatRate(id: string, dto: UpdateVatRateDto): Promise<VatRate> {
    const current = await this.get<VatRate>('vat_rates', id);
    this.checkPeriod(
      dto.validFrom === undefined ? current.validFrom : dto.validFrom,
      dto.validTo === undefined ? current.validTo : dto.validTo,
    );
    if (dto.isActive === false) {
      const [used] = await this.query<unknown[]>(
        'SELECT 1 FROM company_profile WHERE default_vat_rate_id = $1',
        [id],
      );
      if (used)
        throw new BusinessRuleProblem(
          'This is the company default VAT rate. Choose another default first.',
        );
    }
    return this.update<VatRate>('vat_rates', 'vat-rate', id, dto, (v) => `ÁFA-kulcs: ${v.label}`);
  }

  @Transactional()
  async createProjectStatus(dto: CreateProjectStatusDto): Promise<ProjectStatus> {
    const id = await this.insert('project_statuses', 'key', dto.key, {
      key: dto.key,
      name: dto.name.trim(),
      category: dto.category,
      color: dto.color,
      sort_order: dto.sortOrder ?? 100,
    });
    const status = await this.get<ProjectStatus>('project_statuses', id);
    await this.activity.record({
      action: 'project-status.created',
      entityType: 'project_status',
      entityId: id,
      summary: `Projektstátusz: ${status.name}`,
    });
    return status;
  }

  @Transactional()
  async updateProjectStatus(id: string, dto: UpdateProjectStatusDto): Promise<ProjectStatus> {
    if (dto.isActive === false) {
      const current = await this.get<ProjectStatus>('project_statuses', id);
      const [{ count }] = (await this.query<{ count: string }[]>(
        'SELECT count(*) FROM project_statuses WHERE category = $1 AND is_active AND id <> $2',
        [current.category, id],
      )) as [{ count: string }];
      if (Number(count) === 0) {
        throw new BusinessRuleProblem('Each status category needs at least one active status.');
      }
    }
    return this.update<ProjectStatus>(
      'project_statuses',
      'project-status',
      id,
      dto,
      (s) => `Projektstátusz: ${s.name}`,
    );
  }

  private async insert(
    table: Table,
    keyColumn: string,
    key: string,
    values: Record<string, unknown>,
  ): Promise<string> {
    const [exists] = await this.query<unknown[]>(`SELECT 1 FROM ${table} WHERE ${keyColumn} = $1`, [
      key,
    ]);
    if (exists) {
      throw new ConflictProblem('This code is already in use.', [
        { field: keyColumn, code: 'taken', message: 'Already in use.' },
      ]);
    }
    const columns = [...Object.keys(values), 'created_by', 'updated_by'];
    const params = [...Object.values(values), this.context.userId, this.context.userId];
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      params,
    );
    return row!.id;
  }

  private async update<T extends { version: number }>(
    table: Table,
    entity: string,
    id: string,
    dto: { version: number },
    describe: (row: T) => string,
  ): Promise<T> {
    const before = await this.get<T>(table, id, true);
    if (before.version !== dto.version) throw new StaleVersionProblem();
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [field, value] of Object.entries(dto as Record<string, unknown>)) {
      const column = COLUMNS[field];
      if (!column || value === undefined) continue;
      params.push(typeof value === 'string' ? value.trim() : value);
      sets.push(`${column} = $${params.length}`);
    }
    if (sets.length === 0) return before;
    params.push(this.context.userId, id);
    await this.query(
      `UPDATE ${table} SET ${sets.join(', ')}, updated_by = $${params.length - 1}, version = version + 1 WHERE id = $${params.length}`,
      params,
    );
    const after = await this.get<T>(table, id);
    await this.activity.record({
      action: `${entity}.updated`,
      entityType: entity.replace('-', '_'),
      entityId: id,
      summary: describe(after),
      changes: diffChanges(
        { ...(before as Record<string, unknown>), version: undefined },
        { ...(after as Record<string, unknown>), version: undefined },
      ),
    });
    return after;
  }

  private checkPeriod(from: string | null | undefined, to: string | null | undefined): void {
    if (from && to && to <= from) {
      throw new ValidationProblem([
        { field: 'validTo', code: 'beforeValidFrom', message: 'Must be after the start date.' },
      ]);
    }
  }
}
