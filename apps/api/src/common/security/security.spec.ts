import { randomUUID } from 'node:crypto';
import { PasswordHasher } from './password-hasher.js';
import { checkPasswordPolicy } from './password-policy.js';
import { createOpaqueToken, parseOpaqueToken, secretMatches } from './opaque-token.js';

// Small parameters keep the tests fast; production uses DEFAULT_ARGON2_PARAMS.
const hasher = new PasswordHasher({ memoryKiB: 1024, passes: 1, parallelism: 1 });

describe('PasswordHasher', () => {
  it('hashes to a salted PHC string and verifies it', async () => {
    const a = await hasher.hash('correct horse battery staple');
    const b = await hasher.hash('correct horse battery staple');
    expect(a).toMatch(/^\$argon2id\$v=19\$m=1024,t=1,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
    expect(a).not.toBe(b);
    await expect(hasher.verify('correct horse battery staple', a)).resolves.toBe(true);
    await expect(hasher.verify('correct horse battery stapl', a)).resolves.toBe(false);
  });

  it('treats Unicode equivalents alike (NFKC) and keeps accents significant', async () => {
    const hash = await hasher.hash('Árvíztűrő tükörfúrógép');
    await expect(hasher.verify('Árvíztűrő tükörfúrógép', hash)).resolves.toBe(true);
    await expect(hasher.verify('Arvizturo tukorfurogep', hash)).resolves.toBe(false);
  });

  it('returns false for malformed hashes instead of throwing', async () => {
    await expect(hasher.verify('x', 'not-a-hash')).resolves.toBe(false);
    await expect(hasher.verify('x', '')).resolves.toBe(false);
  });

  it('asks for a rehash when parameters change', async () => {
    const hash = await hasher.hash('long enough password');
    expect(hasher.needsRehash(hash)).toBe(false);
    expect(new PasswordHasher().needsRehash(hash)).toBe(true);
    expect(hasher.needsRehash('garbage')).toBe(true);
  });
});

describe('checkPasswordPolicy', () => {
  const codes = (pw: string, ctx = {}) => checkPasswordPolicy(pw, ctx).map((e) => e.code);

  it('accepts long passphrases', () => {
    expect(codes('tavaszi zápor a tetőn')).toEqual([]);
  });

  it('rejects short, overlong, common and repeated passwords', () => {
    expect(codes('Sh0rt!pass')).toEqual(['passwordTooShort']);
    expect(codes('x'.repeat(129))).toContain('passwordTooLong');
    expect(codes('Password1234')).toEqual(['passwordTooCommon']);
    expect(codes('zzzzzzzzzzzzzz')).toEqual(['passwordTooCommon']);
  });

  it('counts characters, not UTF-16 units', () => {
    expect(codes('őőűűááééííóó')).toEqual([]);
  });

  it('rejects passwords containing the user name or e-mail', () => {
    expect(codes('kovacs.janos-2026!', { email: 'kovacs.janos@pelda.hu' })).toEqual([
      'passwordContainsPersonalInfo',
    ]);
    expect(codes('zöld kert a dombon', { fullName: 'Nagy Erzsébet' })).toEqual([]);
    expect(codes('erzsébet építkezik', { fullName: 'Nagy Erzsébet' })).toEqual([
      'passwordContainsPersonalInfo',
    ]);
  });
});

describe('opaque tokens', () => {
  it('round-trips and verifies against the stored hash only', () => {
    const token = createOpaqueToken();
    const parsed = parseOpaqueToken(token.value);
    expect(parsed).toEqual({ id: token.id, secret: token.secret });
    expect(secretMatches(token.secret, token.hash)).toBe(true);
    expect(secretMatches(createOpaqueToken().secret, token.hash)).toBe(false);
  });

  it('uses a given id', () => {
    const id = randomUUID();
    expect(createOpaqueToken(id).value.startsWith(`${id}.`)).toBe(true);
  });

  it.each([
    undefined,
    42,
    '',
    'no-dot',
    'not-a-uuid.abc',
    `${randomUUID()}.short`,
    `${randomUUID()}.${'a'.repeat(43)}x`,
  ])('rejects malformed token %j', (value) => {
    expect(parseOpaqueToken(value)).toBeNull();
  });
});
