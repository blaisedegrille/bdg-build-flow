import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  ListResponse,
  Notification,
  NotificationEntityType,
  NotificationType,
  PermissionKey,
} from '@buildflow/contracts';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { pageOffset, toListResponse } from '../../common/pagination/pagination.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { RequestContext } from '../access-control/request-context.js';
import { INSERT_NOTIFICATION, ON_DUPLICATE, permissionHolders } from './notification-recipients.js';
import type { NotificationQueryDto } from './notifications.dto.js';

export interface NotifyInput {
  type: NotificationType;
  title: string;
  body?: string | null;
  entityType: NotificationEntityType;
  entityId: string;
  projectId?: string | null;
  /** Written at most once per recipient. */
  dedupeKey?: string;
}

interface NotificationRow {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  entity_type: NotificationEntityType | null;
  entity_id: string | null;
  project_id: string | null;
  actor_user_id: string | null;
  actor_name: string | null;
  created_at: Date;
  read_at: Date | null;
}

const TITLE_MAX = 200;
const BODY_MAX = 500;
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/**
 * In-app notifications: the inbox, and the one way to send one. Callers write in their
 * own transaction, so a notification exists exactly when the change it reports does.
 * The person who made the change is never notified about it.
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  // ------------------------------------------------------------------ sending

  /** To these users (inactive users and the actor are skipped). */
  async toUsers(userIds: (string | null | undefined)[], n: NotifyInput): Promise<void> {
    const ids = [...new Set(userIds.filter((id): id is string => !!id))];
    if (ids.length === 0) return;
    await this.insert(
      'SELECT id AS user_id FROM users WHERE is_active AND id = ANY($9::uuid[])',
      n,
      [ids],
    );
  }

  /** To the user accounts of these employees. */
  async toEmployees(employeeIds: string[], n: NotifyInput): Promise<void> {
    if (employeeIds.length === 0) return;
    await this.insert(
      'SELECT id AS user_id FROM users WHERE is_active AND employee_id = ANY($9::uuid[])',
      n,
      [employeeIds],
    );
  }

  /** To everyone who holds `permission` for the notification's project (or company-wide). */
  async toPermission(permission: PermissionKey, n: NotifyInput): Promise<void> {
    await this.insert(permissionHolders('$9', n.projectId ? '$6::uuid' : null), n, [permission]);
  }

  /**
   * $1..$8 are the notification (type, title, body, entity type, entity id, project, actor,
   * dedupe key); `recipients` may use $9 and the project as `$6::uuid`.
   */
  private async insert(recipients: string, n: NotifyInput, extra: unknown[]): Promise<void> {
    await this.query(
      `${INSERT_NOTIFICATION}
       SELECT r.user_id, $1, $2, $3, $4, $5::uuid, $6::uuid, $7::uuid, $8
         FROM (${recipients}) r
        WHERE $7::uuid IS NULL OR r.user_id <> $7::uuid
       ${ON_DUPLICATE}`,
      [
        n.type,
        cut(n.title.trim(), TITLE_MAX),
        n.body ? cut(n.body.trim(), BODY_MAX) : null,
        n.entityType,
        n.entityId,
        n.projectId ?? null,
        this.context.userId,
        n.dedupeKey ?? null,
        ...extra,
      ],
    );
  }

  // ------------------------------------------------------------------ inbox

  async list(user: AuthUser, q: NotificationQueryDto): Promise<ListResponse<Notification>> {
    const unreadOnly = q.unreadOnly === 'true';
    const rows = await this.query<(NotificationRow & { total: string })[]>(
      `SELECT n.id, n.type, n.title, n.body, n.entity_type, n.entity_id, n.project_id,
              n.actor_user_id, a.full_name AS actor_name, n.created_at, n.read_at,
              count(*) OVER () AS total
         FROM notifications n LEFT JOIN users a ON a.id = n.actor_user_id
        WHERE n.recipient_user_id = $1 AND ($2::boolean IS FALSE OR n.read_at IS NULL)
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT $3 OFFSET $4`,
      [user.id, unreadOnly, q.pageSize, pageOffset(q)],
    );
    return toListResponse(rows.map(toNotification), Number(rows[0]?.total ?? 0), q);
  }

  async unreadCount(user: AuthUser): Promise<number> {
    const [row] = await this.query<{ unread: number }[]>(
      'SELECT count(*)::int AS unread FROM notifications WHERE recipient_user_id = $1 AND read_at IS NULL',
      [user.id],
    );
    return row?.unread ?? 0;
  }

  async markRead(user: AuthUser, id: string): Promise<void> {
    const rows = await this.query<unknown[]>(
      `UPDATE notifications SET read_at = coalesce(read_at, now())
        WHERE id = $1 AND recipient_user_id = $2 RETURNING id`,
      [id, user.id],
    );
    if (rows.length === 0) throw new NotFoundException('Notification not found.');
  }

  async markAllRead(user: AuthUser): Promise<void> {
    await this.query(
      'UPDATE notifications SET read_at = now() WHERE recipient_user_id = $1 AND read_at IS NULL',
      [user.id],
    );
  }
}

function toNotification(r: NotificationRow): Notification {
  return {
    id: r.id,
    type: r.type,
    title: r.title,
    body: r.body,
    entityType: r.entity_type,
    entityId: r.entity_id,
    projectId: r.project_id,
    actor: r.actor_user_id ? { id: r.actor_user_id, fullName: r.actor_name ?? '' } : null,
    createdAt: r.created_at.toISOString(),
    readAt: r.read_at ? r.read_at.toISOString() : null,
  };
}
