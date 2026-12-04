import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Argon2id password hashing with Node's built-in implementation (no native add-on).
 * Parameters follow the OWASP recommendation (19 MiB, 2 passes, 1 lane). Hashes are
 * stored as standard PHC strings, so parameters can be raised later: `needsRehash`
 * tells the login flow to upgrade a hash after a successful sign-in.
 */
export interface Argon2Params {
  memoryKiB: number;
  passes: number;
  parallelism: number;
}

export const DEFAULT_ARGON2_PARAMS: Argon2Params = { memoryKiB: 19_456, passes: 2, parallelism: 1 };

const SALT_BYTES = 16;
const TAG_BYTES = 32;
const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

const b64 = (buf: Buffer): string => buf.toString('base64').replace(/=+$/, '');

function derive(
  password: string,
  salt: Buffer,
  params: Argon2Params,
  tagLength: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message: Buffer.from(password.normalize('NFKC'), 'utf8'),
        nonce: salt,
        memory: params.memoryKiB,
        passes: params.passes,
        parallelism: params.parallelism,
        tagLength,
      },
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });
}

export class PasswordHasher {
  constructor(private readonly params: Argon2Params = DEFAULT_ARGON2_PARAMS) {}

  async hash(password: string): Promise<string> {
    const salt = randomBytes(SALT_BYTES);
    const tag = await derive(password, salt, this.params, TAG_BYTES);
    const { memoryKiB: m, passes: t, parallelism: p } = this.params;
    return `$argon2id$v=19$m=${m},t=${t},p=${p}$${b64(salt)}$${b64(tag)}`;
  }

  /** Constant-time check. Returns false (never throws) for malformed hashes. */
  async verify(password: string, phc: string): Promise<boolean> {
    const match = PHC.exec(phc);
    if (!match) return false;
    const [, m, t, p, saltB64, tagB64] = match as unknown as [
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const expected = Buffer.from(tagB64, 'base64');
    const actual = await derive(
      password,
      Buffer.from(saltB64, 'base64'),
      { memoryKiB: Number(m), passes: Number(t), parallelism: Number(p) },
      expected.length,
    );
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  needsRehash(phc: string): boolean {
    const match = PHC.exec(phc);
    if (!match) return true;
    return (
      Number(match[1]) !== this.params.memoryKiB ||
      Number(match[2]) !== this.params.passes ||
      Number(match[3]) !== this.params.parallelism
    );
  }
}
