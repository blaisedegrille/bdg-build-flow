import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

/**
 * Opaque tokens for refresh cookies and password links: `<id>.<secret>`.
 * The id locates the row; only SHA-256 of the 256-bit secret is stored, so a database
 * leak does not reveal usable tokens.
 */
export interface OpaqueToken {
  id: string;
  secret: string;
  /** What the client receives. */
  value: string;
  /** What the database stores. */
  hash: Buffer;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SECRET = /^[A-Za-z0-9_-]{43}$/;

export function hashSecret(secret: string): Buffer {
  return createHash('sha256').update(secret, 'utf8').digest();
}

export function createOpaqueToken(id: string = randomUUID()): OpaqueToken {
  const secret = randomBytes(32).toString('base64url');
  return { id, secret, value: `${id}.${secret}`, hash: hashSecret(secret) };
}

/** Splits a presented token; null if it is not well-formed. */
export function parseOpaqueToken(value: unknown): { id: string; secret: string } | null {
  if (typeof value !== 'string') return null;
  const dot = value.indexOf('.');
  if (dot < 0) return null;
  const id = value.slice(0, dot);
  const secret = value.slice(dot + 1);
  return UUID.test(id) && SECRET.test(secret) ? { id, secret } : null;
}

/** Constant-time comparison of a presented secret against a stored hash. */
export function secretMatches(secret: string, storedHash: Buffer): boolean {
  const actual = hashSecret(secret);
  return actual.length === storedHash.length && timingSafeEqual(actual, storedHash);
}
