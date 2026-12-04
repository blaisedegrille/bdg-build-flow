import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ClsService } from 'nestjs-cls';
import { ACCESS_RULE, type AccessRule } from './access.decorators.js';
import { AuthGuard } from './auth.guard.js';
import type { AuthUser } from './auth-user.js';
import { mergeGrants, type PrincipalLoader } from './principal-loader.js';
import type { TokenService } from './token.service.js';

describe('mergeGrants', () => {
  it('keeps the widest scope per permission', () => {
    expect(
      mergeGrants([
        { key: 'projects.read', scope: 'assigned' },
        { key: 'projects.read', scope: 'all' },
        { key: 'projects.read', scope: 'own' },
        { key: 'tasks.read', scope: 'own' },
      ]),
    ).toEqual({ 'projects.read': 'all', 'tasks.read': 'own' });
  });
});

describe('AuthGuard', () => {
  const user: AuthUser = {
    id: 'u1',
    email: 'a@b.hu',
    fullName: 'A B',
    employeeId: null,
    roles: ['worker'],
    permissions: { 'projects.read': 'assigned' },
    sessionFamilyId: 'f1',
  };

  function setup(
    rule: AccessRule | undefined,
    authorization?: string,
    principal: AuthUser | null = user,
  ) {
    const handler = () => undefined;
    class TestController {}
    if (rule) Reflect.defineMetadata(ACCESS_RULE, rule, handler);
    const req: { headers: Record<string, string>; user?: AuthUser } = {
      headers: authorization ? { authorization } : {},
    };
    const context = {
      getType: () => 'http',
      getHandler: () => handler,
      getClass: () => TestController,
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    const verifyAccessToken = vi.fn(async (token: string) =>
      token === 'good' ? { sub: 'u1', sid: 'f1' } : null,
    );
    const load = vi.fn(async () => principal);
    const set = vi.fn();
    const guard = new AuthGuard(
      new Reflector(),
      { verifyAccessToken } as unknown as TokenService,
      { load } as unknown as PrincipalLoader,
      { isActive: () => true, set } as unknown as ClsService,
    );
    return { guard, context, req, verifyAccessToken, load, set };
  }

  it('denies routes without an access rule', async () => {
    const { guard, context } = setup(undefined, 'Bearer good');
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets public routes through without a token', async () => {
    const { guard, context, verifyAccessToken } = setup({ kind: 'public' });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it.each([undefined, 'Basic good', 'Bearer bad', 'Bearer'])(
    'rejects authorization %j',
    async (header) => {
      const { guard, context } = setup({ kind: 'authenticated' }, header);
      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    },
  );

  it('rejects a valid token whose session or user is gone', async () => {
    const { guard, context, load } = setup({ kind: 'authenticated' }, 'Bearer good', null);
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(load).toHaveBeenCalledWith('u1', 'f1');
  });

  it('attaches the user to the request and context', async () => {
    const { guard, context, req, set } = setup({ kind: 'authenticated' }, 'Bearer good');
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(req.user).toBe(user);
    expect(set).toHaveBeenCalledWith('auth.user', user);
  });

  it('checks every required permission', async () => {
    const allowed = setup({ kind: 'permissions', keys: ['projects.read'] }, 'Bearer good');
    await expect(allowed.guard.canActivate(allowed.context)).resolves.toBe(true);
    const denied = setup(
      { kind: 'permissions', keys: ['projects.read', 'finance.read'] },
      'Bearer good',
    );
    await expect(denied.guard.canActivate(denied.context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
