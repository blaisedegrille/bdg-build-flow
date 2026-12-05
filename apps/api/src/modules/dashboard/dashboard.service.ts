import { Injectable } from '@nestjs/common';
import type { DashboardSummary, ProjectStatusCategory, ProjectSummary } from '@buildflow/contracts';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams } from '../../common/database/sql.js';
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
  ) {}

  async summary(user: AuthUser): Promise<DashboardSummary> {
    const [projects, tasks] = await Promise.all([
      user.permissions['projects.read'] ? this.projects(user) : null,
      user.permissions['tasks.read'] ? this.taskSummary(user) : null,
    ]);
    return { projects, tasks };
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
}
