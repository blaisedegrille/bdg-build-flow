import { ForbiddenException } from '@nestjs/common';
import { API_PREFIX, API_VERSION, CSRF_HEADER, CSRF_HEADER_VALUE } from '@buildflow/contracts';
import type { Request, Response } from 'express';

/**
 * The refresh token travels only in this cookie: HttpOnly (no script access), SameSite=Strict
 * (never sent cross-site), Secure, and scoped to the auth endpoints.
 */
export const REFRESH_COOKIE = 'bf_refresh';
export const REFRESH_COOKIE_PATH = `/${API_PREFIX}/v${API_VERSION}/auth`;

export function setRefreshCookie(
  res: Response,
  token: string,
  expires: Date,
  secure: boolean,
): void {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
    expires,
  });
}

export function clearRefreshCookie(res: Response, secure: boolean): void {
  res.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
  });
}

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/**
 * Cookie-authenticated endpoints also require a custom header. Browsers do not let other
 * sites add custom headers to cross-site requests, which, with SameSite=Strict, blocks CSRF.
 */
export function assertCsrfHeader(req: Request): void {
  if (req.headers[CSRF_HEADER.toLowerCase()] !== CSRF_HEADER_VALUE) {
    throw new ForbiddenException(`Missing ${CSRF_HEADER} header.`);
  }
}
