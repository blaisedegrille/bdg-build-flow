import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  CreateUserResponse,
  ListResponse,
  PasswordLink,
  PermissionInfo,
  PermissionKey,
  PermissionScope,
  RoleDetail,
  UserDetail,
  UserSummary,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import {
  BusinessRuleProblem,
  ConflictProblem,
  StaleVersionProblem,
  ValidationProblem,
} from '../../common/errors/problem.exception.js';
import { type PageQueryDto } from '../../common/pagination/page-query.dto.js';
import { pageOffset, parseSort, toListResponse } from '../../common/pagination/pagination.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ActivityLogService, diffChanges } from '../activity-log/activity-log.service.js';
import { PasswordLinkService } from '../auth/password-link.service.js';
import { SessionService } from '../auth/session.service.js';
import { checkOwnershipRules, OWNER_ROLE } from './user-rules.js';
import type { CreateUserDto, UpdateUserDto } from './users.dto.js';

interface UserRow {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  employee_id: string | null;
  last_login_at: Date | null;
  has_password: boolean;
  created_at: Date;
  updated_at: Date;
  version: number;
  roles: { key: string; name: string }[];
}

const USER_SELECT = `
  SELECT u.id, u.email, u.full_name, u.is_active, u.employee_id, u.last_login_at,
         u.password_hash IS NOT NULL AS has_password, u.created_at, u.updated_at, u.version,
         COALESCE((SELECT json_agg(json_build_object('key', r.key, 'name', r.name) ORDER BY r.key)
                     FROM user_roles ur JOIN roles r ON r.id = ur.role_id
                    WHERE ur.user_id = u.id), '[]') AS roles
    FROM users u`;

const SORTABLE = {
  fullName: 'u.full_name',
  email: 'u.email',
  createdAt: 'u.created_at',
  lastLoginAt: 'u.last_login_at',
};

function toDetail(row: UserRow): UserDetail {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    isActive: row.is_active,
    roles: row.roles,
    employeeId: row.employee_id,
    lastLoginAt: row.last_login_at?.toISOString() ?? null,
    hasPassword: row.has_password,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    version: row.version,
  };
}

function toSummary(row: UserRow): UserSummary {
  const { createdAt: _c, updatedAt: _u, version: _v, ...summary } = toDetail(row);
  return summary;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly links: PasswordLinkService,
    private readonly sessions: SessionService,
    private readonly activity: ActivityLogService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  async list(page: PageQueryDto): Promise<ListResponse<UserSummary>> {
    const order = parseSort(page.sort, SORTABLE, [{ column: 'u.full_name', direction: 'ASC' }])
      .map((t) => `${t.column} ${t.direction} NULLS LAST`)
      .join(', ');
    const data = await this.query<UserRow[]>(
      `${USER_SELECT} ORDER BY ${order}, u.id LIMIT $1 OFFSET $2`,
      [page.pageSize, pageOffset(page)],
    );
    const [{ count }] = (await this.query<{ count: string }[]>('SELECT count(*) FROM users')) as [
      { count: string },
    ];
    return toListResponse(data.map(toSummary), Number(count), page);
  }

  async get(id: string): Promise<UserDetail> {
    const [row] = await this.query<UserRow[]>(`${USER_SELECT} WHERE u.id = $1`, [id]);
    if (!row) throw new NotFoundException('User not found.');
    return toDetail(row);
  }

  @Transactional()
  async create(dto: CreateUserDto, actor: AuthUser): Promise<CreateUserResponse> {
    await this.lockOwnership();
    checkOwnershipRules({
      actorId: actor.id,
      actorRoles: actor.roles,
      target: null,
      nextRoles: dto.roleKeys,
      nextIsActive: true,
      otherActiveOwners: 1,
    });
    const roleIds = await this.resolveRoles(dto.roleKeys);
    if (dto.employeeId) await this.assertEmployeeFree(dto.employeeId, null);

    const [existing] = await this.query<unknown[]>('SELECT 1 FROM users WHERE email = $1', [
      dto.email.trim(),
    ]);
    if (existing) throw this.emailTaken();

    const [created] = await this.query<{ id: string }[]>(
      `INSERT INTO users (email, full_name, employee_id, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $4) RETURNING id`,
      [dto.email.trim(), dto.fullName.trim(), dto.employeeId ?? null, actor.id],
    );
    await this.setRoles(created!.id, roleIds, actor.id);
    const passwordLink = await this.links.create(created!.id, 'invite', actor.id);
    const user = await this.get(created!.id);
    await this.activity.record({
      action: 'user.invited',
      entityType: 'user',
      entityId: user.id,
      summary: `${user.fullName} meghívva (${user.roles.map((r) => r.name).join(', ')})`,
    });
    return { user, passwordLink };
  }

  @Transactional()
  async update(id: string, dto: UpdateUserDto, actor: AuthUser): Promise<UserDetail> {
    await this.lockOwnership();
    const [row] = await this.query<UserRow[]>(`${USER_SELECT} WHERE u.id = $1 FOR UPDATE OF u`, [
      id,
    ]);
    if (!row) throw new NotFoundException('User not found.');
    if (row.version !== dto.version) throw new StaleVersionProblem();

    const currentRoles = row.roles.map((r) => r.key);
    const nextRoles = dto.roleKeys ?? currentRoles;
    const nextIsActive = dto.isActive ?? row.is_active;
    const [{ count }] = (await this.query<{ count: string }[]>(
      `SELECT count(*) FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
        WHERE r.key = $1 AND u.is_active AND u.id <> $2`,
      [OWNER_ROLE, id],
    )) as [{ count: string }];
    checkOwnershipRules({
      actorId: actor.id,
      actorRoles: actor.roles,
      target: { id, roles: currentRoles, isActive: row.is_active },
      nextRoles,
      nextIsActive,
      otherActiveOwners: Number(count),
    });

    if (dto.employeeId) await this.assertEmployeeFree(dto.employeeId, id);
    await this.query(
      `UPDATE users SET full_name = $2, employee_id = $3, is_active = $4, updated_by = $5, version = version + 1
        WHERE id = $1`,
      [
        id,
        dto.fullName?.trim() ?? row.full_name,
        dto.employeeId === undefined ? row.employee_id : dto.employeeId,
        nextIsActive,
        actor.id,
      ],
    );
    if (dto.roleKeys) await this.setRoles(id, await this.resolveRoles(dto.roleKeys), actor.id);
    if (row.is_active && !nextIsActive) await this.sessions.revokeAllForUser(id, 'deactivated');
    const after = await this.get(id);
    const snapshot = (u: {
      fullName: string;
      isActive: boolean;
      employeeId: string | null;
      roles: { key: string }[];
    }) => ({
      fullName: u.fullName,
      isActive: u.isActive,
      employeeId: u.employeeId,
      roles: u.roles.map((r) => r.key).sort(),
    });
    await this.activity.record({
      action: row.is_active && !nextIsActive ? 'user.deactivated' : 'user.updated',
      entityType: 'user',
      entityId: id,
      summary: `${after.fullName} módosítva`,
      changes: diffChanges(snapshot(toDetail(row)), snapshot(after)),
    });
    return after;
  }

  /** A one-time link the admin hands to the user to set a new password. */
  @Transactional()
  async createPasswordResetLink(id: string, actor: AuthUser): Promise<PasswordLink> {
    const user = await this.get(id);
    if (!user.isActive)
      throw new ConflictProblem('Activate the user before creating a password link.');
    if (user.roles.some((r) => r.key === OWNER_ROLE) && !actor.roles.includes(OWNER_ROLE)) {
      throw new BusinessRuleProblem(
        'Only an owner can create a password link for an owner account.',
      );
    }
    const link = await this.links.create(id, user.hasPassword ? 'reset' : 'invite', actor.id);
    await this.activity.record({
      action: 'user.password-link-created',
      entityType: 'user',
      entityId: id,
      summary: `Jelszó-link készült: ${user.fullName}`,
    });
    return link;
  }

  async listRoles(): Promise<RoleDetail[]> {
    const rows = await this.query<
      {
        id: string;
        key: string;
        name: string;
        description: string | null;
        is_system: boolean;
        permissions: { key: PermissionKey; scope: PermissionScope }[];
      }[]
    >(
      `SELECT r.id, r.key, r.name, r.description, r.is_system,
              COALESCE(json_agg(json_build_object('key', p.key, 'scope', rp.scope) ORDER BY p.key)
                       FILTER (WHERE p.key IS NOT NULL), '[]') AS permissions
         FROM roles r
         LEFT JOIN role_permissions rp ON rp.role_id = r.id
         LEFT JOIN permissions p ON p.id = rp.permission_id
        GROUP BY r.id
        ORDER BY r.is_system DESC, r.name`,
    );
    return rows.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      description: r.description,
      isSystem: r.is_system,
      permissions: r.permissions,
    }));
  }

  async listPermissions(): Promise<PermissionInfo[]> {
    return this.query<PermissionInfo[]>(
      'SELECT key, module, description FROM permissions ORDER BY key',
    );
  }

  /** Serialises changes that affect who is an owner, so two admins cannot remove the last two owners at once. */
  private async lockOwnership(): Promise<void> {
    await this.query("SELECT pg_advisory_xact_lock(hashtext('buildflow.owner-guard'))");
  }

  private async resolveRoles(keys: string[]): Promise<string[]> {
    if (keys.length === 0) {
      throw new ValidationProblem([
        { field: 'roleKeys', code: 'required', message: 'Give the user at least one role.' },
      ]);
    }
    const rows = await this.query<{ id: string; key: string }[]>(
      'SELECT id, key FROM roles WHERE key = ANY($1::text[])',
      [keys],
    );
    const unknown = keys.filter((k) => !rows.some((r) => r.key === k));
    if (unknown.length > 0) {
      throw new ValidationProblem([
        { field: 'roleKeys', code: 'unknownRole', message: `Unknown role: ${unknown.join(', ')}` },
      ]);
    }
    return rows.map((r) => r.id);
  }

  private async setRoles(userId: string, roleIds: string[], actorId: string): Promise<void> {
    await this.query(
      'DELETE FROM user_roles WHERE user_id = $1 AND NOT (role_id = ANY($2::uuid[]))',
      [userId, roleIds],
    );
    await this.query(
      `INSERT INTO user_roles (user_id, role_id, created_by)
       SELECT $1, unnest($2::uuid[]), $3 ON CONFLICT DO NOTHING`,
      [userId, roleIds, actorId],
    );
  }

  private async assertEmployeeFree(employeeId: string, userId: string | null): Promise<void> {
    const [employee] = await this.query<{ user_id: string | null }[]>(
      'SELECT (SELECT id FROM users WHERE employee_id = e.id) AS user_id FROM employees e WHERE e.id = $1',
      [employeeId],
    );
    if (!employee) {
      throw new ValidationProblem([
        { field: 'employeeId', code: 'notFound', message: 'Employee not found.' },
      ]);
    }
    if (employee.user_id && employee.user_id !== userId) {
      throw new ConflictProblem('This employee is already linked to another user.', [
        { field: 'employeeId', code: 'taken', message: 'Already linked to another user.' },
      ]);
    }
  }

  private emailTaken(): ConflictProblem {
    return new ConflictProblem('A user with this e-mail address already exists.', [
      { field: 'email', code: 'taken', message: 'Already in use.' },
    ]);
  }
}
