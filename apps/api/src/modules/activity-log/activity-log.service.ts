import { Injectable } from '@nestjs/common';
import type { ActivityLogEntry, ListResponse } from '@buildflow/contracts';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import type { PageQueryDto } from '../../common/pagination/page-query.dto.js';
import { pageOffset, toListResponse } from '../../common/pagination/pagination.js';
import { RequestContext } from '../access-control/request-context.js';

export interface ActivityInput {
  /** `entity.verb`, e.g. `user.created`, `quotation.sent`. */
  action: string;
  entityType: string;
  entityId?: string | null;
  projectId?: string | null;
  /** One readable line, e.g. "Kovács Anna meghívva". */
  summary: string;
  changes?: Record<string, { from: unknown; to: unknown }> | null;
}

/** Fields never written to the log, even if a caller passes them in `changes`. */
const REDACTED = /password|token|secret|hash/i;

/** Field-level diff of two flat records, for `changes`. Unchanged and redacted fields are left out. */
export function diffChanges(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, { from: unknown; to: unknown }> | null {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(after)) {
    if (REDACTED.test(key) || after[key] === undefined) continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      changes[key] = { from: before[key] ?? null, to: after[key] ?? null };
    }
  }
  return Object.keys(changes).length > 0 ? changes : null;
}

export interface ActivityQuery extends PageQueryDto {
  entityType?: string;
  entityId?: string;
  actorId?: string;
  projectId?: string;
}

interface ActivityRow {
  id: string;
  occurred_at: Date;
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  project_id: string | null;
  summary: string;
  changes: Record<string, { from: unknown; to: unknown }> | null;
  total: string;
}

/**
 * Append-only audit trail of business events. Writes join the caller's transaction, so a
 * rolled-back change leaves no log entry.
 */
@Injectable()
export class ActivityLogService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
  ) {}

  async record(input: ActivityInput): Promise<void> {
    const changes = input.changes
      ? Object.fromEntries(Object.entries(input.changes).filter(([key]) => !REDACTED.test(key)))
      : null;
    await this.txHost.tx.query(
      `INSERT INTO activity_logs (actor_user_id, action, entity_type, entity_id, project_id, summary, changes, request_id, ip)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        this.context.userId,
        input.action,
        input.entityType,
        input.entityId ?? null,
        input.projectId ?? null,
        input.summary,
        changes && Object.keys(changes).length > 0 ? JSON.stringify(changes) : null,
        this.context.requestId,
        this.context.ip,
      ],
    );
  }

  async list(query: ActivityQuery): Promise<ListResponse<ActivityLogEntry>> {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (sql: string, value: unknown): void => {
      params.push(value);
      where.push(sql.replace('?', `$${params.length}`));
    };
    if (query.entityType) add('a.entity_type = ?', query.entityType);
    if (query.entityId) add('a.entity_id = ?', query.entityId);
    if (query.actorId) add('a.actor_user_id = ?', query.actorId);
    if (query.projectId) add('a.project_id = ?', query.projectId);
    params.push(query.pageSize, pageOffset(query));
    const rows = await this.txHost.tx.query<ActivityRow[]>(
      `SELECT a.id::text, a.occurred_at, a.actor_user_id AS actor_id, u.full_name AS actor_name, a.action,
              a.entity_type, a.entity_id, a.project_id, a.summary, a.changes, count(*) OVER () AS total
         FROM activity_logs a
         LEFT JOIN users u ON u.id = a.actor_user_id
        ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY a.occurred_at DESC, a.id DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return toListResponse(
      rows.map((r) => ({
        id: r.id,
        occurredAt: r.occurred_at.toISOString(),
        actor: r.actor_id ? { id: r.actor_id, fullName: r.actor_name ?? '' } : null,
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        projectId: r.project_id,
        summary: r.summary,
        changes: r.changes,
      })),
      Number(rows[0]?.total ?? 0),
      query,
    );
  }
}
