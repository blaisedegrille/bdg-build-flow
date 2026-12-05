import { SqlParams, containsPattern } from '../../common/database/sql.js';
import { ValidationProblem } from '../../common/errors/problem.exception.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectAccessPolicy } from '../access-control/project-access.policy.js';
import { normalizeContacts, normalizeTaxNumber } from '../customers/customers.service.js';
import { parseStatuses } from '../tasks/tasks.dto.js';
import { TasksService } from '../tasks/tasks.service.js';
import { parseCategories } from './projects.dto.js';
import { checkPeriod } from './projects.service.js';

const contact = (name: string, isPrimary = false) => ({
  name,
  role: null,
  email: null,
  phone: null,
  isPrimary,
});

describe('customer rules', () => {
  it('compares tax numbers by digits and letters only', () => {
    expect(normalizeTaxNumber('12345678-2-41')).toBe('12345678241');
    expect(normalizeTaxNumber(' HU 12345678 ')).toBe('HU12345678');
  });

  it('makes the first contact primary when none is, and refuses two', () => {
    expect(normalizeContacts([contact('A'), contact('B')]).map((c) => c.isPrimary)).toEqual([
      true,
      false,
    ]);
    expect(normalizeContacts([contact('A'), contact('B', true)]).map((c) => c.isPrimary)).toEqual([
      false,
      true,
    ]);
    expect(() => normalizeContacts([contact('A', true), contact('B', true)])).toThrow(
      ValidationProblem,
    );
  });
});

describe('query helpers', () => {
  it('escapes LIKE wildcards in search terms', () => {
    expect(containsPattern(' 50%_off\\ ')).toBe('%50\\%\\_off\\\\%');
  });

  it('parses category and status filters, dropping unknown values', () => {
    expect(parseCategories('active,bogus,closed')).toEqual(['active', 'closed']);
    expect(parseStatuses('open')).toEqual(['todo', 'in_progress', 'review']);
    expect(parseStatuses('completed,nope')).toEqual(['completed']);
  });

  it('rejects an end date before the start date', () => {
    expect(() => checkPeriod('2026-05-02', '2026-05-01', 'plannedEnd')).toThrow(ValidationProblem);
    expect(() => checkPeriod('2026-05-01', '2026-05-01', 'plannedEnd')).not.toThrow();
    expect(() => checkPeriod(null, '2026-05-01', 'plannedEnd')).not.toThrow();
  });
});

describe('task visibility', () => {
  const tasks = new TasksService(
    {} as never,
    new ProjectAccessPolicy({} as never),
    {} as never,
    {} as never,
    {} as never,
  );
  const user = (permissions: AuthUser['permissions'], employeeId: string | null): AuthUser => ({
    id: 'u',
    email: 'e',
    fullName: 'n',
    employeeId,
    roles: [],
    permissions,
    sessionFamilyId: 'f',
  });

  it('shows every live task for "all" scope', () => {
    expect(
      tasks.visibility(user({ 'tasks.read': 'all' }, null), 'tasks.read', new SqlParams()),
    ).toBe('(t.project_id IS NULL OR p.deleted_at IS NULL)');
  });

  it('limits "assigned" scope to assigned projects and own tasks', () => {
    const params = new SqlParams();
    const sql = tasks.visibility(user({ 'tasks.read': 'assigned' }, 'emp'), 'tasks.read', params);
    expect(sql).toContain('project_members');
    expect(sql).toContain('task_assignees');
    expect(params.values).toEqual(['emp', 'emp']);
  });

  it('shows nothing without the permission or, for assigned scope, without an employee', () => {
    expect(tasks.visibility(user({}, 'emp'), 'tasks.read', new SqlParams())).toBe('FALSE');
    const sql = tasks.visibility(
      user({ 'tasks.read': 'assigned' }, null),
      'tasks.read',
      new SqlParams(),
    );
    expect(sql).toContain('FALSE');
    expect(sql).not.toContain('$');
  });
});
