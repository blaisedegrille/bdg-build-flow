import { ForbiddenException } from '@nestjs/common';
import type { Request } from 'express';
import { assertCsrfHeader, readCookie } from './refresh-cookie.js';

const req = (headers: Record<string, string>) => ({ headers }) as unknown as Request;

describe('readCookie', () => {
  it('finds a cookie among others and decodes it', () => {
    expect(readCookie(req({ cookie: 'a=1; bf_refresh=x%2Ey; b=2' }), 'bf_refresh')).toBe('x.y');
  });

  it('returns undefined when absent or malformed', () => {
    expect(readCookie(req({}), 'bf_refresh')).toBeUndefined();
    expect(readCookie(req({ cookie: 'xbf_refresh=1' }), 'bf_refresh')).toBeUndefined();
    expect(readCookie(req({ cookie: 'bf_refresh=%E0%A4%A' }), 'bf_refresh')).toBeUndefined();
  });
});

describe('assertCsrfHeader', () => {
  it('requires the custom header', () => {
    expect(() => assertCsrfHeader(req({}))).toThrow(ForbiddenException);
    expect(() => assertCsrfHeader(req({ 'x-requested-with': 'XMLHttpRequest' }))).toThrow(
      ForbiddenException,
    );
    expect(() => assertCsrfHeader(req({ 'x-requested-with': 'BuildFlow' }))).not.toThrow();
  });
});
