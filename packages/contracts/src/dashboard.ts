import type { ProjectSummary } from './projects.js';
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
}
