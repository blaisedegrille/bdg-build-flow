import { Injectable, NotFoundException } from '@nestjs/common';
import type { EquipmentCategory } from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import {
  BusinessRuleProblem,
  ConflictProblem,
  StaleVersionProblem,
  ValidationProblem,
} from '../../common/errors/problem.exception.js';
import { RequestContext } from '../access-control/request-context.js';
import type { SaveEquipmentCategoryDto } from './equipment.dto.js';

/** The equipment category tree, with an optional default rate card per category. */
@Injectable()
export class EquipmentCategoriesService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  async list(): Promise<EquipmentCategory[]> {
    const rows = await this.query<
      (Omit<EquipmentCategory, 'defaultRateCard'> & {
        rate_card_id: string | null;
        rate_card_name: string | null;
      })[]
    >(
      `SELECT c.id, c.parent_id AS "parentId", c.name, c.sort_order AS "sortOrder", c.version,
              c.default_rate_card_id AS rate_card_id, rc.name AS rate_card_name,
              (SELECT count(*)::int FROM equipment e WHERE e.category_id = c.id) AS "equipmentCount"
         FROM equipment_categories c
         LEFT JOIN equipment_rate_cards rc ON rc.id = c.default_rate_card_id
        ORDER BY c.sort_order, c.name`,
    );
    return rows.map(({ rate_card_id, rate_card_name, ...c }) => ({
      ...c,
      defaultRateCard: rate_card_id ? { id: rate_card_id, name: rate_card_name ?? '' } : null,
    }));
  }

  @Transactional()
  async save(id: string | null, dto: SaveEquipmentCategoryDto): Promise<EquipmentCategory> {
    const parentId = dto.parentId ?? null;
    if (parentId) await this.assertParent(id, parentId);
    if (dto.defaultRateCardId) {
      const [rc] = await this.query<unknown[]>('SELECT 1 FROM equipment_rate_cards WHERE id = $1', [
        dto.defaultRateCardId,
      ]);
      if (!rc) {
        throw new ValidationProblem([
          { field: 'defaultRateCardId', code: 'notFound', message: 'Unknown rate card.' },
        ]);
      }
    }
    const name = dto.name.trim();
    const [clash] = await this.query<unknown[]>(
      `SELECT 1 FROM equipment_categories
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
        'SELECT version FROM equipment_categories WHERE id = $1 FOR UPDATE',
        [id],
      );
      if (!row) throw new NotFoundException('Category not found.');
      if (dto.version !== undefined && row.version !== dto.version) throw new StaleVersionProblem();
      await this.query(
        `UPDATE equipment_categories SET parent_id = $2, name = $3, sort_order = coalesce($4, sort_order),
                default_rate_card_id = $5, updated_by = $6, version = version + 1 WHERE id = $1`,
        [
          id,
          parentId,
          name,
          dto.sortOrder ?? null,
          dto.defaultRateCardId ?? null,
          this.context.userId,
        ],
      );
    } else {
      const [row] = await this.query<{ id: string }[]>(
        `INSERT INTO equipment_categories (parent_id, name, sort_order, default_rate_card_id, created_by, updated_by)
         VALUES ($1, $2, coalesce($3, 100), $4, $5, $5) RETURNING id`,
        [parentId, name, dto.sortOrder ?? null, dto.defaultRateCardId ?? null, this.context.userId],
      );
      id = row!.id;
    }
    return (await this.list()).find((c) => c.id === id)!;
  }

  @Transactional()
  async remove(id: string): Promise<void> {
    const [row] = await this.query<{ used: boolean }[]>(
      `SELECT EXISTS (SELECT 1 FROM equipment WHERE category_id = c.id)
           OR EXISTS (SELECT 1 FROM equipment_categories WHERE parent_id = c.id) AS used
         FROM equipment_categories c WHERE c.id = $1 FOR UPDATE`,
      [id],
    );
    if (!row) throw new NotFoundException('Category not found.');
    if (row.used) {
      throw new BusinessRuleProblem('The category has equipment or subcategories.', [
        { field: 'id', code: 'inUse', message: 'The category is in use.' },
      ]);
    }
    await this.query('DELETE FROM equipment_categories WHERE id = $1', [id]);
  }

  /** The parent must exist and must not be the category itself or one of its descendants. */
  private async assertParent(id: string | null, parentId: string): Promise<void> {
    const [row] = await this.query<{ found: boolean; cycle: boolean }[]>(
      `WITH RECURSIVE up AS (
         SELECT id, parent_id FROM equipment_categories WHERE id = $1
         UNION ALL
         SELECT c.id, c.parent_id FROM equipment_categories c JOIN up ON c.id = up.parent_id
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
}
