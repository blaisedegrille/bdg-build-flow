import type { FieldError } from '@buildflow/contracts';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/** A few passwords too common to allow even when long enough. Lower-case, compared case-insensitively. */
const BLOCKED = new Set([
  'password1234',
  'passwordpassword',
  'qwertyuiopasdf',
  '123456789012',
  '1234567890123',
  'aaaaaaaaaaaa',
  'jelszojelszo',
  'jelszo123456',
  'buildflow123',
  'buildflow1234',
  'iloveyou1234',
  'welcome12345',
]);

export interface PasswordContext {
  email?: string;
  fullName?: string;
}

/**
 * Password rules (spec section 5.1): length over composition, as NIST SP 800-63B
 * recommends. Returns field errors for the `field` name given (empty when valid).
 */
export function checkPasswordPolicy(
  password: string,
  context: PasswordContext = {},
  field = 'newPassword',
): FieldError[] {
  const errors: FieldError[] = [];
  // Code points, not UTF-16 units: 'ő' counts once.
  let length = 0;
  for (const _char of password) length++;
  if (length < PASSWORD_MIN_LENGTH) {
    errors.push({
      field,
      code: 'passwordTooShort',
      message: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
    });
  }
  if (length > PASSWORD_MAX_LENGTH) {
    errors.push({
      field,
      code: 'passwordTooLong',
      message: `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`,
    });
  }
  const lower = password.toLowerCase();
  if (BLOCKED.has(lower) || /^(.)\1+$/u.test(password)) {
    errors.push({
      field,
      code: 'passwordTooCommon',
      message: 'This password is too easy to guess.',
    });
  }
  const personal = [context.email?.split('@')[0], ...(context.fullName?.split(/\s+/) ?? [])].filter(
    (part): part is string => part !== undefined && part.length >= 4,
  );
  if (personal.some((part) => lower.includes(part.toLowerCase()))) {
    errors.push({
      field,
      code: 'passwordContainsPersonalInfo',
      message: 'Password must not contain your name or e-mail address.',
    });
  }
  return errors;
}
