import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  type PermissionGrants,
  type PermissionKey,
  type PermissionScope,
  SCOPE_RANK,
} from '@buildflow/contracts';
import { DataSource } from 'typeorm';
import type { AuthUser } from './auth-user.js';

interface UserRow {
  id: string;
  email: string;
  full_name: string;
  employee_id: string | null;
  roles: string[];
}

/** Merges role grants: each permission gets the widest scope any role gives. */
export function mergeGrants(rows: { key: string; scope: PermissionScope }[]): PermissionGrants {
  const grants: PermissionGrants = {};
  for (const { key, scope } of rows) {
    const current = grants[key as PermissionKey];
    if (current === undefined || SCOPE_RANK[scope] > SCOPE_RANK[current]) {
      grants[key as PermissionKey] = scope;
    }
  }
  return grants;
}

/**
 * Loads the principal for an access token on every request, so deactivating a user,
 * logging out or changing roles takes effect immediately rather than at token expiry.
 */
@Injectable()
export class PrincipalLoader {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async load(userId: string, sessionFamilyId: string): Promise<AuthUser | null> {
    const [user] = await this.db.query<UserRow[]>(
      `SELECT u.id, u.email, u.full_name, u.employee_id,
              COALESCE(array_agg(r.key ORDER BY r.key) FILTER (WHERE r.key IS NOT NULL), '{}') AS roles
         FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN roles r ON r.id = ur.role_id
        WHERE u.id = $1
          AND u.is_active
          AND EXISTS (
                SELECT 1 FROM user_sessions s
                 WHERE s.family_id = $2 AND s.user_id = u.id
                   AND s.revoked_at IS NULL AND s.rotated_at IS NULL
                   AND s.expires_at > now())
        GROUP BY u.id`,
      [userId, sessionFamilyId],
    );
    if (!user) return null;

    const grants = await this.db.query<{ key: string; scope: PermissionScope }[]>(
      `SELECT p.key, rp.scope
         FROM user_roles ur
         JOIN role_permissions rp ON rp.role_id = ur.role_id
         JOIN permissions p ON p.id = rp.permission_id
        WHERE ur.user_id = $1`,
      [userId],
    );

    return {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      employeeId: user.employee_id,
      roles: user.roles,
      permissions: mergeGrants(grants),
      sessionFamilyId,
    };
  }
}
