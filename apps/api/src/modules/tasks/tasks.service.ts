import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { ListResponse, PermissionKey, Priority, Task, TaskStatus } from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams, clean, searchCondition } from '../../common/database/sql.js';
import { StaleVersionProblem, ValidationProblem } from '../../common/errors/problem.exception.js';
import { pageOffset, parseSort, toListResponse } from '../../common/pagination/pagination.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectAccessPolicy } from '../access-control/project-access.policy.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService, diffChanges } from '../activity-log/activity-log.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { checkPeriod } from '../projects/projects.service.js';
import { rankBetween, spreadRanks } from './board-rank.js';
import {
  type CreateTaskDto,
  type MoveTaskDto,
  type TaskQueryDto,
  type UpdateTaskDto,
  parseStatuses,
} from './tasks.dto.js';

interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: Priority;
  start_date: string | null;
  due_date: string | null;
  completed_at: Date | null;
  created_at: Date;
  updated_at: Date;
  version: number;
  project_id: string | null;
  project_no: string | null;
  project_name: string | null;
  phase_id: string | null;
  phase_name: string | null;
  assignees: { id: string; fullName: string }[];
  board_rank: string;
  checklist_done: number;
  checklist_total: number;
  comment_count: number;
}

const SELECT = `
  SELECT t.id, t.title, t.description, t.status, t.priority, t.start_date, t.due_date, t.completed_at,
         t.created_at, t.updated_at, t.version,
         p.id AS project_id, p.project_no, p.name AS project_name,
         ph.id AS phase_id, ph.name AS phase_name,
         coalesce((SELECT json_agg(json_build_object('id', e.id, 'fullName', e.full_name) ORDER BY e.full_name)
                     FROM task_assignees ta JOIN employees e ON e.id = ta.employee_id
                    WHERE ta.task_id = t.id), '[]') AS assignees,
         t.board_rank,
         (SELECT count(*) FILTER (WHERE ci.is_done) FROM task_checklist_items ci WHERE ci.task_id = t.id)::int AS checklist_done,
         (SELECT count(*) FROM task_checklist_items ci WHERE ci.task_id = t.id)::int AS checklist_total,
         (SELECT count(*) FROM task_comments tc WHERE tc.task_id = t.id AND tc.deleted_at IS NULL)::int AS comment_count`;

const FROM = `
    FROM tasks t
    LEFT JOIN projects p ON p.id = t.project_id
    LEFT JOIN project_phases ph ON ph.id = t.phase_id`;

const SORTABLE = {
  dueDate: 't.due_date',
  priority: "array_position(ARRAY['urgent','high','normal','low'], t.priority)",
  status: "array_position(ARRAY['todo','in_progress','review','completed','cancelled'], t.status)",
  title: 't.title',
  createdAt: 't.created_at',
  updatedAt: 't.updated_at',
  project: 'p.project_no',
  board: 't.board_rank',
} as const;

const OPEN: TaskStatus[] = ['todo', 'in_progress', 'review'];

export function toTask(r: TaskRow): Task {
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    status: r.status,
    priority: r.priority,
    project:
      r.project_id && r.project_no
        ? { id: r.project_id, projectNo: r.project_no, name: r.project_name ?? '' }
        : null,
    phase: r.phase_id ? { id: r.phase_id, name: r.phase_name ?? '' } : null,
    startDate: r.start_date,
    dueDate: r.due_date,
    completedAt: r.completed_at?.toISOString() ?? null,
    assignees: r.assignees,
    boardRank: r.board_rank,
    checklist: { done: r.checklist_done, total: r.checklist_total },
    commentCount: r.comment_count,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
    version: r.version,
  };
}

/**
 * Tasks. A task is visible under `permission` when its project is (ProjectAccessPolicy) or
 * when it is assigned to the user's employee record. Tasks of deleted projects are hidden.
 */
@Injectable()
export class TasksService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly access: ProjectAccessPolicy,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
    private readonly notifications: NotificationsService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  /** SQL condition on `t` (tasks) and `p` (its project, left-joined). */
  visibility(user: AuthUser, permission: PermissionKey, params: SqlParams): string {
    const scope = user.permissions[permission];
    if (!scope) return 'FALSE';
    const live = '(t.project_id IS NULL OR p.deleted_at IS NULL)';
    if (scope === 'all') return live;
    const viaProject = `(t.project_id IS NOT NULL AND ${this.access.condition(user, permission, 'p', params)})`;
    const assigned = user.employeeId
      ? `EXISTS (SELECT 1 FROM task_assignees v_ta WHERE v_ta.task_id = t.id AND v_ta.employee_id = ${params.add(user.employeeId)})`
      : 'FALSE';
    return `(${live} AND (${viaProject} OR ${assigned}))`;
  }

  async list(user: AuthUser, q: TaskQueryDto): Promise<ListResponse<Task>> {
    const params = new SqlParams();
    const where = [this.visibility(user, 'tasks.read', params)];
    if (q.projectId) where.push(`t.project_id = ${params.add(q.projectId)}`);
    if (q.phaseId) where.push(`t.phase_id = ${params.add(q.phaseId)}`);
    const statuses = parseStatuses(q.status);
    if (statuses.length > 0) where.push(`t.status = ANY(${params.add(statuses)}::text[])`);
    if (q.priority) where.push(`t.priority = ${params.add(q.priority)}`);
    if (q.assignee) {
      const employeeId = q.assignee === 'me' ? user.employeeId : q.assignee;
      where.push(
        employeeId
          ? `EXISTS (SELECT 1 FROM task_assignees f_ta WHERE f_ta.task_id = t.id AND f_ta.employee_id = ${params.add(employeeId)})`
          : 'FALSE',
      );
    }
    if (q.due) {
      const open = `t.status = ANY(${params.add(OPEN)}::text[])`;
      if (q.due === 'overdue') where.push(`${open} AND t.due_date < current_date`);
      if (q.due === 'today') where.push(`${open} AND t.due_date = current_date`);
      if (q.due === 'week')
        where.push(`${open} AND t.due_date BETWEEN current_date AND current_date + 7`);
    }
    if (q.search?.trim()) where.push(searchCondition('t.title', q.search, params));
    if (q.completedWithinDays !== undefined) {
      where.push(
        `(t.status <> 'completed' OR t.completed_at >= now() - make_interval(days => ${params.add(q.completedWithinDays)}))`,
      );
    }

    const order = parseSort(q.sort, SORTABLE, [
      { column: SORTABLE.status, direction: 'ASC' },
      { column: 't.due_date', direction: 'ASC' },
    ])
      .map((t) => `${t.column} ${t.direction} NULLS LAST`)
      .join(', ');
    const whereSql = where.join(' AND ');
    const countValues = [...params.values];
    const rows = await this.query<TaskRow[]>(
      `${SELECT} ${FROM} WHERE ${whereSql}
        ORDER BY ${order}, t.created_at, t.id
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    const [count] = await this.query<{ count: string }[]>(
      `SELECT count(*) ${FROM} WHERE ${whereSql}`,
      countValues,
    );
    return toListResponse(rows.map(toTask), Number(count?.count ?? 0), q);
  }

  async get(user: AuthUser, id: string, permission: PermissionKey = 'tasks.read'): Promise<Task> {
    const params = new SqlParams();
    const idParam = params.add(id);
    const [row] = await this.query<TaskRow[]>(
      `${SELECT} ${FROM} WHERE t.id = ${idParam} AND ${this.visibility(user, permission, params)}`,
      params.values,
    );
    if (!row) {
      // Visible but not changeable: 403, otherwise 404 so existence is not revealed.
      if (permission !== 'tasks.read') {
        await this.get(user, id, 'tasks.read');
        throw new ForbiddenException('You may not change this task.');
      }
      throw new NotFoundException('Task not found.');
    }
    return toTask(row);
  }

  @Transactional()
  async create(user: AuthUser, dto: CreateTaskDto): Promise<Task> {
    checkPeriod(dto.startDate, dto.dueDate, 'dueDate');
    const projectId = dto.projectId ?? null;
    if (projectId) await this.access.assertCanAccess(user, projectId, 'tasks.manage');
    if (dto.phaseId) await this.assertPhase(dto.phaseId, projectId);
    let assigneeIds = dto.assigneeIds ?? [];
    // Users limited to their own work keep their personal tasks assigned to themselves.
    if (!projectId && user.permissions['tasks.manage'] !== 'all') {
      if (!user.employeeId) {
        throw new ValidationProblem([
          { field: 'projectId', code: 'required', message: 'Choose a project.' },
        ]);
      }
      if (!assigneeIds.includes(user.employeeId)) assigneeIds = [...assigneeIds, user.employeeId];
    }
    if (assigneeIds.length > 0) await this.assertEmployees(assigneeIds);

    const status = dto.status ?? 'todo';
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO tasks (project_id, phase_id, title, description, status, priority, start_date, due_date,
                          completed_at, created_by, updated_by, board_rank)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $11) RETURNING id`,
      [
        projectId,
        dto.phaseId ?? null,
        dto.title.trim(),
        clean(dto.description) ?? null,
        status,
        dto.priority ?? 'normal',
        dto.startDate ?? null,
        dto.dueDate ?? null,
        status === 'completed' ? new Date() : null,
        this.context.userId,
        await this.bottomRank(status),
      ],
    );
    const id = row!.id;
    await this.setAssignees(id, assigneeIds);
    const task = await this.load(id);
    await this.activity.record({
      action: 'task.created',
      entityType: 'task',
      entityId: id,
      projectId,
      summary: `Új feladat: ${task.title}`,
    });
    await this.notifyAssigned(task, assigneeIds);
    return task;
  }

  @Transactional()
  async update(user: AuthUser, id: string, dto: UpdateTaskDto): Promise<Task> {
    const before = await this.get(user, id, 'tasks.manage');
    const [locked] = await this.query<{ version: number }[]>(
      'SELECT version FROM tasks WHERE id = $1 FOR UPDATE',
      [id],
    );
    if (locked?.version !== dto.version) throw new StaleVersionProblem();

    const projectId = dto.projectId === undefined ? (before.project?.id ?? null) : dto.projectId;
    if (
      dto.projectId !== undefined &&
      dto.projectId !== (before.project?.id ?? null) &&
      dto.projectId
    ) {
      await this.access.assertCanAccess(user, dto.projectId, 'tasks.manage');
    }
    // Moving to another project drops the old project's phase unless a new one is given.
    const phaseId =
      dto.phaseId !== undefined
        ? dto.phaseId
        : projectId !== (before.project?.id ?? null)
          ? null
          : (before.phase?.id ?? null);
    if (phaseId && phaseId !== before.phase?.id) await this.assertPhase(phaseId, projectId);
    checkPeriod(
      dto.startDate === undefined ? before.startDate : dto.startDate,
      dto.dueDate === undefined ? before.dueDate : dto.dueDate,
      'dueDate',
    );
    if (dto.assigneeIds) {
      const added = dto.assigneeIds.filter((a) => !before.assignees.some((x) => x.id === a));
      if (added.length > 0) await this.assertEmployees(added);
    }

    const params = new SqlParams();
    const sets: string[] = [];
    const set = (column: string, value: unknown): void => {
      if (value !== undefined) sets.push(`${column} = ${params.add(value)}`);
    };
    set('title', dto.title?.trim());
    set('description', clean(dto.description));
    set('project_id', projectId);
    set('phase_id', phaseId);
    set('priority', dto.priority);
    set('start_date', dto.startDate);
    set('due_date', dto.dueDate);
    if (dto.status && dto.status !== before.status) {
      set('status', dto.status);
      set('completed_at', dto.status === 'completed' ? new Date() : null);
      set('board_rank', await this.bottomRank(dto.status));
    }
    set('updated_by', this.context.userId);
    await this.query(
      `UPDATE tasks SET ${sets.join(', ')}, version = version + 1 WHERE id = ${params.add(id)}`,
      params.values,
    );
    if (dto.assigneeIds) await this.setAssignees(id, dto.assigneeIds);

    const after = await this.load(id);
    await this.activity.record({
      action:
        dto.status === 'completed' && before.status !== 'completed'
          ? 'task.completed'
          : 'task.updated',
      entityType: 'task',
      entityId: id,
      projectId: after.project?.id ?? null,
      summary: `Feladat módosítva: ${after.title}`,
      changes: diffChanges(taskSnapshot(before), taskSnapshot(after)),
    });
    if (dto.assigneeIds) {
      const had = new Set(before.assignees.map((a) => a.id));
      await this.notifyAssigned(
        after,
        dto.assigneeIds.filter((e) => !had.has(e)),
      );
    }
    return after;
  }

  /** Tells newly assigned people (not the one who assigned them). */
  private async notifyAssigned(task: Task, employeeIds: string[]): Promise<void> {
    if (task.status === 'completed' || task.status === 'cancelled') return;
    await this.notifications.toEmployees(employeeIds, {
      type: 'task.assigned',
      title: `Új feladat: ${task.title}`,
      body: task.project ? `${task.project.projectNo} · ${task.project.name}` : null,
      entityType: 'task',
      entityId: task.id,
      projectId: task.project?.id ?? null,
    });
  }

  @Transactional()
  async remove(user: AuthUser, id: string): Promise<void> {
    const task = await this.get(user, id, 'tasks.manage');
    await this.query('DELETE FROM tasks WHERE id = $1', [id]);
    await this.activity.record({
      action: 'task.deleted',
      entityType: 'task',
      entityId: id,
      projectId: task.project?.id ?? null,
      summary: `Feladat törölve: ${task.title}`,
    });
  }

  /**
   * Moves a task on the board: into a status column, between the cards it lands between.
   * If those two share a rank (old data), the column is renumbered first.
   */
  @Transactional()
  async move(user: AuthUser, id: string, dto: MoveTaskDto): Promise<Task> {
    const before = await this.get(user, id, 'tasks.manage');
    const [locked] = await this.query<{ version: number }[]>(
      'SELECT version FROM tasks WHERE id = $1 FOR UPDATE',
      [id],
    );
    if (locked?.version !== dto.version) throw new StaleVersionProblem();
    if (dto.afterId === id || dto.beforeId === id) {
      throw new ValidationProblem([
        { field: 'afterId', code: 'self', message: 'A task cannot be its own neighbour.' },
      ]);
    }
    const rankOf = async (field: string, taskId?: string | null): Promise<string | null> => {
      if (!taskId) return null;
      const [r] = await this.query<{ board_rank: string }[]>(
        'SELECT board_rank FROM tasks WHERE id = $1',
        [taskId],
      );
      if (!r) throw new ValidationProblem([{ field, code: 'unknown', message: 'Unknown task.' }]);
      return r.board_rank;
    };
    let low = await rankOf('afterId', dto.afterId);
    let high = await rankOf('beforeId', dto.beforeId);
    if (low !== null && high !== null && low >= high) {
      await this.renumber(dto.status, id);
      low = await rankOf('afterId', dto.afterId);
      high = await rankOf('beforeId', dto.beforeId);
      if (low! >= high!) {
        throw new ValidationProblem([
          { field: 'beforeId', code: 'order', message: 'The cards are in the other order.' },
        ]);
      }
    }
    const statusChanged = dto.status !== before.status;
    await this.query(
      `UPDATE tasks SET status = $2, board_rank = $3, updated_by = $4, version = version + 1,
              completed_at = CASE WHEN $2 = 'completed' THEN coalesce(completed_at, now()) ELSE NULL END
        WHERE id = $1`,
      [id, dto.status, rankBetween(low, high), this.context.userId],
    );
    const after = await this.load(id);
    if (statusChanged) {
      await this.activity.record({
        action: dto.status === 'completed' ? 'task.completed' : 'task.updated',
        entityType: 'task',
        entityId: id,
        projectId: after.project?.id ?? null,
        summary: `Feladat áthelyezve: ${after.title}`,
        changes: diffChanges(taskSnapshot(before), taskSnapshot(after)),
      });
    }
    return after;
  }

  /** A rank below every task of the status column. */
  private async bottomRank(status: TaskStatus): Promise<string> {
    const [r] = await this.query<{ max: string | null }[]>(
      'SELECT max(board_rank) AS max FROM tasks WHERE status = $1',
      [status],
    );
    return rankBetween(r?.max ?? null, null);
  }

  /** Gives a column's tasks distinct, evenly spaced ranks, keeping their order. */
  private async renumber(status: TaskStatus, exceptId: string): Promise<void> {
    const rows = await this.query<{ id: string }[]>(
      `SELECT id FROM tasks WHERE status = $1 AND id <> $2 ORDER BY board_rank, created_at, id`,
      [status, exceptId],
    );
    if (rows.length === 0) return;
    await this.query(
      `UPDATE tasks t SET board_rank = v.rank
         FROM unnest($1::uuid[], $2::text[]) AS v (id, rank) WHERE t.id = v.id`,
      [rows.map((r) => r.id), spreadRanks(rows.length)],
    );
  }

  private async load(id: string): Promise<Task> {
    const [row] = await this.query<TaskRow[]>(`${SELECT} ${FROM} WHERE t.id = $1`, [id]);
    if (!row) throw new NotFoundException('Task not found.');
    return toTask(row);
  }

  private async setAssignees(taskId: string, employeeIds: string[]): Promise<void> {
    await this.query('DELETE FROM task_assignees WHERE task_id = $1', [taskId]);
    if (employeeIds.length > 0) {
      await this.query(
        'INSERT INTO task_assignees (task_id, employee_id) SELECT $1, unnest($2::uuid[])',
        [taskId, employeeIds],
      );
    }
  }

  private async assertPhase(phaseId: string, projectId: string | null): Promise<void> {
    const [row] = projectId
      ? await this.query<unknown[]>(
          'SELECT 1 FROM project_phases WHERE id = $1 AND project_id = $2',
          [phaseId, projectId],
        )
      : [];
    if (!row) {
      throw new ValidationProblem([
        {
          field: 'phaseId',
          code: 'notFound',
          message: 'This phase does not belong to the project.',
        },
      ]);
    }
  }

  private async assertEmployees(ids: string[]): Promise<void> {
    const rows = await this.query<unknown[]>(
      'SELECT 1 FROM employees WHERE id = ANY($1::uuid[]) AND is_active',
      [ids],
    );
    if (rows.length !== new Set(ids).size) {
      throw new ValidationProblem([
        { field: 'assigneeIds', code: 'notFound', message: 'Unknown or inactive employee.' },
      ]);
    }
  }
}

function taskSnapshot(t: Task): Record<string, unknown> {
  return {
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    project: t.project?.projectNo ?? null,
    phase: t.phase?.name ?? null,
    startDate: t.startDate,
    dueDate: t.dueDate,
    assignees: t.assignees.map((a) => a.fullName),
  };
}
