import { Injectable } from '@nestjs/common';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { IsNull } from 'typeorm';
import {
  createOpaqueToken,
  parseOpaqueToken,
  secretMatches,
} from '../../common/security/opaque-token.js';
import { AppConfig } from '../../config/app-config.js';
import { type SessionRevokeReason, UserSessionEntity } from '../identity/entities/index.js';
import type { ClientInfo } from './client-info.js';

const DAY_MS = 86_400_000;

/**
 * Window in which an already-rotated refresh token is still accepted. Two browser tabs may
 * refresh at the same moment with the same cookie; both should succeed. Outside this window,
 * a rotated token being presented again means it was copied: the whole family is revoked.
 */
export const ROTATION_GRACE_MS = 10_000;

export interface IssuedRefreshToken {
  userId: string;
  familyId: string;
  refreshToken: string;
  expiresAt: Date;
}

export type RotationResult =
  | ({ ok: true } & IssuedRefreshToken)
  | { ok: false; reason: 'invalid' | 'revoked' | 'expired' | 'reuse_detected' | 'inactive_user' };

@Injectable()
export class SessionService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly config: AppConfig,
  ) {}

  private get repo() {
    return this.txHost.tx.getRepository(UserSessionEntity);
  }

  /** Starts a new session family at login. */
  async start(userId: string, client: ClientInfo, now = new Date()): Promise<IssuedRefreshToken> {
    const token = createOpaqueToken();
    const familyExpiresAt = new Date(now.getTime() + this.config.env.SESSION_MAX_DAYS * DAY_MS);
    const expiresAt = this.idleExpiry(now, familyExpiresAt);
    await this.repo.insert({
      id: token.id,
      userId,
      familyId: token.id,
      parentId: null,
      tokenHash: token.hash,
      createdAt: now,
      expiresAt,
      familyExpiresAt,
      ip: client.ip,
      userAgent: client.userAgent,
    });
    return { userId, familyId: token.id, refreshToken: token.value, expiresAt };
  }

  /**
   * Exchanges a refresh token for a new one. Never throws for bad tokens: it returns a
   * failure, so a revocation made here (reuse detection) is committed, not rolled back.
   */
  @Transactional()
  async rotate(
    presented: string | undefined,
    client: ClientInfo,
    now = new Date(),
  ): Promise<RotationResult> {
    const parsed = parseOpaqueToken(presented);
    if (!parsed) return { ok: false, reason: 'invalid' };

    const row = await this.repo
      .createQueryBuilder('s')
      .addSelect('s.tokenHash')
      .where('s.id = :id', { id: parsed.id })
      .setLock('pessimistic_write')
      .getOne();
    if (!row || !secretMatches(parsed.secret, row.tokenHash))
      return { ok: false, reason: 'invalid' };
    if (row.revokedAt) return { ok: false, reason: 'revoked' };
    if (row.expiresAt <= now || row.familyExpiresAt <= now) return { ok: false, reason: 'expired' };

    if (row.rotatedAt && now.getTime() - row.rotatedAt.getTime() > ROTATION_GRACE_MS) {
      await this.revokeFamily(row.familyId, 'reuse_detected', now);
      return { ok: false, reason: 'reuse_detected' };
    }

    const [user] = await this.txHost.tx.query<{ is_active: boolean }[]>(
      'SELECT is_active FROM users WHERE id = $1',
      [row.userId],
    );
    if (!user?.is_active) {
      await this.revokeFamily(row.familyId, 'deactivated', now);
      return { ok: false, reason: 'inactive_user' };
    }

    await this.repo.update({ id: row.id }, { rotatedAt: row.rotatedAt ?? now, lastUsedAt: now });

    const next = createOpaqueToken();
    const expiresAt = this.idleExpiry(now, row.familyExpiresAt);
    await this.repo.insert({
      id: next.id,
      userId: row.userId,
      familyId: row.familyId,
      parentId: row.id,
      tokenHash: next.hash,
      createdAt: now,
      expiresAt,
      familyExpiresAt: row.familyExpiresAt,
      ip: client.ip,
      userAgent: client.userAgent,
    });
    return {
      ok: true,
      userId: row.userId,
      familyId: row.familyId,
      refreshToken: next.value,
      expiresAt,
    };
  }

  /** The family of a presented refresh token, if the token is genuine. */
  async familyOf(presented: string | undefined): Promise<string | null> {
    const parsed = parseOpaqueToken(presented);
    if (!parsed) return null;
    const row = await this.repo
      .createQueryBuilder('s')
      .addSelect('s.tokenHash')
      .where('s.id = :id', { id: parsed.id })
      .getOne();
    return row && secretMatches(parsed.secret, row.tokenHash) ? row.familyId : null;
  }

  async revokeFamily(
    familyId: string,
    reason: SessionRevokeReason,
    now = new Date(),
  ): Promise<void> {
    await this.repo.update(
      { familyId, revokedAt: IsNull() },
      { revokedAt: now, revokeReason: reason },
    );
  }

  /** Revokes all of a user's sessions, optionally keeping one family (the caller's own). */
  async revokeAllForUser(
    userId: string,
    reason: SessionRevokeReason,
    exceptFamilyId?: string,
    now = new Date(),
  ): Promise<void> {
    const qb = this.repo
      .createQueryBuilder()
      .update()
      .set({ revokedAt: now, revokeReason: reason })
      .where('user_id = :userId AND revoked_at IS NULL', { userId });
    if (exceptFamilyId) qb.andWhere('family_id <> :exceptFamilyId', { exceptFamilyId });
    await qb.execute();
  }

  private idleExpiry(now: Date, familyExpiresAt: Date): Date {
    const idle = new Date(now.getTime() + this.config.env.SESSION_IDLE_DAYS * DAY_MS);
    return idle < familyExpiresAt ? idle : familyExpiresAt;
  }
}
