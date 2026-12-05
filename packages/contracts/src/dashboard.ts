import type { CalendarItem } from './calendar.js';
import type { ProjectSummary } from './projects.js';
import type { ActivityLogEntry } from './reference.js';
import type { ProjectStatusCategory } from './reference.js';
import type { Task } from './tasks.js';

/** Start page data. Each part is present only when the user may see it. */
export interface DashboardSummary {
  projects: {
    byCategory: { category: ProjectStatusCategory; count: number }[];
    /** Running and contracted projects, most recently changed first. */
    active: ProjectSummary[];
    /** Planned end date passed, not closed or cancelled. */
    late: ProjectSummary[];
  } | null;
  tasks: {
    /** Open tasks assigned to the user's employee record, soonest due first. */
    mine: Task[];
    overdueCount: number;
    dueThisWeekCount: number;
  } | null;
  /** Calendar events of the next seven days (calendar.read). */
  agenda: CalendarItem[] | null;
  /** Company-wide quotation figures (quotations.read, scope all). */
  quotations: {
    pendingCount: number;
    pendingValue: string;
    acceptedThisMonthCount: number;
    acceptedThisMonthValue: string;
    /** Oldest waiting first. */
    pending: DashboardQuotation[];
  } | null;
  /** Company-wide money (finance.read, scope all). */
  finance: {
    /** The last six months, this one included. */
    months: DashboardMonth[];
    receivables: string;
    overdueReceivables: string;
    overdueInvoiceCount: number;
  } | null;
  /** Things waiting for someone; a count is null when the user may not see it. */
  attention: {
    workReportsToApprove: number | null;
    lowStock: number | null;
    maintenanceDue: number | null;
  };
  /** The latest changes (activity-log.read). */
  activity: ActivityLogEntry[] | null;
}

export interface DashboardQuotation {
  id: string;
  quotationNo: string;
  customerName: string;
  title: string;
  sentOn: string;
  netTotal: string;
}

export interface DashboardMonth {
  /** `YYYY-MM` */
  month: string;
  revenue: string;
  expenses: string;
  /** Bar heights, 0–100, relative to the largest value of the six months. */
  revenueShare: number;
  expensesShare: number;
}
