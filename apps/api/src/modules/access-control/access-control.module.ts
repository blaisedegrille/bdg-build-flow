import { Global, Module } from '@nestjs/common';
import { APP_GUARD, DiscoveryModule } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AuthGuard } from './auth.guard.js';
import { PermissionSyncService } from './permission-sync.service.js';
import { PrincipalLoader } from './principal-loader.js';
import { ProjectAccessPolicy } from './project-access.policy.js';
import { RequestContext } from './request-context.js';
import { RouteAccessAudit } from './route-access-audit.js';
import { TokenService } from './token.service.js';

/**
 * Authentication and authorization enforcement for every route. Registered after
 * PlatformModule, so rate limiting runs before token checks.
 */
@Global()
@Module({
  imports: [DiscoveryModule, JwtModule.register({})],
  providers: [
    TokenService,
    PrincipalLoader,
    RequestContext,
    ProjectAccessPolicy,
    PermissionSyncService,
    RouteAccessAudit,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [TokenService, PrincipalLoader, RequestContext, ProjectAccessPolicy],
})
export class AccessControlModule {}
