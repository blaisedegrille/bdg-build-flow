import { SqlParams } from '../../common/database/sql.js';
import type { AuthUser } from './auth-user.js';
import { ProjectAccessPolicy } from './project-access.policy.js';

const user = (
  permissions: AuthUser['permissions'],
  employeeId: string | null = 'emp-1',
): AuthUser => ({
  id: 'u1',
  email: 'a@b.hu',
  fullName: 'A',
  employeeId,
  roles: [],
  permissions,
  sessionFamilyId: 'f',
});

describe('ProjectAccessPolicy', () => {
  const query = vi.fn();
  const policy = new ProjectAccessPolicy({ tx: { query } } as never);

  beforeEach(() => query.mockReset());

  it('lets "all" scope see everything and no grant see nothing', () => {
    expect(
      policy.condition(user({ 'projects.read': 'all' }), 'projects.read', 'p', new SqlParams()),
    ).toBe('TRUE');
    expect(policy.condition(user({}), 'projects.read', 'p', new SqlParams())).toBe('FALSE');
  });

  it('limits "assigned" scope to the employee and needs an employee record', () => {
    const params = new SqlParams();
    params.add('first');
    const sql = policy.condition(
      user({ 'projects.read': 'assigned' }),
      'projects.read',
      'x',
      params,
    );
    expect(sql).toContain('x.manager_employee_id = $2');
    expect(sql).toContain('project_members');
    expect(sql).toContain('project_phase_members');
    expect(params.values).toEqual(['first', 'emp-1']);
    expect(
      policy.condition(
        user({ 'projects.read': 'assigned' }, null),
        'projects.read',
        'p',
        new SqlParams(),
      ),
    ).toBe('FALSE');
  });

  it('answers 403 for a visible but read-only project and 404 for an invisible one', async () => {
    query.mockResolvedValueOnce([]).mockResolvedValueOnce([{}]);
    await expect(
      policy.assertCanAccess(
        user({ 'projects.read': 'all', 'projects.update': 'assigned' }),
        'p1',
        'projects.update',
      ),
    ).rejects.toMatchObject({ status: 403 });

    query.mockResolvedValueOnce([]);
    await expect(
      policy.assertCanAccess(user({ 'projects.read': 'assigned' }), 'p1', 'projects.read'),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('does not query when the user has no grant at all', async () => {
    await expect(policy.can(user({}), 'p1', 'projects.read')).resolves.toBe(false);
    expect(query).not.toHaveBeenCalled();
  });
});
