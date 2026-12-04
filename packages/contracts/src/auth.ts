import type { PermissionGrants } from './permissions.js';

export interface LoginRequest {
  email: string;
  password: string;
}

/** The signed-in user as the web app sees it. */
export interface CurrentUser {
  id: string;
  email: string;
  fullName: string;
  employeeId: string | null;
  roles: string[];
  permissions: PermissionGrants;
}

/**
 * Response of login and refresh. The refresh token is never in the body: it travels
 * only in an HttpOnly cookie. The access token lives in memory in the web app.
 */
export interface AuthSession {
  accessToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
  user: CurrentUser;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

/** Sets a password from an invite or reset link. */
export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
}

/** A one-time link for setting a password (new user invite or reset). */
export interface PasswordLink {
  token: string;
  /** Web app path to open, e.g. `/auth/set-password?token=…`. */
  path: string;
  expiresAt: string;
}

/** Header the web app sends on cookie-authenticated auth calls (CSRF defence). */
export const CSRF_HEADER = 'X-Requested-With';
export const CSRF_HEADER_VALUE = 'BuildFlow';
