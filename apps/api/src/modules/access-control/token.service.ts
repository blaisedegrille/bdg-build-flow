import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AppConfig } from '../../config/app-config.js';

export interface AccessTokenClaims {
  /** User ID. */
  sub: string;
  /** Session family ID. */
  sid: string;
}

const ISSUER = 'buildflow-api';
const AUDIENCE = 'buildflow-web';

/** Short-lived access tokens (JWT, HS256). Refresh tokens are opaque and live in a cookie. */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
  ) {}

  get accessTokenTtlSeconds(): number {
    return this.config.env.ACCESS_TOKEN_TTL_SECONDS;
  }

  signAccessToken(userId: string, sessionFamilyId: string): Promise<string> {
    return this.jwt.signAsync(
      { sid: sessionFamilyId },
      {
        subject: userId,
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithm: 'HS256',
        expiresIn: this.accessTokenTtlSeconds,
        secret: this.config.env.JWT_SECRET,
      },
    );
  }

  /** Returns the claims, or null for any invalid, expired or foreign token. */
  async verifyAccessToken(token: string): Promise<AccessTokenClaims | null> {
    try {
      const claims = await this.jwt.verifyAsync<Partial<AccessTokenClaims>>(token, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ['HS256'],
        secret: this.config.env.JWT_SECRET,
      });
      return typeof claims.sub === 'string' && typeof claims.sid === 'string'
        ? { sub: claims.sub, sid: claims.sid }
        : null;
    } catch {
      return null;
    }
  }
}
