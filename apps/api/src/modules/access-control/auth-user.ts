import type { CurrentUser, PermissionGrants } from '@buildflow/contracts';

/** The authenticated principal of a request, loaded fresh from the database per request. */
export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  employeeId: string | null;
  roles: string[];
  permissions: PermissionGrants;
  /** Session family of the access token (logout revokes it). */
  sessionFamilyId: string;
}

/** Key of the authenticated user in the request context (nestjs-cls). */
export const CLS_AUTH_USER = 'auth.user';

export function toCurrentUser(user: AuthUser): CurrentUser {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    employeeId: user.employeeId,
    roles: user.roles,
    permissions: user.permissions,
  };
}
