import { validateDatabaseEnv, validateEnv } from './env.js';

const base = {
  DATABASE_URL: 'postgres://app:secret@localhost:5433/buildflow',
  JWT_SECRET: 'x'.repeat(32),
};

describe('validateEnv', () => {
  it('applies defaults when optional values are missing', () => {
    expect(validateEnv(base)).toEqual({
      NODE_ENV: 'development',
      PORT: 3001,
      DATABASE_URL: base.DATABASE_URL,
      MIGRATION_DATABASE_URL: base.DATABASE_URL,
      DATABASE_SSL: false,
      DATABASE_POOL_MAX: 10,
      LOG_LEVEL: 'info',
      LOG_PRETTY: true,
      SWAGGER_ENABLED: true,
      TRUST_PROXY: 'loopback, uniquelocal',
      THROTTLE_LIMIT: 300,
      THROTTLE_TTL_SECONDS: 60,
      JWT_SECRET: base.JWT_SECRET,
      ACCESS_TOKEN_TTL_SECONDS: 900,
      SESSION_IDLE_DAYS: 14,
      SESSION_MAX_DAYS: 90,
      COOKIE_SECURE: true,
      STORAGE_DIR: './storage',
      CHROMIUM_PATH: '/usr/bin/chromium',
      JOBS_ENABLED: true,
    });
  });

  it('requires a long JWT secret', () => {
    expect(() => validateEnv({ ...base, JWT_SECRET: undefined })).toThrowError(
      /JWT_SECRET is required/,
    );
    expect(() => validateEnv({ ...base, JWT_SECRET: 'short' })).toThrowError(/at least 32/);
  });

  it('rejects an idle timeout longer than the maximum session age', () => {
    expect(() =>
      validateEnv({ ...base, SESSION_IDLE_DAYS: '30', SESSION_MAX_DAYS: '7' }),
    ).toThrowError(/SESSION_IDLE_DAYS must not exceed/);
  });

  it('turns off pretty logs and API docs in production by default', () => {
    const env = validateEnv({ ...base, NODE_ENV: 'production' });
    expect(env.LOG_PRETTY).toBe(false);
    expect(env.SWAGGER_ENABLED).toBe(false);
  });

  it('rejects unknown log levels', () => {
    expect(() => validateEnv({ ...base, LOG_LEVEL: 'verbose' })).toThrowError(/LOG_LEVEL/);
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
      validateEnv({
        NODE_ENV: 'staging',
        PORT: '70000',
        DATABASE_SSL: 'yes',
        JWT_SECRET: 'x'.repeat(32),
      }),
    ).toThrowError(/NODE_ENV[\s\S]*PORT[\s\S]*DATABASE_URL is required[\s\S]*DATABASE_SSL/);
  });

  it('rejects non-postgres connection strings', () => {
    expect(() => validateEnv({ ...base, DATABASE_URL: 'mysql://localhost/db' })).toThrowError(
      /postgres:\/\/ scheme/,
    );
  });

  it('rejects non-integer ports', () => {
    expect(() => validateEnv({ ...base, PORT: '30.5' })).toThrowError(/PORT must be an integer/);
  });

  it('validates only database settings for migrations and CLI tools', () => {
    const env = validateDatabaseEnv({ DATABASE_URL: base.DATABASE_URL, JWT_SECRET: undefined });
    expect(env).toEqual({
      NODE_ENV: 'development',
      DATABASE_URL: base.DATABASE_URL,
      MIGRATION_DATABASE_URL: base.DATABASE_URL,
      DATABASE_SSL: false,
      DATABASE_POOL_MAX: 10,
    });
    expect(() => validateDatabaseEnv({ DATABASE_URL: 'mysql://x/y' })).toThrowError(/DATABASE_URL/);
  });
});
