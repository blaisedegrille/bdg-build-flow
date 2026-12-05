import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { AppConfig } from '../../config/app-config.js';
import { INSERT_NOTIFICATION, ON_DUPLICATE, permissionHolders } from './notification-recipients.js';

const TODAY = `(now() AT TIME ZONE 'Europe/Budapest')::date`;
const HOUR = 60 * 60 * 1000;

/**
 * The scheduled checks, set-based SQL, each safe to repeat: `dedupe_key` makes a second
 * run in the same period write nothing. Only one API instance runs them at a time (an
 * advisory lock), so no job scheduler dependency is needed.
 */
export const NOTIFICATION_JOBS: Record<string, string> = {
  /** Assignees, the day before a task is due. */
  taskDueSoon: `${INSERT_NOTIFICATION}
    SELECT DISTINCT u.id, 'task.due_soon', 'Holnap esedékes: ' || t.title,
           p.project_no || ' · ' || p.name, 'task', t.id, t.project_id, NULL::uuid,
           'task.due_soon:' || t.id || ':' || t.due_date
      FROM tasks t
      JOIN task_assignees ta ON ta.task_id = t.id
      JOIN users u ON u.employee_id = ta.employee_id AND u.is_active
      LEFT JOIN projects p ON p.id = t.project_id
     WHERE t.status NOT IN ('completed', 'cancelled') AND t.due_date = ${TODAY} + 1
       AND (p.id IS NULL OR p.deleted_at IS NULL)
    ${ON_DUPLICATE}`,

  /** Assignees (or the creator of an unassigned task), once per due date, within a week. */
  taskOverdue: `${INSERT_NOTIFICATION}
    SELECT DISTINCT r.user_id, 'task.overdue', 'Lejárt határidő: ' || t.title,
           coalesce(p.project_no || ' · ' || p.name || ' · ', '') || 'határidő: ' || to_char(t.due_date, 'YYYY.MM.DD.'),
           'task', t.id, t.project_id, NULL::uuid, 'task.overdue:' || t.id || ':' || t.due_date
      FROM tasks t
      LEFT JOIN projects p ON p.id = t.project_id
      JOIN LATERAL (
        SELECT u.id AS user_id FROM task_assignees ta
          JOIN users u ON u.employee_id = ta.employee_id AND u.is_active
         WHERE ta.task_id = t.id
        UNION
        SELECT t.created_by WHERE NOT EXISTS (SELECT 1 FROM task_assignees x WHERE x.task_id = t.id)
      ) r ON r.user_id IS NOT NULL
     WHERE t.status NOT IN ('completed', 'cancelled')
       AND t.due_date < ${TODAY} AND t.due_date >= ${TODAY} - 7
       AND (p.id IS NULL OR p.deleted_at IS NULL)
    ${ON_DUPLICATE}`,

  /** Equipment managers, a week before a maintenance plan falls due. */
  maintenanceDue: `${INSERT_NOTIFICATION}
    SELECT r.user_id, 'equipment.maintenance_due', 'Karbantartás esedékes: ' || e.name,
           mp.name || ' · ' || to_char(mp.next_due_at, 'YYYY.MM.DD.'),
           'equipment', e.id, NULL::uuid, NULL::uuid,
           'equipment.maintenance_due:' || mp.id || ':' || mp.next_due_at
      FROM equipment_maintenance_plans mp
      JOIN equipment e ON e.id = mp.equipment_id
      CROSS JOIN (${permissionHolders("'equipment.manage'", null)}) r
     WHERE mp.is_active AND mp.next_due_at <= ${TODAY} + 7
       AND e.status NOT IN ('retired', 'lost')
    ${ON_DUPLICATE}`,

  /** Finance managers of the project, once per due date. */
  invoiceOverdue: `${INSERT_NOTIFICATION}
    SELECT r.user_id, 'invoice.overdue', 'Lejárt számla: ' || i.invoice_number,
           c.name || ' · esedékes: ' || to_char(i.due_date, 'YYYY.MM.DD.'),
           'invoice', i.id, i.project_id, NULL::uuid, 'invoice.overdue:' || i.id || ':' || i.due_date
      FROM invoices i
      JOIN customers c ON c.id = i.customer_id
      CROSS JOIN LATERAL (${permissionHolders("'finance.manage'", 'i.project_id')}) r
     WHERE i.status = 'issued' AND i.payment_status <> 'paid' AND i.due_date < ${TODAY}
    ${ON_DUPLICATE}`,

  /** Inventory managers, at most weekly while a material is below its minimum. */
  lowStock: `${INSERT_NOTIFICATION}
    SELECT r.user_id, 'inventory.low_stock', 'Alacsony készlet: ' || m.name,
           'Készlet: ' || trim_scale(s.on_hand)::text || ', minimum: ' || trim_scale(m.min_stock_level)::text,
           'material', m.id, NULL::uuid, NULL::uuid,
           'inventory.low_stock:' || m.id || ':' || to_char(${TODAY}, 'IYYY-IW')
      FROM materials m
      CROSS JOIN LATERAL (
        SELECT coalesce(sum(st.qty_on_hand), 0) AS on_hand FROM inventory_stocks st WHERE st.material_id = m.id
      ) s
      CROSS JOIN (${permissionHolders("'inventory.manage'", null)}) r
     WHERE m.is_active AND m.min_stock_level > 0 AND s.on_hand < m.min_stock_level
    ${ON_DUPLICATE}`,

  /** Read notifications go after 90 days, any after 180. */
  cleanup: `DELETE FROM notifications
     WHERE (read_at IS NOT NULL AND read_at < now() - interval '90 days')
        OR created_at < now() - interval '180 days'`,
};

@Injectable()
export class NotificationJobs implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(NotificationJobs.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.env.JOBS_ENABLED) return;
    const tick = () => void this.runAll().catch((e: unknown) => this.logger.error(e));
    // Shortly after start, then hourly.
    this.timers.push(setTimeout(tick, 60_000).unref(), setInterval(tick, HOUR).unref());
  }

  onApplicationShutdown(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  /** Runs every check; returns the rows each wrote, or null if another instance is running. */
  async runAll(): Promise<Record<string, number> | null> {
    return this.db.transaction(async (tx: EntityManager) => {
      const [{ locked }] = (await tx.query(
        "SELECT pg_try_advisory_xact_lock(hashtext('buildflow.notification-jobs')) AS locked",
      )) as [{ locked: boolean }];
      if (!locked) return null;
      const counts: Record<string, number> = {};
      for (const [name, sql] of Object.entries(NOTIFICATION_JOBS)) {
        // RETURNING: TypeORM reports no row count for INSERT.
        const result = (await tx.query(
          sql.trimStart().startsWith('INSERT') ? `${sql} RETURNING id` : sql,
        )) as unknown;
        counts[name] = affected(result);
      }
      this.logger.log({ msg: 'notification jobs', ...counts });
      return counts;
    });
  }
}

/** Rows for INSERT … RETURNING; `[rows, count]` for DELETE (TypeORM's postgres driver). */
function affected(result: unknown): number {
  if (!Array.isArray(result)) return 0;
  return Array.isArray(result[0]) && typeof result[1] === 'number' ? result[1] : result.length;
}
