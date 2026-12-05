import type {
  PermissionKey,
  ReportColumn,
  ReportInfo,
  ReportKey,
  ReportRow,
} from '@buildflow/contracts';
import { dec, round, toFixedString } from '../../common/decimal/decimal.js';
import type { SqlParams } from '../../common/database/sql.js';

const TODAY = `(now() AT TIME ZONE 'Europe/Budapest')::date`;
const localDate = (ts: string) => `(${ts} AT TIME ZONE 'Europe/Budapest')::date`;

export interface ReportContext {
  params: SqlParams;
  /** Period placeholders (`$n::date`), for period reports. */
  from: string;
  to: string;
  /** Project placeholder, or null when not filtered. */
  projectId: string | null;
  /** The user may see money (finance.read). */
  finance: boolean;
  /** Row-level condition: the user holds `permission` for project alias `alias`. */
  projects(permission: PermissionKey, alias: string): string;
}

export interface Requirement {
  permission: PermissionKey;
  /** Company-wide figures: only with scope `all`. */
  all?: boolean;
}

export interface ReportDefinition extends ReportInfo {
  requires: Requirement[];
  columns(finance: boolean): ReportColumn[];
  sql(ctx: ReportContext): string;
  /** Computed columns, in decimal.js. */
  derive?(row: ReportRow): ReportRow;
}

const col = (
  key: string,
  label: string,
  type: ReportColumn['type'],
  total = false,
): ReportColumn => (total ? { key, label, type, total } : { key, label, type });

/** Months of the period, each clipped to it: m.month_start, m.month_end, m.month. */
const MONTHS = (ctx: ReportContext) => `(
  SELECT d::date AS month,
         greatest(d::date, ${ctx.from}) AS month_start,
         least((d + interval '1 month' - interval '1 day')::date, ${ctx.to}) AS month_end
    FROM generate_series(date_trunc('month', ${ctx.from}::timestamp), ${ctx.to}::timestamp, interval '1 month') AS d
) m`;

const projectFilter = (ctx: ReportContext, column: string) =>
  ctx.projectId ? `AND ${column} = ${ctx.projectId}` : '';

const percentOf = (part: string | null, whole: string | null): string | null => {
  if (part === null || whole === null || dec(whole).isZero()) return null;
  return toFixedString(round(dec(part).dividedBy(dec(whole)).times(100), 1), 1);
};

export const REPORTS: ReportDefinition[] = [
  // ------------------------------------------------------------------ projects
  {
    key: 'project-profitability',
    group: 'projects',
    title: 'Projektek jövedelmezősége',
    description:
      'Szerződéses érték, tervezett és tényleges költség, számlázás és befizetés projektenként.',
    filters: ['project'],
    requires: [{ permission: 'projects.read' }, { permission: 'finance.read' }],
    columns: () => [
      col('project_no', 'Projekt', 'text'),
      col('name', 'Név', 'text'),
      col('customer', 'Ügyfél', 'text'),
      col('status', 'Állapot', 'text'),
      col('contract_value', 'Szerződéses érték (nettó)', 'money', true),
      col('planned_cost', 'Tervezett költség', 'money', true),
      col('actual_cost', 'Tényleges költség', 'money', true),
      col('invoiced_net', 'Számlázott (nettó)', 'money', true),
      col('received', 'Befolyt (bruttó)', 'money', true),
      col('profit', 'Eredmény (számlázott − költség)', 'money', true),
      col('margin', 'Árrés %', 'percent'),
    ],
    sql: (ctx) => `
      SELECT p.project_no, p.name, c.name AS customer, s.name AS status,
             (SELECT sum(r.net_total) FROM quotations q JOIN quotation_revisions r ON r.id = q.accepted_revision_id
               WHERE q.project_id = p.id AND q.deleted_at IS NULL)::text AS contract_value,
             (SELECT sum(l.amount_net) FROM project_budgets b JOIN project_budget_lines l ON l.budget_id = b.id
               WHERE b.project_id = p.id AND b.status = 'active')::text AS planned_cost,
             (SELECT coalesce(sum(e.amount_net), 0) FROM project_cost_entries e WHERE e.project_id = p.id)::text AS actual_cost,
             (SELECT coalesce(sum(i.net), 0) FROM invoices i WHERE i.project_id = p.id AND i.status = 'issued')::text AS invoiced_net,
             (SELECT coalesce(sum(pm.amount), 0) FROM payments pm
               JOIN invoices pi ON pi.id = pm.invoice_id WHERE pi.project_id = p.id)::text AS received
        FROM projects p
        JOIN customers c ON c.id = p.customer_id
        JOIN project_statuses s ON s.id = p.status_id
       WHERE p.deleted_at IS NULL
         AND ${ctx.projects('projects.read', 'p')} AND ${ctx.projects('finance.read', 'p')}
         ${projectFilter(ctx, 'p.id')}
       ORDER BY p.project_no DESC`,
    derive: (row) => {
      const profit = toFixedString(
        dec(row['invoiced_net'] ?? '0').minus(dec(row['actual_cost'] ?? '0')),
      );
      return { ...row, profit, margin: percentOf(profit, row['invoiced_net'] ?? null) };
    },
  },
  {
    key: 'project-schedule',
    group: 'projects',
    title: 'Határidők teljesítése',
    description:
      'A tervezett és tényleges befejezés, a késés napokban és a feladatok állása. Az időszak a (tényleges vagy tervezett) befejezésre szűr.',
    filters: ['period', 'project'],
    requires: [{ permission: 'projects.read' }],
    columns: () => [
      col('project_no', 'Projekt', 'text'),
      col('name', 'Név', 'text'),
      col('status', 'Állapot', 'text'),
      col('planned_start', 'Tervezett kezdés', 'date'),
      col('planned_end', 'Tervezett befejezés', 'date'),
      col('actual_start', 'Tényleges kezdés', 'date'),
      col('actual_end', 'Tényleges befejezés', 'date'),
      col('delay_days', 'Késés (nap)', 'count'),
      col('tasks_done', 'Kész feladat', 'count', true),
      col('tasks_total', 'Összes feladat', 'count', true),
      col('tasks_overdue', 'Lejárt feladat', 'count', true),
    ],
    sql: (ctx) => `
      SELECT p.project_no, p.name, s.name AS status,
             p.planned_start::text, p.planned_end::text, p.actual_start::text, p.actual_end::text,
             (CASE WHEN p.planned_end IS NULL THEN NULL
                   WHEN p.actual_end IS NOT NULL THEN p.actual_end - p.planned_end
                   WHEN s.category <> 'closed' AND ${TODAY} > p.planned_end THEN ${TODAY} - p.planned_end
              END)::text AS delay_days,
             (SELECT count(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'completed')::text AS tasks_done,
             (SELECT count(*) FROM tasks t WHERE t.project_id = p.id AND t.status <> 'cancelled')::text AS tasks_total,
             (SELECT count(*) FROM tasks t WHERE t.project_id = p.id AND t.status NOT IN ('completed', 'cancelled')
                 AND t.due_date < ${TODAY})::text AS tasks_overdue
        FROM projects p JOIN project_statuses s ON s.id = p.status_id
       WHERE p.deleted_at IS NULL AND ${ctx.projects('projects.read', 'p')}
         AND coalesce(p.actual_end, p.planned_end) BETWEEN ${ctx.from} AND ${ctx.to}
         ${projectFilter(ctx, 'p.id')}
       ORDER BY coalesce(p.actual_end, p.planned_end), p.project_no`,
  },

  // ------------------------------------------------------------------ finance
  {
    key: 'monthly-finance',
    group: 'finance',
    title: 'Havi bevételek és kiadások',
    description:
      'Kiállított számlák, befizetések, könyvelt kiadások, kifizetések és bérköltség havonta.',
    filters: ['period'],
    requires: [{ permission: 'finance.read', all: true }],
    columns: () => [
      col('month', 'Hónap', 'month'),
      col('invoiced_net', 'Számlázott (nettó)', 'money', true),
      col('received', 'Befizetések', 'money', true),
      col('expenses_net', 'Kiadások (nettó)', 'money', true),
      col('paid_out', 'Kifizetések', 'money', true),
      col('labour_cost', 'Bérköltség (munkalapok)', 'money', true),
      col('cash_flow', 'Pénzforgalmi egyenleg', 'money', true),
    ],
    sql: (ctx) => `
      SELECT to_char(m.month, 'YYYY-MM') AS month,
             (SELECT coalesce(sum(i.net), 0) FROM invoices i WHERE i.status = 'issued'
                 AND i.issue_date BETWEEN m.month_start AND m.month_end)::text AS invoiced_net,
             (SELECT coalesce(sum(pm.amount), 0) FROM payments pm WHERE pm.direction = 'incoming'
                 AND pm.paid_on BETWEEN m.month_start AND m.month_end)::text AS received,
             (SELECT coalesce(sum(x.total_net), 0) FROM expenses x WHERE x.status = 'posted'
                 AND x.document_date BETWEEN m.month_start AND m.month_end)::text AS expenses_net,
             (SELECT coalesce(sum(pm.amount), 0) FROM payments pm WHERE pm.direction = 'outgoing'
                 AND pm.paid_on BETWEEN m.month_start AND m.month_end)::text AS paid_out,
             (SELECT coalesce(sum(e.amount_net), 0) FROM project_cost_entries e WHERE e.category = 'labor'
                 AND e.cost_date BETWEEN m.month_start AND m.month_end)::text AS labour_cost
        FROM ${MONTHS(ctx)}
       ORDER BY m.month`,
    derive: (row) => ({
      ...row,
      cash_flow: toFixedString(dec(row['received'] ?? '0').minus(dec(row['paid_out'] ?? '0'))),
    }),
  },
  {
    key: 'receivables',
    group: 'finance',
    title: 'Kintlévőségek',
    description: 'Ki nem egyenlített kimenő számlák, a lejárt napok számával.',
    filters: ['project'],
    requires: [{ permission: 'finance.read' }],
    columns: () => [
      col('invoice_number', 'Számlaszám', 'text'),
      col('customer', 'Ügyfél', 'text'),
      col('project_no', 'Projekt', 'text'),
      col('issue_date', 'Kelt', 'date'),
      col('due_date', 'Esedékes', 'date'),
      col('gross', 'Bruttó', 'money', true),
      col('paid', 'Fizetve', 'money', true),
      col('outstanding', 'Hátralék', 'money', true),
      col('days_overdue', 'Késés (nap)', 'count'),
    ],
    sql: (ctx) => `
      SELECT i.invoice_number, c.name AS customer, p.project_no, i.issue_date::text, i.due_date::text,
             i.gross::text, coalesce(pd.paid, 0)::text AS paid, (i.gross - coalesce(pd.paid, 0))::text AS outstanding,
             (CASE WHEN i.due_date < ${TODAY} THEN ${TODAY} - i.due_date END)::text AS days_overdue
        FROM invoices i
        JOIN customers c ON c.id = i.customer_id
        JOIN projects p ON p.id = i.project_id
        LEFT JOIN LATERAL (SELECT sum(amount) AS paid FROM payments WHERE invoice_id = i.id) pd ON TRUE
       WHERE i.status = 'issued' AND i.payment_status <> 'paid'
         AND ${ctx.projects('finance.read', 'p')}
         ${projectFilter(ctx, 'i.project_id')}
       ORDER BY i.due_date, i.invoice_number`,
  },

  // ------------------------------------------------------------------ resources
  {
    key: 'labour-hours',
    group: 'resources',
    title: 'Munkaórák dolgozónként',
    description: 'Jóváhagyott munkalapok órái, munkanapjai és projektjei az időszakban.',
    filters: ['period', 'project'],
    requires: [{ permission: 'work-reports.read' }],
    columns: (finance) => [
      col('employee', 'Dolgozó', 'text'),
      col('days', 'Munkanap', 'count', true),
      col('hours', 'Óra', 'hours', true),
      col('projects', 'Projektek', 'count'),
      ...(finance ? [col('labour_cost', 'Bérköltség', 'money', true)] : []),
    ],
    sql: (ctx) => `
      SELECT emp.full_name AS employee, count(DISTINCT w.report_date)::text AS days,
             sum(e.hours)::text AS hours, count(DISTINCT w.project_id)::text AS projects
             ${ctx.finance ? ', coalesce(sum(e.labor_cost), 0)::text AS labour_cost' : ''}
        FROM work_report_entries e
        JOIN work_reports w ON w.id = e.work_report_id
        JOIN employees emp ON emp.id = e.employee_id
        JOIN projects p ON p.id = w.project_id
       WHERE w.status = 'approved' AND w.report_date BETWEEN ${ctx.from} AND ${ctx.to}
         AND ${ctx.projects('work-reports.read', 'p')}
         ${projectFilter(ctx, 'w.project_id')}
       GROUP BY emp.id, emp.full_name
       ORDER BY emp.full_name`,
  },
  {
    key: 'material-consumption',
    group: 'resources',
    title: 'Anyagfelhasználás',
    description: 'Projektekre kiadott anyag (visszavételezéssel csökkentve) az időszakban.',
    filters: ['period', 'project'],
    requires: [{ permission: 'inventory.read' }],
    columns: () => [
      col('sku', 'Cikkszám', 'text'),
      col('name', 'Anyag', 'text'),
      col('unit', 'Egység', 'text'),
      col('quantity', 'Mennyiség', 'quantity'),
      col('value', 'Érték', 'money', true),
      col('projects', 'Projektek', 'count'),
    ],
    sql: (ctx) => `
      SELECT m.sku, m.name, u.symbol AS unit, sum(-mv.qty_delta)::text AS quantity,
             sum(CASE WHEN mv.qty_delta < 0 THEN mv.total_cost ELSE -mv.total_cost END)::text AS value,
             count(DISTINCT mv.project_id)::text AS projects
        FROM inventory_movements mv
        JOIN materials m ON m.id = mv.material_id
        JOIN units u ON u.id = m.unit_id
       WHERE mv.movement_type IN ('issue_to_project', 'return_from_project')
         AND ${localDate('mv.occurred_at')} BETWEEN ${ctx.from} AND ${ctx.to}
         ${projectFilter(ctx, 'mv.project_id')}
       GROUP BY m.id, m.sku, m.name, u.symbol
      HAVING sum(-mv.qty_delta) <> 0
       ORDER BY sum(CASE WHEN mv.qty_delta < 0 THEN mv.total_cost ELSE -mv.total_cost END) DESC, m.name`,
  },
  {
    key: 'inventory-value',
    group: 'resources',
    title: 'Készletérték',
    description: 'A raktárak mostani készlete anyagonként, átlagáron.',
    filters: [],
    requires: [{ permission: 'inventory.read' }],
    columns: () => [
      col('sku', 'Cikkszám', 'text'),
      col('name', 'Anyag', 'text'),
      col('unit', 'Egység', 'text'),
      col('on_hand', 'Készlet', 'quantity'),
      col('reserved', 'Foglalt', 'quantity'),
      col('avg_cost', 'Átlagár', 'money'),
      col('value', 'Érték', 'money', true),
    ],
    sql: () => `
      SELECT m.sku, m.name, u.symbol AS unit, sum(st.qty_on_hand)::text AS on_hand,
             sum(st.qty_reserved)::text AS reserved,
             round(sum(st.stock_value) / sum(st.qty_on_hand), 2)::text AS avg_cost,
             sum(st.stock_value)::text AS value
        FROM inventory_stocks st
        JOIN materials m ON m.id = st.material_id
        JOIN units u ON u.id = m.unit_id
       GROUP BY m.id, m.sku, m.name, u.symbol
      HAVING sum(st.qty_on_hand) > 0
       ORDER BY sum(st.stock_value) DESC, m.name`,
  },
  {
    key: 'low-stock',
    group: 'resources',
    title: 'Minimum alatti készlet',
    description: 'Aktív anyagok, amelyek összkészlete a beállított minimum alatt van.',
    filters: [],
    requires: [{ permission: 'inventory.read' }],
    columns: () => [
      col('sku', 'Cikkszám', 'text'),
      col('name', 'Anyag', 'text'),
      col('unit', 'Egység', 'text'),
      col('on_hand', 'Készlet', 'quantity'),
      col('reserved', 'Foglalt', 'quantity'),
      col('minimum', 'Minimum', 'quantity'),
      col('shortfall', 'Hiány', 'quantity'),
    ],
    sql: () => `
      SELECT m.sku, m.name, u.symbol AS unit, coalesce(s.on_hand, 0)::text AS on_hand,
             coalesce(s.reserved, 0)::text AS reserved, m.min_stock_level::text AS minimum,
             (m.min_stock_level - coalesce(s.on_hand, 0))::text AS shortfall
        FROM materials m
        JOIN units u ON u.id = m.unit_id
        LEFT JOIN (SELECT material_id, sum(qty_on_hand) AS on_hand, sum(qty_reserved) AS reserved
                     FROM inventory_stocks GROUP BY material_id) s ON s.material_id = m.id
       WHERE m.is_active AND m.min_stock_level > 0 AND coalesce(s.on_hand, 0) < m.min_stock_level
       ORDER BY m.name`,
  },
  {
    key: 'equipment-utilization',
    group: 'resources',
    title: 'Eszközkihasználtság',
    description:
      'Kiadott napok és kihasználtság az időszak napjaihoz mérve, munkalapon rögzített üzemórák, szervizköltség.',
    filters: ['period'],
    requires: [{ permission: 'equipment.read' }],
    columns: (finance) => [
      col('code', 'Kód', 'text'),
      col('name', 'Eszköz', 'text'),
      col('category', 'Kategória', 'text'),
      col('assigned_days', 'Kiadva (nap)', 'count', true),
      col('utilization', 'Kihasználtság %', 'percent'),
      col('usage_hours', 'Üzemóra', 'hours', true),
      ...(finance ? [col('service_cost', 'Szervizköltség', 'money', true)] : []),
    ],
    sql: (ctx) => `
      SELECT e.internal_code AS code, e.name, cat.name AS category,
             coalesce(a.days, 0)::text AS assigned_days,
             least(100, round(100.0 * coalesce(a.days, 0) / (${ctx.to} - ${ctx.from} + 1), 1))::text AS utilization,
             coalesce(h.hours, 0)::text AS usage_hours
             ${ctx.finance ? ', coalesce(sr.cost, 0)::text AS service_cost' : ''}
        FROM equipment e
        LEFT JOIN equipment_categories cat ON cat.id = e.category_id
        LEFT JOIN LATERAL (
          SELECT sum(greatest(0,
                   least(coalesce(${localDate('ea.returned_at')}, ${TODAY}), ${ctx.to})
                   - greatest(${localDate('ea.assigned_at')}, ${ctx.from}) + 1)) AS days
            FROM equipment_assignments ea WHERE ea.equipment_id = e.id) a ON TRUE
        LEFT JOIN LATERAL (
          SELECT sum(we.usage_hours) AS hours FROM work_report_equipment we
            JOIN work_reports w ON w.id = we.work_report_id
           WHERE we.equipment_id = e.id AND w.status = 'approved'
             AND w.report_date BETWEEN ${ctx.from} AND ${ctx.to}) h ON TRUE
        LEFT JOIN LATERAL (
          SELECT sum(r.cost_net) AS cost FROM equipment_service_records r
           WHERE r.equipment_id = e.id AND r.status <> 'cancelled'
             AND coalesce(r.performed_at, ${localDate('r.reported_at')}) BETWEEN ${ctx.from} AND ${ctx.to}) sr ON TRUE
       WHERE e.status NOT IN ('retired', 'lost') OR coalesce(a.days, 0) > 0
       ORDER BY coalesce(a.days, 0) DESC, e.name`,
  },

  // ------------------------------------------------------------------ sales
  {
    key: 'quotation-performance',
    group: 'sales',
    title: 'Ajánlatok sikeressége',
    description:
      'Az időszakban elküldött ajánlatok havonta: elfogadott, elutasított, nyitott, elfogadási arány és érték.',
    filters: ['period'],
    requires: [{ permission: 'quotations.read', all: true }],
    columns: () => [
      col('month', 'Hónap', 'month'),
      col('sent', 'Elküldve', 'count', true),
      col('accepted', 'Elfogadva', 'count', true),
      col('rejected', 'Elutasítva', 'count', true),
      col('open', 'Nyitott', 'count', true),
      col('acceptance_rate', 'Elfogadási arány %', 'percent'),
      col('sent_value', 'Ajánlott érték (nettó)', 'money', true),
      col('accepted_value', 'Elfogadott érték (nettó)', 'money', true),
    ],
    sql: (ctx) => `
      SELECT to_char(m.month, 'YYYY-MM') AS month,
             count(r.id)::text AS sent,
             count(r.id) FILTER (WHERE r.status = 'accepted')::text AS accepted,
             count(r.id) FILTER (WHERE r.status = 'rejected')::text AS rejected,
             count(r.id) FILTER (WHERE r.status IN ('sent', 'viewed'))::text AS open,
             coalesce(sum(r.net_total), 0)::text AS sent_value,
             coalesce(sum(r.net_total) FILTER (WHERE r.status = 'accepted'), 0)::text AS accepted_value
        FROM ${MONTHS(ctx)}
        LEFT JOIN quotation_revisions r
          ON r.sent_at IS NOT NULL AND ${localDate('r.sent_at')} BETWEEN m.month_start AND m.month_end
         AND EXISTS (SELECT 1 FROM quotations q WHERE q.id = r.quotation_id AND q.deleted_at IS NULL)
       GROUP BY m.month
       ORDER BY m.month`,
    derive: (row) => {
      const decided = dec(row['accepted'] ?? '0').plus(dec(row['rejected'] ?? '0'));
      return { ...row, acceptance_rate: percentOf(row['accepted'] ?? null, decided.toString()) };
    },
  },
  {
    key: 'pending-quotations',
    group: 'sales',
    title: 'Függő ajánlatok',
    description: 'Elküldött, még el nem fogadott vagy elutasított ajánlatok, a legrégebbi elöl.',
    filters: [],
    requires: [{ permission: 'quotations.read', all: true }],
    columns: () => [
      col('quotation_no', 'Ajánlat', 'text'),
      col('customer', 'Ügyfél', 'text'),
      col('title', 'Tárgy', 'text'),
      col('state', 'Állapot', 'text'),
      col('sent_on', 'Elküldve', 'date'),
      col('valid_until', 'Érvényes', 'date'),
      col('days_waiting', 'Várakozik (nap)', 'count'),
      col('net_total', 'Nettó', 'money', true),
    ],
    sql: () => `
      SELECT q.quotation_no, c.name AS customer, q.title,
             (CASE r.status WHEN 'viewed' THEN 'Megtekintve' ELSE 'Elküldve' END
               || CASE WHEN r.valid_until < ${TODAY} THEN ' (lejárt)' ELSE '' END) AS state,
             ${localDate('r.sent_at')}::text AS sent_on, r.valid_until::text,
             (${TODAY} - ${localDate('r.sent_at')})::text AS days_waiting, r.net_total::text
        FROM quotations q
        JOIN quotation_revisions r ON r.id = q.current_revision_id
        JOIN customers c ON c.id = q.customer_id
       WHERE q.deleted_at IS NULL AND r.status IN ('sent', 'viewed')
       ORDER BY r.sent_at, q.quotation_no`,
  },
];

export const REPORT_BY_KEY = new Map<ReportKey, ReportDefinition>(REPORTS.map((r) => [r.key, r]));
