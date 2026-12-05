import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  CalendarEvent,
  CalendarEventType,
  CalendarItem,
  CalendarItemKind,
  PermissionKey,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams, clean } from '../../common/database/sql.js';
import { StaleVersionProblem, ValidationProblem } from '../../common/errors/problem.exception.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectAccessPolicy } from '../access-control/project-access.policy.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import { TasksService } from '../tasks/tasks.service.js';
import { eventPeriodErrors, parseKinds, rangeErrors } from './calendar-rules.js';
import type { CalendarQueryDto, SaveCalendarEventDto } from './calendar.dto.js';

const TZ = `'Europe/Budapest'`;
/** A local date (parameter placeholder) as the instant its day starts in Budapest. */
const midnight = (date: string): string => `(${date}::date::timestamp AT TIME ZONE ${TZ})`;
const iso = (ts: string): string =>
  `to_char(${ts} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
const localDate = (ts: string): string => `(${ts} AT TIME ZONE ${TZ})::date::text`;

interface ItemRow {
  kind: CalendarItemKind;
  id: string;
  title: string;
  start_text: string;
  end_text: string;
  all_day: boolean;
  event_type: CalendarEventType | null;
  status: string | null;
  project_id: string | null;
  project_no: string | null;
  project_name: string | null;
  equipment_id: string | null;
  equipment_name: string | null;
}

interface EventRow {
  id: string;
  type: CalendarEventType;
  title: string;
  description: string | null;
  start_text: string;
  end_text: string;
  all_day: boolean;
  location: string | null;
  project_id: string | null;
  project_no: string | null;
  project_name: string | null;
  customer_id: string | null;
  customer_name: string | null;
  attendees: { id: string; fullName: string }[];
  created_by: string | null;
  created_by_name: string | null;
  created_at: Date;
  version: number;
}

const EVENT_SELECT = `
  SELECT e.id, e.type, e.title, e.description,
         CASE WHEN e.all_day THEN ${localDate('e.starts_at')} ELSE ${iso('e.starts_at')} END AS start_text,
         CASE WHEN e.all_day THEN ${localDate('e.ends_at')} ELSE ${iso('e.ends_at')} END AS end_text,
         e.all_day, e.location, p.id AS project_id, p.project_no, p.name AS project_name,
         c.id AS customer_id, c.name AS customer_name,
         coalesce((SELECT json_agg(json_build_object('id', em.id, 'fullName', em.full_name) ORDER BY em.full_name)
                     FROM calendar_event_attendees ea JOIN employees em ON em.id = ea.employee_id
                    WHERE ea.event_id = e.id), '[]') AS attendees,
         e.created_by, u.full_name AS created_by_name, e.created_at, e.version
    FROM calendar_events e
    LEFT JOIN projects p ON p.id = e.project_id
    LEFT JOIN customers c ON c.id = e.customer_id
    LEFT JOIN users u ON u.id = e.created_by`;

/**
 * The combined calendar (docs/architecture.md 4.11): calendar events plus tasks, project
 * and phase dates, maintenance due dates and expected equipment returns, read from their
 * own tables. Every part keeps its own visibility rule.
 */
@Injectable()
export class CalendarService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly access: ProjectAccessPolicy,
    private readonly activity: ActivityLogService,
    private readonly tasks: TasksService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  /** SQL condition on `e` (calendar_events) and `p` (its project, left-joined). */
  private eventVisibility(user: AuthUser, permission: PermissionKey, params: SqlParams): string {
    const scope = user.permissions[permission];
    if (!scope) return 'FALSE';
    const live = '(e.project_id IS NULL OR p.deleted_at IS NULL)';
    if (scope === 'all') return live;
    const viaProject = `(e.project_id IS NOT NULL AND ${this.access.condition(user, permission, 'p', params)})`;
    const attending = user.employeeId
      ? ` OR EXISTS (SELECT 1 FROM calendar_event_attendees v_ea WHERE v_ea.event_id = e.id AND v_ea.employee_id = ${params.add(user.employeeId)})`
      : '';
    return `(${live} AND (${viaProject} OR e.created_by = ${params.add(user.id)}${attending}))`;
  }

  /** Condition on `a` (an equipment assignment): out with the user or on a visible project. */
  private assignmentVisibility(user: AuthUser, params: SqlParams): string {
    const scope = user.permissions['equipment.read'];
    if (!scope) return 'FALSE';
    if (scope === 'all') return 'TRUE';
    const projects = this.access.condition(user, 'projects.read', 'vp', params);
    const own = user.employeeId ? `a.employee_id = ${params.add(user.employeeId)} OR ` : '';
    return `(${own}EXISTS (SELECT 1 FROM projects vp WHERE vp.id = a.project_id AND vp.deleted_at IS NULL AND ${projects}))`;
  }

  async items(user: AuthUser, q: CalendarQueryDto): Promise<CalendarItem[]> {
    const errors = rangeErrors(q.from, q.to);
    if (errors.length > 0) throw new ValidationProblem(errors);
    const employeeId = q.employeeId === 'me' ? user.employeeId : (q.employeeId ?? null);
    if (q.employeeId && !employeeId) return [];
    const kinds = parseKinds(q.kinds);

    const params = new SqlParams();
    const from = params.add(q.from);
    const to = params.add(q.to);
    const fromStart = midnight(from);
    const toEnd = `((${to}::date + 1)::timestamp AT TIME ZONE ${TZ})`;
    const project = q.projectId ? params.add(q.projectId) : null;
    const employee = employeeId ? params.add(employeeId) : null;
    const nothing = 'NULL::text AS event_type, NULL::text AS status';
    const noEquipment = 'NULL::uuid AS equipment_id, NULL::text AS equipment_name';
    const noProject =
      'NULL::uuid AS project_id, NULL::text AS project_no, NULL::text AS project_name';
    const projectCols = 'p.id AS project_id, p.project_no, p.name AS project_name';
    const parts: string[] = [];

    if (kinds.has('event')) {
      const where = [
        `e.starts_at < ${toEnd}`,
        `e.ends_at >= ${fromStart}`,
        this.eventVisibility(user, 'calendar.read', params),
      ];
      if (project) where.push(`e.project_id = ${project}`);
      if (employee) {
        where.push(
          `EXISTS (SELECT 1 FROM calendar_event_attendees f_ea WHERE f_ea.event_id = e.id AND f_ea.employee_id = ${employee})`,
        );
      }
      parts.push(`
        SELECT 'event' AS kind, e.id, e.title,
               CASE WHEN e.all_day THEN ${localDate('e.starts_at')} ELSE ${iso('e.starts_at')} END AS start_text,
               CASE WHEN e.all_day THEN ${localDate('e.ends_at')} ELSE ${iso('e.ends_at')} END AS end_text,
               e.all_day, e.type AS event_type, NULL::text AS status, ${projectCols}, ${noEquipment},
               e.starts_at AS sort_at
          FROM calendar_events e LEFT JOIN projects p ON p.id = e.project_id
         WHERE ${where.join(' AND ')}`);
    }

    if (kinds.has('task') && user.permissions['tasks.read']) {
      const where = [
        `coalesce(t.due_date, t.start_date) BETWEEN ${from}::date AND ${to}::date`,
        `t.status <> 'cancelled'`,
        this.tasks.visibility(user, 'tasks.read', params),
      ];
      if (project) where.push(`t.project_id = ${project}`);
      if (employee) {
        where.push(
          `EXISTS (SELECT 1 FROM task_assignees f_ta WHERE f_ta.task_id = t.id AND f_ta.employee_id = ${employee})`,
        );
      }
      parts.push(`
        SELECT 'task', t.id, t.title,
               coalesce(t.due_date, t.start_date)::text, coalesce(t.due_date, t.start_date)::text,
               true, NULL::text, t.status, ${projectCols}, ${noEquipment},
               ${midnight('coalesce(t.due_date, t.start_date)')}
          FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
         WHERE ${where.join(' AND ')}`);
    }

    const projectsVisible = this.access.condition(user, 'projects.read', 'p', params);
    if (kinds.has('project') && projectsVisible !== 'FALSE') {
      const start = 'coalesce(p.planned_start, p.planned_end)';
      const end = 'coalesce(p.planned_end, p.planned_start)';
      const where = [
        'p.deleted_at IS NULL',
        `${start} <= ${to}::date`,
        `${end} >= ${from}::date`,
        `s.category NOT IN ('cancelled', 'lead')`,
        projectsVisible,
      ];
      if (project) where.push(`p.id = ${project}`);
      if (employee) {
        where.push(`(p.manager_employee_id = ${employee}
          OR EXISTS (SELECT 1 FROM project_members f_pm WHERE f_pm.project_id = p.id AND f_pm.employee_id = ${employee}))`);
      }
      parts.push(`
        SELECT 'project', p.id, p.name, ${start}::text, ${end}::text, true, NULL::text, s.key,
               ${projectCols}, ${noEquipment}, ${midnight(start)}
          FROM projects p JOIN project_statuses s ON s.id = p.status_id
         WHERE ${where.join(' AND ')}`);
    }

    if (kinds.has('phase') && projectsVisible !== 'FALSE') {
      const start = 'coalesce(ph.planned_start, ph.planned_end)';
      const end = 'coalesce(ph.planned_end, ph.planned_start)';
      const where = [
        'p.deleted_at IS NULL',
        `${start} <= ${to}::date`,
        `${end} >= ${from}::date`,
        projectsVisible,
      ];
      if (project) where.push(`p.id = ${project}`);
      if (employee) {
        where.push(`(ph.responsible_employee_id = ${employee}
          OR EXISTS (SELECT 1 FROM project_phase_members f_ppm WHERE f_ppm.phase_id = ph.id AND f_ppm.employee_id = ${employee}))`);
      }
      parts.push(`
        SELECT 'phase', ph.id, ph.name, ${start}::text, ${end}::text, true, NULL::text, ph.status,
               ${projectCols}, ${noEquipment}, ${midnight(start)}
          FROM project_phases ph JOIN projects p ON p.id = ph.project_id
         WHERE ${where.join(' AND ')}`);
    }

    // Maintenance is about the machine, not a person or a project.
    if (kinds.has('maintenance') && !project && !employee && user.permissions['equipment.read']) {
      const visible =
        user.permissions['equipment.read'] === 'all'
          ? 'TRUE'
          : `EXISTS (SELECT 1 FROM equipment_assignments a WHERE a.equipment_id = eq.id AND a.returned_at IS NULL
                       AND ${this.assignmentVisibility(user, params)})`;
      parts.push(`
        SELECT 'maintenance', mp.id, mp.name, mp.next_due_at::text, mp.next_due_at::text, true,
               ${nothing}, ${noProject}, eq.id, eq.name, ${midnight('mp.next_due_at')}
          FROM equipment_maintenance_plans mp JOIN equipment eq ON eq.id = mp.equipment_id
         WHERE mp.is_active AND eq.status NOT IN ('retired', 'lost')
           AND mp.next_due_at BETWEEN ${from}::date AND ${to}::date AND ${visible}`);
    }

    if (kinds.has('equipment_return') && user.permissions['equipment.read']) {
      const where = [
        'a.returned_at IS NULL',
        `a.expected_return_at BETWEEN ${from}::date AND ${to}::date`,
        this.assignmentVisibility(user, params),
      ];
      if (project) where.push(`a.project_id = ${project}`);
      if (employee) where.push(`a.employee_id = ${employee}`);
      parts.push(`
        SELECT 'equipment_return', a.id, eq.name, a.expected_return_at::text, a.expected_return_at::text,
               true, ${nothing}, ${projectCols}, eq.id, eq.name, ${midnight('a.expected_return_at')}
          FROM equipment_assignments a JOIN equipment eq ON eq.id = a.equipment_id
          LEFT JOIN projects p ON p.id = a.project_id
         WHERE ${where.join(' AND ')}`);
    }

    if (parts.length === 0) return [];
    const rows = await this.query<ItemRow[]>(
      `SELECT kind, id, title, start_text, end_text, all_day, event_type, status, project_id,
              project_no, project_name, equipment_id, equipment_name
         FROM (${parts.join('\n UNION ALL \n')})
           AS items (kind, id, title, start_text, end_text, all_day, event_type, status, project_id,
                     project_no, project_name, equipment_id, equipment_name, sort_at)
        ORDER BY sort_at, kind, title
        LIMIT 2000`,
      params.values,
    );
    return rows.map((r) => ({
      kind: r.kind,
      id: r.id,
      title: r.title,
      start: r.start_text,
      end: r.end_text,
      allDay: r.all_day,
      eventType: r.event_type,
      status: r.status,
      project: r.project_id
        ? { id: r.project_id, projectNo: r.project_no ?? '', name: r.project_name ?? '' }
        : null,
      equipment: r.equipment_id ? { id: r.equipment_id, name: r.equipment_name ?? '' } : null,
    }));
  }

  async getEvent(
    user: AuthUser,
    id: string,
    permission: PermissionKey = 'calendar.read',
  ): Promise<CalendarEvent> {
    const params = new SqlParams();
    const where = `e.id = ${params.add(id)} AND ${this.eventVisibility(user, permission, params)}`;
    const [row] = await this.query<EventRow[]>(`${EVENT_SELECT} WHERE ${where}`, params.values);
    if (!row) throw new NotFoundException('Event not found.');
    return toEvent(row);
  }

  @Transactional()
  async createEvent(user: AuthUser, dto: SaveCalendarEventDto): Promise<CalendarEvent> {
    const values = await this.prepare(user, dto, null);
    const params = new SqlParams();
    const [row] = await this.query<{ id: string }[]>(
      `INSERT INTO calendar_events (type, title, description, starts_at, ends_at, all_day, location,
                                    project_id, customer_id, created_by, updated_by)
       VALUES (${params.add(values.type)}, ${params.add(values.title)}, ${params.add(values.description)},
               ${values.startSql(params)}, ${values.endSql(params)}, ${params.add(values.allDay)},
               ${params.add(values.location)}, ${params.add(values.projectId)}, ${params.add(values.customerId)},
               ${params.add(user.id)}, ${params.add(user.id)})
       RETURNING id`,
      params.values,
    );
    await this.setAttendees(row!.id, values.attendeeIds);
    await this.activity.record({
      action: 'calendar_event.created',
      entityType: 'calendar_event',
      entityId: row!.id,
      projectId: values.projectId,
      summary: `Naptárbejegyzés: ${values.title}`,
    });
    return this.getEvent(user, row!.id);
  }

  @Transactional()
  async updateEvent(user: AuthUser, id: string, dto: SaveCalendarEventDto): Promise<CalendarEvent> {
    const before = await this.getEvent(user, id, 'calendar.manage');
    const [locked] = await this.query<{ version: number }[]>(
      'SELECT version FROM calendar_events WHERE id = $1 FOR UPDATE',
      [id],
    );
    if (locked?.version !== dto.version) throw new StaleVersionProblem();
    const values = await this.prepare(user, dto, before);
    const params = new SqlParams();
    await this.query(
      `UPDATE calendar_events
          SET type = ${params.add(values.type)}, title = ${params.add(values.title)},
              description = ${params.add(values.description)}, starts_at = ${values.startSql(params)},
              ends_at = ${values.endSql(params)}, all_day = ${params.add(values.allDay)},
              location = ${params.add(values.location)}, project_id = ${params.add(values.projectId)},
              customer_id = ${params.add(values.customerId)}, updated_by = ${params.add(user.id)},
              version = version + 1
        WHERE id = ${params.add(id)}`,
      params.values,
    );
    await this.setAttendees(id, values.attendeeIds);
    await this.activity.record({
      action: 'calendar_event.updated',
      entityType: 'calendar_event',
      entityId: id,
      projectId: values.projectId,
      summary: `Naptárbejegyzés módosítva: ${values.title}`,
    });
    return this.getEvent(user, id);
  }

  @Transactional()
  async removeEvent(user: AuthUser, id: string): Promise<void> {
    const event = await this.getEvent(user, id, 'calendar.manage');
    await this.query('DELETE FROM calendar_events WHERE id = $1', [id]);
    await this.activity.record({
      action: 'calendar_event.deleted',
      entityType: 'calendar_event',
      entityId: id,
      projectId: event.project?.id ?? null,
      summary: `Naptárbejegyzés törölve: ${event.title}`,
    });
  }

  /** Validates an event and resolves its project and customer. */
  private async prepare(user: AuthUser, dto: SaveCalendarEventDto, before: CalendarEvent | null) {
    const errors = eventPeriodErrors(dto.start, dto.end, dto.allDay);
    const title = dto.title.trim();
    if (!title) errors.push({ field: 'title', code: 'required', message: 'Required.' });
    const attendeeIds = [...new Set(dto.attendeeIds)];
    if (attendeeIds.length > 0) {
      const [found] = await this.query<{ n: number }[]>(
        'SELECT count(*)::int AS n FROM employees WHERE id = ANY($1::uuid[])',
        [attendeeIds],
      );
      if (found?.n !== attendeeIds.length) {
        errors.push({ field: 'attendeeIds', code: 'unknown', message: 'Unknown employee.' });
      }
    }
    const projectId = dto.projectId ?? null;
    let customerId = dto.customerId ?? null;
    if (projectId && projectId !== before?.project?.id) {
      await this.access.assertCanAccess(user, projectId, 'calendar.manage');
    }
    if (projectId) {
      const [p] = await this.query<{ customer_id: string }[]>(
        'SELECT customer_id FROM projects WHERE id = $1',
        [projectId],
      );
      customerId ??= p?.customer_id ?? null;
    }
    if (customerId) {
      const [c] = await this.query<unknown[]>('SELECT 1 FROM customers WHERE id = $1', [
        customerId,
      ]);
      if (!c) errors.push({ field: 'customerId', code: 'unknown', message: 'Unknown customer.' });
    }
    if (errors.length > 0) throw new ValidationProblem(errors);
    const at = (value: string) => (params: SqlParams) =>
      dto.allDay ? midnight(params.add(value)) : `${params.add(value)}::timestamptz`;
    return {
      type: dto.type,
      title,
      description: clean(dto.description) ?? null,
      allDay: dto.allDay,
      location: clean(dto.location) ?? null,
      projectId,
      customerId,
      attendeeIds,
      startSql: at(dto.start),
      endSql: at(dto.end),
    };
  }

  private async setAttendees(eventId: string, employeeIds: string[]): Promise<void> {
    await this.query('DELETE FROM calendar_event_attendees WHERE event_id = $1', [eventId]);
    if (employeeIds.length > 0) {
      await this.query(
        'INSERT INTO calendar_event_attendees (event_id, employee_id) SELECT $1, unnest($2::uuid[])',
        [eventId, employeeIds],
      );
    }
  }
}

function toEvent(r: EventRow): CalendarEvent {
  return {
    id: r.id,
    type: r.type,
    title: r.title,
    description: r.description,
    start: r.start_text,
    end: r.end_text,
    allDay: r.all_day,
    location: r.location,
    project: r.project_id
      ? { id: r.project_id, projectNo: r.project_no ?? '', name: r.project_name ?? '' }
      : null,
    customer: r.customer_id ? { id: r.customer_id, name: r.customer_name ?? '' } : null,
    attendees: r.attendees,
    createdBy: r.created_by ? { id: r.created_by, fullName: r.created_by_name ?? '' } : null,
    createdAt: r.created_at.toISOString(),
    version: r.version,
  };
}
