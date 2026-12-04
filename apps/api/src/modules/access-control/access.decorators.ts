import { type ExecutionContext, SetMetadata, createParamDecorator } from '@nestjs/common';
import type { PermissionKey } from '@buildflow/contracts';
import type { Request } from 'express';
import type { AuthUser } from './auth-user.js';

/**
 * Every route must declare exactly how it is protected (deny by default):
 * - @Public()                    no sign-in needed (login, health)
 * - @AuthenticatedOnly()         any signed-in user (own profile, logout)
 * - @RequirePermissions(...)     signed in and holding every listed permission
 * The app refuses to start if a route declares none of them (RouteAccessAudit).
 */
export type AccessRule =
  | { kind: 'public' }
  | { kind: 'authenticated' }
  | { kind: 'permissions'; keys: readonly PermissionKey[] };

export const ACCESS_RULE = 'buildflow:access-rule';

export const Public = (): MethodDecorator & ClassDecorator =>
  SetMetadata<string, AccessRule>(ACCESS_RULE, { kind: 'public' });

export const AuthenticatedOnly = (): MethodDecorator & ClassDecorator =>
  SetMetadata<string, AccessRule>(ACCESS_RULE, { kind: 'authenticated' });

export const RequirePermissions = (
  ...keys: [PermissionKey, ...PermissionKey[]]
): MethodDecorator & ClassDecorator =>
  SetMetadata<string, AccessRule>(ACCESS_RULE, { kind: 'permissions', keys });

/** The authenticated user. Only valid on routes that are not @Public(). */
export const CurrentAuthUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => {
    const user = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>().user;
    if (!user) throw new Error('CurrentAuthUser used on a route without authentication');
    return user;
  },
);
