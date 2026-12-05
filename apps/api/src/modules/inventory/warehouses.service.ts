import { Injectable, NotFoundException } from '@nestjs/common';
import type { Warehouse } from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { clean } from '../../common/database/sql.js';
import {
  BusinessRuleProblem,
  StaleVersionProblem,
  ValidationProblem,
} from '../../common/errors/problem.exception.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import type { SaveWarehouseDto, UpdateWarehouseDto } from './inventory.dto.js';

interface WarehouseRow {
  id: string;
  code: string;
  name: string;
  address: string | null;
  is_default: boolean;
  is_active: boolean;
  notes: string | null;
  version: number;
}

const toWarehouse = (r: WarehouseRow): Warehouse => ({
  id: r.id,
  code: r.code,
  name: r.name,
  address: r.address,
  isDefault: r.is_default,
  isActive: r.is_active,
  notes: r.notes,
  version: r.version,
});

/** Warehouses (inventory.manage). One may be the default; a used one is deactivated, not deleted. */
@Injectable()
export class WarehousesService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  async list(): Promise<Warehouse[]> {
    const rows = await this.query<WarehouseRow[]>(
      `SELECT * FROM warehouses ORDER BY is_active DESC, is_default DESC, name, id`,
    );
    return rows.map(toWarehouse);
  }

  async get(id: string): Promise<Warehouse> {
    const [row] = await this.query<WarehouseRow[]>(`SELECT * FROM warehouses WHERE id = $1`, [id]);
    if (!row) throw new NotFoundException('Warehouse not found.');
    return toWarehouse(row);
  }

  @Transactional()
  async create(dto: SaveWarehouseDto): Promise<Warehouse> {
    const code = dto.code.trim().toUpperCase();
    await this.assertCodeFree(code);
    const isDefault = dto.isDefault ?? false;
    if (isDefault) await this.clearDefault();
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO warehouses (code, name, address, is_default, is_active, notes, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id`,
      [
        code,
        dto.name.trim(),
        clean(dto.address) ?? null,
        isDefault,
        isDefault || (dto.isActive ?? true),
        clean(dto.notes) ?? null,
        this.context.userId,
      ],
    );
    await this.activity.record({
      action: 'warehouse.created',
      entityType: 'warehouse',
      entityId: row!.id,
      summary: `Új raktár: ${code} ${dto.name.trim()}`,
    });
    return this.get(row!.id);
  }

  @Transactional()
  async update(id: string, dto: UpdateWarehouseDto): Promise<Warehouse> {
    const [before] = await this.query<WarehouseRow[]>(
      `SELECT * FROM warehouses WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!before) throw new NotFoundException('Warehouse not found.');
    if (before.version !== dto.version) throw new StaleVersionProblem();
    const code = dto.code !== undefined ? dto.code.trim().toUpperCase() : before.code;
    if (code !== before.code) await this.assertCodeFree(code);
    const isDefault = dto.isDefault ?? before.is_default;
    const isActive = dto.isActive ?? before.is_active;
    if (isDefault && !isActive) {
      throw new BusinessRuleProblem('The default warehouse cannot be inactive.', [
        { field: 'isActive', code: 'default', message: 'Default warehouse.' },
      ]);
    }
    if (!isActive && before.is_active) await this.assertEmpty(id);
    if (isDefault && !before.is_default) await this.clearDefault();
    await this.query(
      `UPDATE warehouses SET code = $1, name = $2, address = $3, is_default = $4, is_active = $5, notes = $6,
              updated_by = $7, version = version + 1
        WHERE id = $8`,
      [
        code,
        dto.name?.trim() ?? before.name,
        dto.address !== undefined ? (clean(dto.address) ?? null) : before.address,
        isDefault,
        isActive,
        dto.notes !== undefined ? (clean(dto.notes) ?? null) : before.notes,
        this.context.userId,
        id,
      ],
    );
    return this.get(id);
  }

  /** Deletes a warehouse that was never used; a used one can only be deactivated. */
  @Transactional()
  async remove(id: string): Promise<void> {
    const w = await this.get(id);
    if (w.isDefault) {
      throw new BusinessRuleProblem('The default warehouse cannot be deleted.', [
        { field: 'isDefault', code: 'default', message: 'Default warehouse.' },
      ]);
    }
    const [used] = await this.query<unknown[]>(
      `SELECT 1 FROM inventory_movements WHERE warehouse_id = $1
       UNION ALL SELECT 1 FROM material_reservations WHERE warehouse_id = $1 LIMIT 1`,
      [id],
    );
    if (used) {
      throw new BusinessRuleProblem('A used warehouse is kept for its history; deactivate it.', [
        { field: 'id', code: 'inUse', message: 'In use.' },
      ]);
    }
    await this.query(`DELETE FROM inventory_stocks WHERE warehouse_id = $1`, [id]);
    await this.query(`DELETE FROM warehouses WHERE id = $1`, [id]);
    await this.activity.record({
      action: 'warehouse.deleted',
      entityType: 'warehouse',
      entityId: id,
      summary: `Raktár törölve: ${w.code} ${w.name}`,
    });
  }

  private async assertCodeFree(code: string): Promise<void> {
    const [taken] = await this.query<unknown[]>(`SELECT 1 FROM warehouses WHERE code = $1`, [code]);
    if (taken) {
      throw new ValidationProblem([
        { field: 'code', code: 'taken', message: 'This code is already used.' },
      ]);
    }
  }

  private async clearDefault(): Promise<void> {
    await this.query(
      `UPDATE warehouses SET is_default = false, version = version + 1 WHERE is_default`,
    );
  }

  /** Nothing on hand or reserved: a warehouse with stock cannot be closed. */
  private async assertEmpty(id: string): Promise<void> {
    const [stock] = await this.query<unknown[]>(
      `SELECT 1 FROM inventory_stocks WHERE warehouse_id = $1 AND (qty_on_hand > 0 OR qty_reserved > 0) LIMIT 1`,
      [id],
    );
    if (stock) {
      throw new BusinessRuleProblem('Move or write off the stock before closing the warehouse.', [
        { field: 'isActive', code: 'hasStock', message: 'Has stock.' },
      ]);
    }
  }
}
