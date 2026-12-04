import { Injectable } from '@nestjs/common';
import type { PasswordLink } from '@buildflow/contracts';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { IsNull } from 'typeorm';
import {
  createOpaqueToken,
  parseOpaqueToken,
  secretMatches,
} from '../../common/security/opaque-token.js';
import { PasswordTokenEntity, type PasswordTokenPurpose } from '../identity/entities/index.js';

const HOUR_MS = 3_600_000;
export const PASSWORD_LINK_TTL_HOURS: Record<PasswordTokenPurpose, number> = {
  invite: 72,
  reset: 24,
};
export const SET_PASSWORD_PATH = '/auth/set-password';

/**
 * One-time links for setting a password: invites for new users and resets.
 * A new link replaces any unused one for the same user.
 */
@Injectable()
export class PasswordLinkService {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repo() {
    return this.txHost.tx.getRepository(PasswordTokenEntity);
  }

  async create(
    userId: string,
    purpose: PasswordTokenPurpose,
    createdBy: string | null,
    now = new Date(),
  ): Promise<PasswordLink> {
    await this.repo.delete({ userId, usedAt: IsNull() });
    const token = createOpaqueToken();
    const expiresAt = new Date(now.getTime() + PASSWORD_LINK_TTL_HOURS[purpose] * HOUR_MS);
    await this.repo.insert({
      id: token.id,
      userId,
      tokenHash: token.hash,
      purpose,
      expiresAt,
      createdAt: now,
      createdBy,
    });
    return {
      token: token.value,
      path: `${SET_PASSWORD_PATH}?token=${encodeURIComponent(token.value)}`,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /**
   * Marks a valid, unused, unexpired link as used and returns its user. Call inside the
   * transaction that sets the password, so a failed password change leaves the link usable.
   */
  async consume(
    presented: string,
    now = new Date(),
  ): Promise<{ userId: string; purpose: PasswordTokenPurpose } | null> {
    const parsed = parseOpaqueToken(presented);
    if (!parsed) return null;
    const row = await this.repo
      .createQueryBuilder('t')
      .addSelect('t.tokenHash')
      .where('t.id = :id', { id: parsed.id })
      .setLock('pessimistic_write')
      .getOne();
    if (
      !row ||
      row.usedAt ||
      row.expiresAt <= now ||
      !secretMatches(parsed.secret, row.tokenHash)
    ) {
      return null;
    }
    await this.repo.update({ id: row.id }, { usedAt: now });
    return { userId: row.userId, purpose: row.purpose };
  }
}
