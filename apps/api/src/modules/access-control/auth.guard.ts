import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ClsService } from 'nestjs-cls';
import { ACCESS_RULE, type AccessRule } from './access.decorators.js';
import { type AuthUser, CLS_AUTH_USER } from './auth-user.js';
import { PrincipalLoader } from './principal-loader.js';
import { TokenService } from './token.service.js';

function bearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}

/**
 * Global guard. Authentication comes from the Bearer access token; authorization from
 * the route's access rule. Routes without a rule are denied (and the app will not even
 * start with one, see RouteAccessAudit).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly principals: PrincipalLoader,
    private readonly cls: ClsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;

    const rule = this.reflector.getAllAndOverride<AccessRule | undefined>(ACCESS_RULE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (rule === undefined) throw new ForbiddenException();
    if (rule.kind === 'public') return true;

    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const token = bearerToken(req);
    const claims = token ? await this.tokens.verifyAccessToken(token) : null;
    if (!claims) throw new UnauthorizedException('Sign in to continue.');

    const user = await this.principals.load(claims.sub, claims.sid);
    if (!user) throw new UnauthorizedException('Your session has ended. Sign in again.');

    req.user = user;
    if (this.cls.isActive()) this.cls.set(CLS_AUTH_USER, user);

    if (rule.kind === 'permissions' && !rule.keys.every((key) => user.permissions[key])) {
      throw new ForbiddenException('You do not have permission to do this.');
    }
    return true;
  }
}
