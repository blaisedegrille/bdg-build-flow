import { validateEnv } from './env.js';

const base = { DATABASE_URL: 'postgres://app:secret@localhost:5433/buildflow' };

describe('validateEnv', () => {
  it('applies defaults when optional values are missing', () => {
    expect(validateEnv(base)).toEqual({
      NODE_ENV: 'development',
      PORT: 3001,
      DATABASE_URL: base.DATABASE_URL,
      MIGRATION_DATABASE_URL: base.DATABASE_URL,
      DATABASE_SSL: false,
      DATABASE_POOL_MAX: 10,
    });
  });

  it('reads explicit values', () => {
    const env = validateEnv({
      ...base,
      NODE_ENV: 'production',
      PORT: '8080',
      MIGRATION_DATABASE_URL: 'postgresql://owner:x@db/buildflow',
      DATABASE_SSL: 'true',
      DATABASE_POOL_MAX: '25',
    });
    expect(env.NODE_ENV).toBe('production');
    expect(env.PORT).toBe(8080);
    expect(env.MIGRATION_DATABASE_URL).toBe('postgresql://owner:x@db/buildflow');
    expect(env.DATABASE_SSL).toBe(true);
    expect(env.DATABASE_POOL_MAX).toBe(25);
  });

  it('reports every problem at once', () => {
    expect(() =>
      validateEnv({ NODE_ENV: 'staging', PORT: '70000', DATABASE_SSL: 'yes' }),
    ).toThrowError(/NODE_ENV[\s\S]*PORT[\s\S]*DATABASE_URL is required[\s\S]*DATABASE_SSL/);
  });

  it('rejects non-postgres connection strings', () => {
    expect(() => validateEnv({ DATABASE_URL: 'mysql://localhost/db' })).toThrowError(
      /postgres:\/\/ scheme/,
    );
  });

  it('rejects non-integer ports', () => {
    expect(() => validateEnv({ ...base, PORT: '30.5' })).toThrowError(/PORT must be an integer/);
  });
});
