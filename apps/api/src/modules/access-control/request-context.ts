import { Injectable } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { CLS_CLIENT_IP } from '../../common/context/request-id.js';
import { type AuthUser, CLS_AUTH_USER } from './auth-user.js';

/** Who is acting in the current request: for createdBy/updatedBy columns and audit logs. */
@Injectable()
export class RequestContext {
  constructor(private readonly cls: ClsService) {}

  get user(): AuthUser | undefined {
    return this.cls.isActive() ? this.cls.get<AuthUser | undefined>(CLS_AUTH_USER) : undefined;
  }

  get userId(): string | null {
    return this.user?.id ?? null;
  }

  get requestId(): string | null {
    return this.cls.isActive() ? (this.cls.getId() ?? null) : null;
  }

  get ip(): string | null {
    return this.cls.isActive() ? (this.cls.get<string | null>(CLS_CLIENT_IP) ?? null) : null;
  }
}
