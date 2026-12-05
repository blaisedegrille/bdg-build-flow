import { Injectable } from '@nestjs/common';
import type {
  ActivityLogEntry,
  CalendarItem,
  DashboardMonth,
  DashboardQuotation,
  DashboardSummary,
  ProjectStatusCategory,
  ProjectSummary,
} from '@buildflow/contracts';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams } from '../../common/database/sql.js';
import { dec, toFixedString } from '../../common/decimal/decimal.js';
import type { ActivityQuery } from '../activity-log/activity-log.service.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import { CalendarService } from '../calendar/calendar.service.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectAccessPolicy } from '../access-control/project-access.policy.js';
import { SUMMARY_FROM, SUMMARY_SELECT, toProjectSummary } from '../projects/projects.service.js';
import { TasksService } from '../tasks/tasks.service.js';

const LIST_SIZE = 6;

/** Start page: what needs attention, within what the user may see. */
@Injectable()
export class DashboardService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly access: ProjectAccessPolicy,
    private readonly tasks: TasksService,
    private readonly calendar: CalendarService,
    private readonly activityLog: ActivityLogService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  async summary(user: AuthUser): Promise<DashboardSummary> {
    const p = user.permissions;
    const [projects, tasks, agenda, quotations, finance, attention, activity] = await Promise.all([
      p['projects.read'] ? this.projects(user) : null,
      p['tasks.read'] ? this.taskSummary(user) : null,
      p['calendar.read'] ? this.agenda(user) : null,
      p['quotations.read'] === 'all' ? this.quotations() : null,
      p['finance.read'] === 'all' ? this.finance() : null,
      this.attention(user),
      p['activity-log.read'] ? this.activity() : null,
    ]);
    return { projects, tasks, agenda, quotations, finance, attention, activity };
  }

  private async projects(user: AuthUser): Promise<NonNullable<DashboardSummary['projects']>> {
    const projectsWhere = (params: SqlParams): string =>
      `p.deleted_at IS NULL AND ${this.access.condition(user, 'projects.read', 'p', params)}`;
    const q = this.txHost.tx;

    const countParams = new SqlParams();
    const activeParams = new SqlParams();
    const lateParams = new SqlParams();
    const [byCategory, active, late] = await Promise.all([
      q.query<{ category: ProjectStatusCategory; count: number }[]>(
        `SELECT s.category, count(*)::int AS count ${SUMMARY_FROM}
          WHERE ${projectsWhere(countParams)} GROUP BY s.category`,
        countParams.values,
      ),
      q.query<Parameters<typeof toProjectSummary>[0][]>(
        `${SUMMARY_SELECT} ${SUMMARY_FROM}
          WHERE ${projectsWhere(activeParams)} AND s.category IN ('active', 'contracted')
          ORDER BY p.updated_at DESC LIMIT ${LIST_SIZE}`,
        activeParams.values,
      ),
      q.query<Parameters<typeof toProjectSummary>[0][]>(
        `${SUMMARY_SELECT} ${SUMMARY_FROM}
          WHERE ${projectsWhere(lateParams)} AND p.planned_end < current_date
            AND s.category NOT IN ('closed', 'cancelled')
          ORDER BY p.planned_end LIMIT ${LIST_SIZE}`,
        lateParams.values,
      ),
    ]);
    return {
      byCategory,
      active: active.map(toProjectSummary) as ProjectSummary[],
      late: late.map(toProjectSummary) as ProjectSummary[],
    };
  }

  private async taskSummary(user: AuthUser): Promise<NonNullable<DashboardSummary['tasks']>> {
    const page = { page: 1, pageSize: 8 };
    const [mine, overdue, week] = await Promise.all([
      user.employeeId
        ? this.tasks.list(user, { ...page, status: 'open', assignee: 'me', sort: 'dueDate' })
        : null,
      this.tasks.list(user, { page: 1, pageSize: 1, due: 'overdue' }),
      this.tasks.list(user, { page: 1, pageSize: 1, due: 'week' }),
    ]);
    return {
      mine: mine?.data ?? [],
      overdueCount: overdue.meta.total,
      dueThisWeekCount: week.meta.total,
    };
  }

  /** Meetings, site visits and deadlines of the next seven days. */
  private async agenda(user: AuthUser): Promise<CalendarItem[]> {
    const [{ today, end } = { today: '', end: '' }] = await this.query<
      { today: string; end: string }[]
    >(
      `SELECT d::text AS today, (d + 6)::text AS "end"
         FROM (SELECT (now() AT TIME ZONE 'Europe/Budapest')::date AS d) x`,
    );
    const items = await this.calendar.items(user, { from: today, to: end, kinds: 'event' });
    return items.slice(0, LIST_SIZE);
  }

  private async quotations(): Promise<NonNullable<DashboardSummary['quotations']>> {
    const [[totals], pending] = await Promise.all([
      this.query<
        {
          pending_count: number;
          pending_value: string;
          accepted_count: number;
          accepted_value: string;
        }[]
      >(
        `SELECT count(*) FILTER (WHERE r.status IN ('sent', 'viewed'))::int AS pending_count,
                coalesce(sum(r.net_total) FILTER (WHERE r.status IN ('sent', 'viewed')), 0)::text AS pending_value,
                count(*) FILTER (WHERE r.status = 'accepted' AND r.decided_at >= ${MONTH_START})::int AS accepted_count,
                coalesce(sum(r.net_total) FILTER (WHERE r.status = 'accepted' AND r.decided_at >= ${MONTH_START}), 0)::text AS accepted_value
           FROM quotations q JOIN quotation_revisions r ON r.id = q.current_revision_id
          WHERE q.deleted_at IS NULL`,
      ),
      this.query<
        {
          id: string;
          quotation_no: string;
          customer_name: string;
          title: string;
          sent_on: string;
          net_total: string;
        }[]
      >(
        `SELECT q.id, q.quotation_no, c.name AS customer_name, q.title,
                (r.sent_at AT TIME ZONE 'Europe/Budapest')::date::text AS sent_on, r.net_total::text
           FROM quotations q
           JOIN quotation_revisions r ON r.id = q.current_revision_id
           JOIN customers c ON c.id = q.customer_id
          WHERE q.deleted_at IS NULL AND r.status IN ('sent', 'viewed')
          ORDER BY r.sent_at LIMIT 5`,
      ),
    ]);
    return {
      pendingCount: totals?.pending_count ?? 0,
      pendingValue: toFixedString(totals?.pending_value ?? '0'),
      acceptedThisMonthCount: totals?.accepted_count ?? 0,
      acceptedThisMonthValue: toFixedString(totals?.accepted_value ?? '0'),
      pending: pending.map((r): DashboardQuotation => ({
        id: r.id,
        quotationNo: r.quotation_no,
        customerName: r.customer_name,
        title: r.title,
        sentOn: r.sent_on,
        netTotal: r.net_total,
      })),
    };
  }

  private async finance(): Promise<NonNullable<DashboardSummary['finance']>> {
    const [months, [open]] = await Promise.all([
      this.query<{ month: string; revenue: string; expenses: string }[]>(
        `SELECT to_char(m, 'YYYY-MM') AS month,
                (SELECT coalesce(sum(i.net), 0) FROM invoices i WHERE i.status = 'issued'
                    AND i.issue_date >= m::date AND i.issue_date < (m + interval '1 month')::date)::text AS revenue,
                (SELECT coalesce(sum(x.total_net), 0) FROM expenses x WHERE x.status = 'posted'
                    AND x.document_date >= m::date AND x.document_date < (m + interval '1 month')::date)::text AS expenses
           FROM generate_series(date_trunc('month', ${TODAY}::timestamp) - interval '5 months',
                                date_trunc('month', ${TODAY}::timestamp), interval '1 month') AS m
          ORDER BY m`,
      ),
      this.query<{ receivables: string; overdue: string; overdue_count: number }[]>(
        `SELECT coalesce(sum(i.gross - coalesce(pd.paid, 0)), 0)::text AS receivables,
                coalesce(sum(i.gross - coalesce(pd.paid, 0)) FILTER (WHERE i.due_date < ${TODAY}), 0)::text AS overdue,
                count(*) FILTER (WHERE i.due_date < ${TODAY})::int AS overdue_count
           FROM invoices i
           LEFT JOIN LATERAL (SELECT sum(amount) AS paid FROM payments WHERE invoice_id = i.id) pd ON TRUE
          WHERE i.status = 'issued' AND i.payment_status <> 'paid'`,
      ),
    ]);
    return {
      months: monthBars(months),
      receivables: toFixedString(open?.receivables ?? '0'),
      overdueReceivables: toFixedString(open?.overdue ?? '0'),
      overdueInvoiceCount: open?.overdue_count ?? 0,
    };
  }

  private async attention(user: AuthUser): Promise<DashboardSummary['attention']> {
    const p = user.permissions;
    const params = new SqlParams();
    const approve = p['work-reports.approve']
      ? `(SELECT count(*)::int FROM work_reports w JOIN projects pr ON pr.id = w.project_id
           WHERE w.status = 'submitted' AND ${this.access.condition(user, 'work-reports.approve', 'pr', params)})`
      : 'NULL::int';
    const lowStock = p['inventory.read']
      ? `(SELECT count(*)::int FROM materials m
           WHERE m.is_active AND m.min_stock_level > 0
             AND coalesce((SELECT sum(qty_on_hand) FROM inventory_stocks st WHERE st.material_id = m.id), 0) < m.min_stock_level)`
      : 'NULL::int';
    const maintenance = p['equipment.read']
      ? `(SELECT count(*)::int FROM equipment_maintenance_plans mp JOIN equipment e ON e.id = mp.equipment_id
           WHERE mp.is_active AND mp.next_due_at <= ${TODAY} + 7 AND e.status NOT IN ('retired', 'lost'))`
      : 'NULL::int';
    const [row] = await this.query<
      { approve: number | null; low_stock: number | null; maintenance: number | null }[]
    >(
      `SELECT ${approve} AS approve, ${lowStock} AS low_stock, ${maintenance} AS maintenance`,
      params.values,
    );
    return {
      workReportsToApprove: row?.approve ?? null,
      lowStock: row?.low_stock ?? null,
      maintenanceDue: row?.maintenance ?? null,
    };
  }

  private async activity(): Promise<ActivityLogEntry[]> {
    const page = await this.activityLog.list({ page: 1, pageSize: LIST_SIZE } as ActivityQuery);
    return page.data;
  }
}

const TODAY = `(now() AT TIME ZONE 'Europe/Budapest')::date`;
const MONTH_START = `(date_trunc('month', ${TODAY}::timestamp) AT TIME ZONE 'Europe/Budapest')`;

/** Bar heights relative to the largest amount, in decimal.js (amounts may be large). */
export function monthBars(
  rows: { month: string; revenue: string; expenses: string }[],
): DashboardMonth[] {
  const max = rows.reduce(
    (m, r) =>
      dec(r.revenue).greaterThan(m)
        ? dec(r.revenue)
        : dec(r.expenses).greaterThan(m)
          ? dec(r.expenses)
          : m,
    dec(0),
  );
  const share = (v: string) =>
    max.isZero() ? 0 : Math.round(dec(v).dividedBy(max).times(100).toNumber());
  return rows.map((r) => ({
    month: r.month,
    revenue: toFixedString(r.revenue),
    expenses: toFixedString(r.expenses),
    revenueShare: share(r.revenue),
    expensesShare: share(r.expenses),
  }));
}
