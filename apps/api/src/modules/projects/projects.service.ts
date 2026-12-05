import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  ListResponse,
  PhaseStatus,
  PhaseTemplate,
  Priority,
  Project,
  ProjectMember,
  ProjectPhase,
  ProjectStatusCategory,
  ProjectStatusChange,
  ProjectSummary,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams, clean, searchCondition } from '../../common/database/sql.js';
import {
  BusinessRuleProblem,
  ConflictProblem,
  StaleVersionProblem,
  ValidationProblem,
} from '../../common/errors/problem.exception.js';
import { pageOffset, parseSort, toListResponse } from '../../common/pagination/pagination.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectAccessPolicy } from '../access-control/project-access.policy.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService, diffChanges } from '../activity-log/activity-log.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NumberingService } from '../numbering/numbering.service.js';
import {
  type AddProjectMemberDto,
  type ChangeProjectStatusDto,
  type CreatePhaseDto,
  type CreateProjectDto,
  type ProjectQueryDto,
  type ReorderPhasesDto,
  type UpdatePhaseDto,
  type UpdateProjectDto,
  parseCategories,
} from './projects.dto.js';

export const PROJECT_NUMBER = { key: 'project', prefix: 'PR' } as const;

interface SummaryRow {
  id: string;
  project_no: string;
  name: string;
  priority: Priority;
  site_city: string | null;
  planned_start: string | null;
  planned_end: string | null;
  updated_at: Date;
  customer_id: string;
  customer_name: string;
  status_id: string;
  status_name: string;
  status_category: ProjectStatusCategory;
  status_color: string;
  manager_id: string | null;
  manager_name: string | null;
}

interface ProjectRow extends SummaryRow {
  description: string | null;
  site_postal_code: string | null;
  site_street: string | null;
  site_contact_name: string | null;
  site_contact_phone: string | null;
  site_contact_email: string | null;
  actual_start: string | null;
  actual_end: string | null;
  currency: string;
  created_at: Date;
  version: number;
}

export const SUMMARY_SELECT = `
  SELECT p.id, p.project_no, p.name, p.priority, p.site_city, p.planned_start, p.planned_end, p.updated_at,
         c.id AS customer_id, c.name AS customer_name,
         s.id AS status_id, s.name AS status_name, s.category AS status_category, s.color AS status_color,
         m.id AS manager_id, m.full_name AS manager_name`;

export const SUMMARY_FROM = `
    FROM projects p
    JOIN customers c ON c.id = p.customer_id
    JOIN project_statuses s ON s.id = p.status_id
    LEFT JOIN employees m ON m.id = p.manager_employee_id`;

export function toProjectSummary(r: SummaryRow): ProjectSummary {
  return {
    id: r.id,
    projectNo: r.project_no,
    name: r.name,
    customer: { id: r.customer_id, name: r.customer_name },
    status: {
      id: r.status_id,
      name: r.status_name,
      category: r.status_category,
      color: r.status_color,
    },
    priority: r.priority,
    manager: r.manager_id ? { id: r.manager_id, fullName: r.manager_name ?? '' } : null,
    siteCity: r.site_city,
    plannedStart: r.planned_start,
    plannedEnd: r.planned_end,
    updatedAt: r.updated_at.toISOString(),
  };
}

const SORTABLE = {
  projectNo: 'p.project_no',
  name: 'p.name',
  customer: 'c.name',
  status: 's.sort_order',
  plannedStart: 'p.planned_start',
  plannedEnd: 'p.planned_end',
  updatedAt: 'p.updated_at',
  priority: "array_position(ARRAY['urgent','high','normal','low'], p.priority)",
} as const;

/** End dates must not come before start dates; the database checks it too. */
export function checkPeriod(
  start: string | null | undefined,
  end: string | null | undefined,
  endField: string,
): void {
  if (start && end && end < start) {
    throw new ValidationProblem([
      { field: endField, code: 'beforeStart', message: 'Must not be before the start date.' },
    ]);
  }
}

@Injectable()
export class ProjectsService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly access: ProjectAccessPolicy,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
    private readonly numbering: NumberingService,
    private readonly notifications: NotificationsService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  private get userId(): string | null {
    return this.context.userId;
  }

  // ---------------------------------------------------------------- projects

  async list(user: AuthUser, q: ProjectQueryDto): Promise<ListResponse<ProjectSummary>> {
    const params = new SqlParams();
    const where = [
      'p.deleted_at IS NULL',
      this.access.condition(user, 'projects.read', 'p', params),
    ];
    if (q.mine === 'true') {
      where.push(
        this.access.condition(
          { ...user, permissions: { 'projects.read': 'assigned' } },
          'projects.read',
          'p',
          params,
        ),
      );
    }
    if (q.statusId) where.push(`p.status_id = ${params.add(q.statusId)}`);
    const categories = parseCategories(q.category);
    if (categories.length > 0) where.push(`s.category = ANY(${params.add(categories)}::text[])`);
    if (q.customerId) where.push(`p.customer_id = ${params.add(q.customerId)}`);
    if (q.managerId) where.push(`p.manager_employee_id = ${params.add(q.managerId)}`);
    if (q.priority) where.push(`p.priority = ${params.add(q.priority)}`);
    if (q.search?.trim()) {
      const term = q.search.trim();
      where.push(`(${searchCondition('p.name', term, params)}
        OR ${searchCondition('c.name', term, params)}
        OR ${searchCondition('p.project_no', term, params)}
        OR ${searchCondition("coalesce(p.site_city, '')", term, params)})`);
    }
    const order = parseSort(q.sort, SORTABLE, [{ column: 'p.updated_at', direction: 'DESC' }])
      .map((t) => `${t.column} ${t.direction} NULLS LAST`)
      .join(', ');
    const whereSql = where.join(' AND ');
    const countValues = [...params.values];
    const rows = await this.query<SummaryRow[]>(
      `${SUMMARY_SELECT} ${SUMMARY_FROM}
        WHERE ${whereSql}
        ORDER BY ${order}, p.id
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    const [count] = await this.query<{ count: string }[]>(
      `SELECT count(*) ${SUMMARY_FROM} WHERE ${whereSql}`,
      countValues,
    );
    return toListResponse(rows.map(toProjectSummary), Number(count?.count ?? 0), q);
  }

  async get(user: AuthUser, id: string): Promise<Project> {
    await this.access.assertCanAccess(user, id, 'projects.read');
    return this.load(id);
  }

  private async load(id: string): Promise<Project> {
    const [row] = await this.query<ProjectRow[]>(
      `${SUMMARY_SELECT}, p.description, p.site_postal_code, p.site_street, p.site_contact_name,
              p.site_contact_phone, p.site_contact_email, p.actual_start, p.actual_end, p.currency,
              p.created_at, p.version
       ${SUMMARY_FROM}
        WHERE p.id = $1 AND p.deleted_at IS NULL`,
      [id],
    );
    if (!row) throw new NotFoundException('Project not found.');
    const [members, [counts]] = await Promise.all([
      this.members(id),
      this.query<{ open: number; overdue: number; completed: number }[]>(
        `SELECT count(*) FILTER (WHERE status IN ('todo', 'in_progress', 'review'))::int AS open,
                count(*) FILTER (WHERE status IN ('todo', 'in_progress', 'review') AND due_date < current_date)::int AS overdue,
                count(*) FILTER (WHERE status = 'completed')::int AS completed
           FROM tasks WHERE project_id = $1`,
        [id],
      ),
    ]);
    return {
      ...toProjectSummary(row),
      description: row.description,
      siteAddress: {
        postalCode: row.site_postal_code,
        city: row.site_city,
        street: row.site_street,
      },
      siteContact: {
        name: row.site_contact_name,
        phone: row.site_contact_phone,
        email: row.site_contact_email,
      },
      actualStart: row.actual_start,
      actualEnd: row.actual_end,
      currency: row.currency,
      members,
      taskCounts: counts ?? { open: 0, overdue: 0, completed: 0 },
      createdAt: row.created_at.toISOString(),
      version: row.version,
    };
  }

  private async members(projectId: string): Promise<ProjectMember[]> {
    const rows = await this.query<
      {
        employee_id: string;
        full_name: string;
        trade: string | null;
        project_role: string | null;
        assigned_from: string | null;
        assigned_to: string | null;
      }[]
    >(
      `SELECT pm.employee_id, e.full_name, e.trade, pm.project_role, pm.assigned_from, pm.assigned_to
         FROM project_members pm JOIN employees e ON e.id = pm.employee_id
        WHERE pm.project_id = $1 ORDER BY e.full_name`,
      [projectId],
    );
    return rows.map((r) => ({
      employeeId: r.employee_id,
      fullName: r.full_name,
      trade: r.trade,
      projectRole: r.project_role,
      assignedFrom: r.assigned_from,
      assignedTo: r.assigned_to,
    }));
  }

  @Transactional()
  async create(dto: CreateProjectDto): Promise<Project> {
    checkPeriod(dto.plannedStart, dto.plannedEnd, 'plannedEnd');
    await this.assertCustomer(dto.customerId);
    if (dto.managerEmployeeId)
      await this.assertEmployees([dto.managerEmployeeId], 'managerEmployeeId');
    if (dto.memberIds?.length) await this.assertEmployees(dto.memberIds, 'memberIds');
    const statusId = dto.statusId ?? (await this.defaultStatusId());
    await this.assertStatus(statusId);

    const projectNo = await this.numbering.next(PROJECT_NUMBER);
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO projects (project_no, name, description, customer_id, site_postal_code, site_city, site_street,
                             site_contact_name, site_contact_phone, site_contact_email, manager_employee_id,
                             status_id, priority, planned_start, planned_end, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $16) RETURNING id`,
      [
        projectNo,
        dto.name.trim(),
        clean(dto.description) ?? null,
        dto.customerId,
        clean(dto.siteAddress?.postalCode) ?? null,
        clean(dto.siteAddress?.city) ?? null,
        clean(dto.siteAddress?.street) ?? null,
        clean(dto.siteContact?.name) ?? null,
        clean(dto.siteContact?.phone) ?? null,
        clean(dto.siteContact?.email) ?? null,
        dto.managerEmployeeId ?? null,
        statusId,
        dto.priority ?? 'normal',
        dto.plannedStart ?? null,
        dto.plannedEnd ?? null,
        this.userId,
      ],
    );
    const id = row!.id;
    await this.query(
      'INSERT INTO project_status_history (project_id, to_status_id, changed_by) VALUES ($1, $2, $3)',
      [id, statusId, this.userId],
    );
    for (const employeeId of dto.memberIds ?? []) {
      await this.query(
        'INSERT INTO project_members (project_id, employee_id, created_by) VALUES ($1, $2, $3)',
        [id, employeeId, this.userId],
      );
    }
    const project = await this.load(id);
    await this.activity.record({
      action: 'project.created',
      entityType: 'project',
      entityId: id,
      projectId: id,
      summary: `Új projekt: ${project.projectNo} ${project.name}`,
    });
    return project;
  }

  @Transactional()
  async update(user: AuthUser, id: string, dto: UpdateProjectDto): Promise<Project> {
    await this.access.assertCanAccess(user, id, 'projects.update');
    const before = await this.lockAndCheck(id, dto.version);
    checkPeriod(
      dto.plannedStart === undefined ? before.plannedStart : dto.plannedStart,
      dto.plannedEnd === undefined ? before.plannedEnd : dto.plannedEnd,
      'plannedEnd',
    );
    checkPeriod(
      dto.actualStart === undefined ? before.actualStart : dto.actualStart,
      dto.actualEnd === undefined ? before.actualEnd : dto.actualEnd,
      'actualEnd',
    );
    if (dto.customerId && dto.customerId !== before.customer.id)
      await this.assertCustomer(dto.customerId);
    if (dto.managerEmployeeId && dto.managerEmployeeId !== before.manager?.id) {
      await this.assertEmployees([dto.managerEmployeeId], 'managerEmployeeId');
    }

    const params = new SqlParams();
    const sets: string[] = [];
    const set = (column: string, value: unknown): void => {
      if (value !== undefined) sets.push(`${column} = ${params.add(value)}`);
    };
    set('name', dto.name?.trim());
    set('description', clean(dto.description));
    set('customer_id', dto.customerId);
    set('manager_employee_id', dto.managerEmployeeId);
    set('priority', dto.priority);
    set('planned_start', dto.plannedStart);
    set('planned_end', dto.plannedEnd);
    set('actual_start', dto.actualStart);
    set('actual_end', dto.actualEnd);
    if (dto.siteAddress) {
      set('site_postal_code', clean(dto.siteAddress.postalCode));
      set('site_city', clean(dto.siteAddress.city));
      set('site_street', clean(dto.siteAddress.street));
    }
    if (dto.siteContact) {
      set('site_contact_name', clean(dto.siteContact.name));
      set('site_contact_phone', clean(dto.siteContact.phone));
      set('site_contact_email', clean(dto.siteContact.email));
    }
    set('updated_by', this.userId);
    await this.query(
      `UPDATE projects SET ${sets.join(', ')}, version = version + 1 WHERE id = ${params.add(id)}`,
      params.values,
    );
    const after = await this.load(id);
    await this.activity.record({
      action: 'project.updated',
      entityType: 'project',
      entityId: id,
      projectId: id,
      summary: `Projekt módosítva: ${after.projectNo} ${after.name}`,
      changes: diffChanges(projectSnapshot(before), projectSnapshot(after)),
    });
    return after;
  }

  @Transactional()
  async changeStatus(user: AuthUser, id: string, dto: ChangeProjectStatusDto): Promise<Project> {
    await this.access.assertCanAccess(user, id, 'projects.update');
    const before = await this.lockAndCheck(id, dto.version);
    if (before.status.id === dto.statusId) return before;
    const status = await this.assertStatus(dto.statusId);
    if (status.category === 'closed') await this.assertNothingOut(id);
    const today = new Date().toISOString().slice(0, 10);
    // Starting work and finishing it fill in the actual dates unless they were set by hand.
    const actualStart =
      status.category === 'active' && !before.actualStart ? today : before.actualStart;
    const actualEnd = status.category === 'closed' && !before.actualEnd ? today : before.actualEnd;
    await this.query(
      `UPDATE projects SET status_id = $1, actual_start = $2, actual_end = $3, updated_by = $4, version = version + 1
        WHERE id = $5`,
      [dto.statusId, actualStart, actualEnd, this.userId, id],
    );
    await this.query(
      `INSERT INTO project_status_history (project_id, from_status_id, to_status_id, changed_by, comment)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, before.status.id, dto.statusId, this.userId, clean(dto.comment) ?? null],
    );
    await this.activity.record({
      action: 'project.status-changed',
      entityType: 'project',
      entityId: id,
      projectId: id,
      summary: `${before.projectNo}: ${before.status.name} → ${status.name}`,
    });
    // The project's manager and members.
    const people = await this.query<{ employee_id: string }[]>(
      `SELECT manager_employee_id AS employee_id FROM projects WHERE id = $1 AND manager_employee_id IS NOT NULL
       UNION SELECT employee_id FROM project_members WHERE project_id = $1`,
      [id],
    );
    await this.notifications.toEmployees(
      people.map((p) => p.employee_id),
      {
        type: 'project.status_changed',
        title: `${before.projectNo} ${before.name}: ${status.name}`,
        body: `${before.status.name} → ${status.name}`,
        entityType: 'project',
        entityId: id,
        projectId: id,
      },
    );
    return this.load(id);
  }

  async statusHistory(user: AuthUser, id: string): Promise<ProjectStatusChange[]> {
    await this.access.assertCanAccess(user, id, 'projects.read');
    const rows = await this.query<
      {
        id: string;
        from_id: string | null;
        from_name: string | null;
        to_id: string;
        to_name: string;
        user_id: string | null;
        user_name: string | null;
        changed_at: Date;
        comment: string | null;
      }[]
    >(
      `SELECT h.id, f.id AS from_id, f.name AS from_name, t.id AS to_id, t.name AS to_name,
              u.id AS user_id, u.full_name AS user_name, h.changed_at, h.comment
         FROM project_status_history h
         LEFT JOIN project_statuses f ON f.id = h.from_status_id
         JOIN project_statuses t ON t.id = h.to_status_id
         LEFT JOIN users u ON u.id = h.changed_by
        WHERE h.project_id = $1
        ORDER BY h.changed_at DESC, h.id DESC`,
      [id],
    );
    return rows.map((r) => ({
      id: r.id,
      from: r.from_id ? { id: r.from_id, name: r.from_name ?? '' } : null,
      to: { id: r.to_id, name: r.to_name },
      changedBy: r.user_id ? { id: r.user_id, fullName: r.user_name ?? '' } : null,
      changedAt: r.changed_at.toISOString(),
      comment: r.comment,
    }));
  }

  /** Soft delete: the number stays used and the record stays for history. */
  @Transactional()
  async remove(user: AuthUser, id: string): Promise<void> {
    await this.access.assertCanAccess(user, id, 'projects.delete');
    const project = await this.load(id);
    await this.query(
      'UPDATE projects SET deleted_at = now(), updated_by = $2, version = version + 1 WHERE id = $1',
      [id, this.userId],
    );
    await this.activity.record({
      action: 'project.deleted',
      entityType: 'project',
      entityId: id,
      projectId: id,
      summary: `Projekt törölve: ${project.projectNo} ${project.name}`,
    });
  }

  // ---------------------------------------------------------------- members

  @Transactional()
  async addMember(user: AuthUser, id: string, dto: AddProjectMemberDto): Promise<ProjectMember[]> {
    await this.access.assertCanAccess(user, id, 'projects.update');
    checkPeriod(dto.assignedFrom, dto.assignedTo, 'assignedTo');
    const [employee] = await this.assertEmployees([dto.employeeId], 'employeeId');
    const [exists] = await this.query<unknown[]>(
      'SELECT 1 FROM project_members WHERE project_id = $1 AND employee_id = $2',
      [id, dto.employeeId],
    );
    if (exists) {
      throw new ConflictProblem('Already a member of this project.', [
        { field: 'employeeId', code: 'taken', message: 'Already a member.' },
      ]);
    }
    await this.query(
      `INSERT INTO project_members (project_id, employee_id, project_role, assigned_from, assigned_to, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        dto.employeeId,
        clean(dto.projectRole) ?? null,
        dto.assignedFrom ?? null,
        dto.assignedTo ?? null,
        this.userId,
      ],
    );
    await this.activity.record({
      action: 'project.member-added',
      entityType: 'project',
      entityId: id,
      projectId: id,
      summary: `Projekttag hozzáadva: ${employee!.full_name}`,
    });
    return this.members(id);
  }

  @Transactional()
  async removeMember(user: AuthUser, id: string, employeeId: string): Promise<ProjectMember[]> {
    await this.access.assertCanAccess(user, id, 'projects.update');
    const [removed] = await this.query<{ full_name: string }[]>(
      `SELECT e.full_name FROM project_members pm JOIN employees e ON e.id = pm.employee_id
        WHERE pm.project_id = $1 AND pm.employee_id = $2`,
      [id, employeeId],
    );
    if (!removed) throw new NotFoundException('Not a member of this project.');
    await this.query('DELETE FROM project_members WHERE project_id = $1 AND employee_id = $2', [
      id,
      employeeId,
    ]);
    await this.activity.record({
      action: 'project.member-removed',
      entityType: 'project',
      entityId: id,
      projectId: id,
      summary: `Projekttag eltávolítva: ${removed.full_name}`,
    });
    return this.members(id);
  }

  // ---------------------------------------------------------------- phases

  async phases(user: AuthUser, projectId: string): Promise<ProjectPhase[]> {
    await this.access.assertCanAccess(user, projectId, 'projects.read');
    return this.loadPhases(projectId);
  }

  private async loadPhases(projectId: string, phaseId?: string): Promise<ProjectPhase[]> {
    const rows = await this.query<
      {
        id: string;
        name: string;
        description: string | null;
        sort_order: number;
        status: PhaseStatus;
        responsible_id: string | null;
        responsible_name: string | null;
        members: { id: string; fullName: string }[];
        planned_start: string | null;
        planned_end: string | null;
        actual_start: string | null;
        actual_end: string | null;
        open_tasks: number;
        version: number;
      }[]
    >(
      `SELECT ph.id, ph.name, ph.description, ph.sort_order, ph.status,
              r.id AS responsible_id, r.full_name AS responsible_name,
              coalesce((SELECT json_agg(json_build_object('id', e.id, 'fullName', e.full_name) ORDER BY e.full_name)
                          FROM project_phase_members ppm JOIN employees e ON e.id = ppm.employee_id
                         WHERE ppm.phase_id = ph.id), '[]') AS members,
              ph.planned_start, ph.planned_end, ph.actual_start, ph.actual_end,
              (SELECT count(*)::int FROM tasks t
                WHERE t.phase_id = ph.id AND t.status IN ('todo', 'in_progress', 'review')) AS open_tasks,
              ph.version
         FROM project_phases ph
         LEFT JOIN employees r ON r.id = ph.responsible_employee_id
        WHERE ph.project_id = $1 ${phaseId ? 'AND ph.id = $2' : ''}
        ORDER BY ph.sort_order, ph.created_at`,
      phaseId ? [projectId, phaseId] : [projectId],
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      sortOrder: r.sort_order,
      status: r.status,
      responsible: r.responsible_id
        ? { id: r.responsible_id, fullName: r.responsible_name ?? '' }
        : null,
      members: r.members,
      plannedStart: r.planned_start,
      plannedEnd: r.planned_end,
      actualStart: r.actual_start,
      actualEnd: r.actual_end,
      openTaskCount: r.open_tasks,
      version: r.version,
    }));
  }

  @Transactional()
  async createPhase(user: AuthUser, projectId: string, dto: CreatePhaseDto): Promise<ProjectPhase> {
    await this.access.assertCanAccess(user, projectId, 'projects.update');
    checkPeriod(dto.plannedStart, dto.plannedEnd, 'plannedEnd');
    if (dto.responsibleEmployeeId)
      await this.assertEmployees([dto.responsibleEmployeeId], 'responsibleEmployeeId');
    if (dto.memberIds?.length) await this.assertEmployees(dto.memberIds, 'memberIds');
    const [{ next }] = (await this.query<{ next: number }[]>(
      'SELECT coalesce(max(sort_order), 0) + 10 AS next FROM project_phases WHERE project_id = $1',
      [projectId],
    )) as [{ next: number }];
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO project_phases (project_id, name, description, sort_order, status, responsible_employee_id,
                                   planned_start, planned_end, phase_template_id, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING id`,
      [
        projectId,
        dto.name.trim(),
        clean(dto.description) ?? null,
        next,
        dto.status ?? 'not_started',
        dto.responsibleEmployeeId ?? null,
        dto.plannedStart ?? null,
        dto.plannedEnd ?? null,
        dto.phaseTemplateId ?? null,
        this.userId,
      ],
    );
    const phaseId = row!.id;
    await this.setPhaseMembers(phaseId, dto.memberIds ?? []);
    await this.activity.record({
      action: 'phase.created',
      entityType: 'project_phase',
      entityId: phaseId,
      projectId,
      summary: `Új munkafázis: ${dto.name.trim()}`,
    });
    return (await this.loadPhases(projectId, phaseId))[0]!;
  }

  @Transactional()
  async updatePhase(
    user: AuthUser,
    projectId: string,
    phaseId: string,
    dto: UpdatePhaseDto,
  ): Promise<ProjectPhase> {
    await this.access.assertCanAccess(user, projectId, 'projects.update');
    const [locked] = await this.query<{ version: number }[]>(
      'SELECT version FROM project_phases WHERE id = $1 AND project_id = $2 FOR UPDATE',
      [phaseId, projectId],
    );
    if (!locked) throw new NotFoundException('Phase not found.');
    if (locked.version !== dto.version) throw new StaleVersionProblem();
    const [before] = await this.loadPhases(projectId, phaseId);
    checkPeriod(
      dto.plannedStart === undefined ? before!.plannedStart : dto.plannedStart,
      dto.plannedEnd === undefined ? before!.plannedEnd : dto.plannedEnd,
      'plannedEnd',
    );
    checkPeriod(
      dto.actualStart === undefined ? before!.actualStart : dto.actualStart,
      dto.actualEnd === undefined ? before!.actualEnd : dto.actualEnd,
      'actualEnd',
    );
    if (dto.responsibleEmployeeId && dto.responsibleEmployeeId !== before!.responsible?.id) {
      await this.assertEmployees([dto.responsibleEmployeeId], 'responsibleEmployeeId');
    }

    const params = new SqlParams();
    const sets: string[] = [];
    const set = (column: string, value: unknown): void => {
      if (value !== undefined) sets.push(`${column} = ${params.add(value)}`);
    };
    set('name', dto.name?.trim());
    set('description', clean(dto.description));
    set('status', dto.status);
    set('responsible_employee_id', dto.responsibleEmployeeId);
    set('planned_start', dto.plannedStart);
    set('planned_end', dto.plannedEnd);
    const today = new Date().toISOString().slice(0, 10);
    set(
      'actual_start',
      dto.actualStart !== undefined
        ? dto.actualStart
        : dto.status === 'in_progress' && !before!.actualStart
          ? today
          : undefined,
    );
    set(
      'actual_end',
      dto.actualEnd !== undefined
        ? dto.actualEnd
        : dto.status === 'completed' && !before!.actualEnd
          ? today
          : undefined,
    );
    set('updated_by', this.userId);
    await this.query(
      `UPDATE project_phases SET ${sets.join(', ')}, version = version + 1 WHERE id = ${params.add(phaseId)}`,
      params.values,
    );
    if (dto.memberIds) {
      const added = dto.memberIds.filter((m) => !before!.members.some((x) => x.id === m));
      if (added.length > 0) await this.assertEmployees(added, 'memberIds');
      await this.setPhaseMembers(phaseId, dto.memberIds);
    }
    const [after] = await this.loadPhases(projectId, phaseId);
    const snapshot = (p: ProjectPhase): Record<string, unknown> => ({
      name: p.name,
      description: p.description,
      status: p.status,
      responsible: p.responsible?.fullName ?? null,
      members: p.members.map((m) => m.fullName),
      plannedStart: p.plannedStart,
      plannedEnd: p.plannedEnd,
      actualStart: p.actualStart,
      actualEnd: p.actualEnd,
    });
    await this.activity.record({
      action: 'phase.updated',
      entityType: 'project_phase',
      entityId: phaseId,
      projectId,
      summary: `Munkafázis módosítva: ${after!.name}`,
      changes: diffChanges(snapshot(before!), snapshot(after!)),
    });
    return after!;
  }

  /** Deletes a phase; its tasks stay on the project without a phase. */
  @Transactional()
  async removePhase(user: AuthUser, projectId: string, phaseId: string): Promise<void> {
    await this.access.assertCanAccess(user, projectId, 'projects.update');
    const [phase] = await this.query<{ name: string }[]>(
      'SELECT name FROM project_phases WHERE id = $1 AND project_id = $2 FOR UPDATE',
      [phaseId, projectId],
    );
    if (!phase) throw new NotFoundException('Phase not found.');
    await this.query('DELETE FROM project_phases WHERE id = $1', [phaseId]);
    await this.activity.record({
      action: 'phase.deleted',
      entityType: 'project_phase',
      entityId: phaseId,
      projectId,
      summary: `Munkafázis törölve: ${phase.name}`,
    });
  }

  @Transactional()
  async reorderPhases(
    user: AuthUser,
    projectId: string,
    dto: ReorderPhasesDto,
  ): Promise<ProjectPhase[]> {
    await this.access.assertCanAccess(user, projectId, 'projects.update');
    const current = await this.query<{ id: string }[]>(
      'SELECT id FROM project_phases WHERE project_id = $1 FOR UPDATE',
      [projectId],
    );
    const known = new Set(current.map((r) => r.id));
    if (dto.ids.length !== known.size || dto.ids.some((x) => !known.has(x))) {
      throw new ValidationProblem([
        {
          field: 'ids',
          code: 'mismatch',
          message: 'List every phase of the project exactly once.',
        },
      ]);
    }
    await this.query(
      `UPDATE project_phases ph SET sort_order = o.position * 10, version = version + 1
         FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, position)
        WHERE ph.id = o.id AND ph.project_id = $2`,
      [dto.ids, projectId],
    );
    return this.loadPhases(projectId);
  }

  async phaseTemplates(): Promise<PhaseTemplate[]> {
    const rows = await this.query<
      { id: string; name: string; description: string | null; sort_order: number }[]
    >(
      'SELECT id, name, description, sort_order FROM phase_templates WHERE is_active ORDER BY sort_order, name',
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      sortOrder: r.sort_order,
    }));
  }

  // ---------------------------------------------------------------- helpers

  /**
   * A project is closed only when no stock is reserved for it, no equipment is out on it and
   * no work report waits for approval.
   */
  private async assertNothingOut(id: string): Promise<void> {
    const [row] = await this.query<{ reservations: number; equipment: number; reports: number }[]>(
      `SELECT (SELECT count(*)::int FROM material_reservations WHERE project_id = $1 AND status = 'active') AS reservations,
              (SELECT count(*)::int FROM equipment_assignments WHERE project_id = $1 AND returned_at IS NULL) AS equipment,
              (SELECT count(*)::int FROM work_reports WHERE project_id = $1 AND status = 'submitted') AS reports`,
      [id],
    );
    const errors = [];
    if (row && row.reservations > 0) {
      errors.push({
        field: 'statusId',
        code: 'openReservations',
        message: `${row.reservations} active material reservation(s); issue or release them first.`,
      });
    }
    if (row && row.equipment > 0) {
      errors.push({
        field: 'statusId',
        code: 'equipmentOut',
        message: `${row.equipment} equipment item(s) still on the project; return them first.`,
      });
    }
    if (row && row.reports > 0) {
      errors.push({
        field: 'statusId',
        code: 'reportsPending',
        message: `${row.reports} work report(s) waiting for approval.`,
      });
    }
    if (errors.length > 0) {
      throw new BusinessRuleProblem(
        'The project still has reserved stock, equipment or unapproved work reports.',
        errors,
      );
    }
  }

  private async lockAndCheck(id: string, version: number): Promise<Project> {
    const [locked] = await this.query<{ version: number }[]>(
      'SELECT version FROM projects WHERE id = $1 AND deleted_at IS NULL FOR UPDATE',
      [id],
    );
    if (!locked) throw new NotFoundException('Project not found.');
    if (locked.version !== version) throw new StaleVersionProblem();
    return this.load(id);
  }

  private async setPhaseMembers(phaseId: string, employeeIds: string[]): Promise<void> {
    await this.query('DELETE FROM project_phase_members WHERE phase_id = $1', [phaseId]);
    if (employeeIds.length > 0) {
      await this.query(
        'INSERT INTO project_phase_members (phase_id, employee_id) SELECT $1, unnest($2::uuid[])',
        [phaseId, employeeIds],
      );
    }
  }

  private async defaultStatusId(): Promise<string> {
    const [row] = await this.query<{ id: string }[]>(
      "SELECT id FROM project_statuses WHERE category = 'lead' AND is_active ORDER BY sort_order LIMIT 1",
    );
    if (!row) throw new BusinessRuleProblem('No active project status in the "lead" category.');
    return row.id;
  }

  private async assertStatus(
    id: string,
  ): Promise<{ category: ProjectStatusCategory; name: string }> {
    const [row] = await this.query<{ category: ProjectStatusCategory; name: string }[]>(
      'SELECT category, name FROM project_statuses WHERE id = $1 AND is_active',
      [id],
    );
    if (!row) {
      throw new ValidationProblem([
        { field: 'statusId', code: 'notFound', message: 'Unknown or inactive status.' },
      ]);
    }
    return row;
  }

  private async assertCustomer(id: string): Promise<void> {
    const [row] = await this.query<unknown[]>(
      'SELECT 1 FROM customers WHERE id = $1 AND deleted_at IS NULL',
      [id],
    );
    if (!row) {
      throw new ValidationProblem([
        { field: 'customerId', code: 'notFound', message: 'Unknown customer.' },
      ]);
    }
  }

  /** New assignments must name existing, active employees. */
  private async assertEmployees(
    ids: string[],
    field: string,
  ): Promise<{ id: string; full_name: string }[]> {
    const rows = await this.query<{ id: string; full_name: string }[]>(
      'SELECT id, full_name FROM employees WHERE id = ANY($1::uuid[]) AND is_active',
      [ids],
    );
    if (rows.length !== new Set(ids).size) {
      throw new ValidationProblem([
        { field, code: 'notFound', message: 'Unknown or inactive employee.' },
      ]);
    }
    return rows;
  }
}

function projectSnapshot(p: Project): Record<string, unknown> {
  return {
    name: p.name,
    description: p.description,
    customer: p.customer.name,
    manager: p.manager?.fullName ?? null,
    priority: p.priority,
    plannedStart: p.plannedStart,
    plannedEnd: p.plannedEnd,
    actualStart: p.actualStart,
    actualEnd: p.actualEnd,
    siteAddress: p.siteAddress,
    siteContact: p.siteContact,
  };
}
