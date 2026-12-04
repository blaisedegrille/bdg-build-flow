import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { AuthSession } from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { ValidationProblem } from '../../common/errors/problem.exception.js';
import { PasswordHasher } from '../../common/security/password-hasher.js';
import { checkPasswordPolicy } from '../../common/security/password-policy.js';
import { type AuthUser, toCurrentUser } from '../access-control/auth-user.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import { PrincipalLoader } from '../access-control/principal-loader.js';
import { TokenService } from '../access-control/token.service.js';
import { UserEntity } from '../identity/entities/index.js';
import type { ClientInfo } from './client-info.js';
import { PasswordLinkService } from './password-link.service.js';
import { SessionService } from './session.service.js';

/** Failed sign-ins before an account is locked, and for how long. */
export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MS = 15 * 60_000;

const INVALID_CREDENTIALS = 'Invalid e-mail address or password.';

export interface AuthResult {
  session: AuthSession;
  refreshToken: string;
  refreshExpiresAt: Date;
}

@Injectable()
export class AuthService {
  /** Hash checked when the user does not exist, so response time does not reveal it. */
  private dummyHash?: Promise<string>;

  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly links: PasswordLinkService,
    private readonly tokens: TokenService,
    private readonly principals: PrincipalLoader,
    private readonly activity: ActivityLogService,
  ) {}

  private get users() {
    return this.txHost.tx.getRepository(UserEntity);
  }

  /**
   * Not one transaction on purpose: a failed attempt must be counted (committed) even
   * though the call ends in an error.
   */
  async login(
    email: string,
    password: string,
    client: ClientInfo,
    now = new Date(),
  ): Promise<AuthResult> {
    const user = await this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.email = :email', { email: email.trim() })
      .getOne();

    const usable =
      user && user.isActive && user.passwordHash && !(user.lockedUntil && user.lockedUntil > now);
    if (!usable) {
      await this.hasher.verify(password, await this.getDummyHash());
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    if (!(await this.hasher.verify(password, user.passwordHash!))) {
      const failed = user.failedLoginCount + 1;
      await this.users.update(
        { id: user.id },
        failed >= MAX_FAILED_LOGINS
          ? { failedLoginCount: 0, lockedUntil: new Date(now.getTime() + LOCKOUT_MS) }
          : { failedLoginCount: failed },
      );
      if (failed >= MAX_FAILED_LOGINS) {
        await this.activity.record({
          action: 'auth.locked',
          entityType: 'user',
          entityId: user.id,
          summary: `Fiók zárolva ${MAX_FAILED_LOGINS} sikertelen belépés után: ${user.fullName}`,
        });
      }
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    await this.users.update(
      { id: user.id },
      {
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: now,
        ...(this.hasher.needsRehash(user.passwordHash!)
          ? { passwordHash: await this.hasher.hash(password) }
          : {}),
      },
    );
    const issued = await this.sessions.start(user.id, client, now);
    await this.activity.record({
      action: 'auth.login',
      entityType: 'user',
      entityId: user.id,
      summary: `Bejelentkezés: ${user.fullName}`,
    });
    return this.result(user.id, issued.familyId, issued.refreshToken, issued.expiresAt);
  }

  async refresh(refreshToken: string | undefined, client: ClientInfo): Promise<AuthResult> {
    const rotated = await this.sessions.rotate(refreshToken, client);
    if (!rotated.ok) throw new UnauthorizedException('Your session has ended. Sign in again.');
    return this.result(rotated.userId, rotated.familyId, rotated.refreshToken, rotated.expiresAt);
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    const familyId = await this.sessions.familyOf(refreshToken);
    if (familyId) await this.sessions.revokeFamily(familyId, 'logout');
  }

  async logoutEverywhere(user: AuthUser): Promise<void> {
    await this.sessions.revokeAllForUser(user.id, 'logout_all');
  }

  /** Changes the password and ends every other session of the user. */
  @Transactional()
  async changePassword(
    user: AuthUser,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const row = await this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.id = :id', { id: user.id })
      .setLock('pessimistic_write')
      .getOneOrFail();
    if (!row.passwordHash || !(await this.hasher.verify(currentPassword, row.passwordHash))) {
      throw new ValidationProblem([
        {
          field: 'currentPassword',
          code: 'wrongPassword',
          message: 'The current password is incorrect.',
        },
      ]);
    }
    await this.setPassword(row, newPassword);
    await this.sessions.revokeAllForUser(user.id, 'password_changed', user.sessionFamilyId);
    await this.activity.record({
      action: 'auth.password-changed',
      entityType: 'user',
      entityId: user.id,
      summary: 'Jelszó módosítva',
    });
  }

  /** Sets a password from an invite or reset link and ends all sessions of the user. */
  @Transactional()
  async resetPassword(token: string, newPassword: string): Promise<void> {
    const invalid = new ValidationProblem([
      { field: 'token', code: 'invalidToken', message: 'This link is invalid or has expired.' },
    ]);
    const link = await this.links.consume(token);
    if (!link) throw invalid;
    const row = await this.users.findOne({ where: { id: link.userId } });
    if (!row?.isActive) throw invalid;
    await this.setPassword(row, newPassword);
    await this.sessions.revokeAllForUser(row.id, 'password_changed');
    await this.activity.record({
      action: link.purpose === 'invite' ? 'auth.invite-accepted' : 'auth.password-reset',
      entityType: 'user',
      entityId: row.id,
      summary:
        link.purpose === 'invite'
          ? `Meghívó elfogadva: ${row.fullName}`
          : `Jelszó visszaállítva: ${row.fullName}`,
    });
  }

  private async setPassword(user: UserEntity, newPassword: string): Promise<void> {
    const errors = checkPasswordPolicy(newPassword, { email: user.email, fullName: user.fullName });
    if (errors.length > 0) throw new ValidationProblem(errors);
    await this.users.update(
      { id: user.id },
      {
        passwordHash: await this.hasher.hash(newPassword),
        passwordChangedAt: new Date(),
        mustChangePassword: false,
        failedLoginCount: 0,
        lockedUntil: null,
      },
    );
  }

  private async result(
    userId: string,
    familyId: string,
    refreshToken: string,
    refreshExpiresAt: Date,
  ): Promise<AuthResult> {
    const principal = await this.principals.load(userId, familyId);
    if (!principal) throw new UnauthorizedException(INVALID_CREDENTIALS);
    return {
      session: {
        accessToken: await this.tokens.signAccessToken(userId, familyId),
        expiresIn: this.tokens.accessTokenTtlSeconds,
        user: toCurrentUser(principal),
      },
      refreshToken,
      refreshExpiresAt,
    };
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= this.hasher.hash('dummy password for timing equalisation');
    return this.dummyHash;
  }
}
