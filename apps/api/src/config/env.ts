/**
 * Environment configuration: infrastructure settings only (ports, connection
 * strings, secrets). Business settings (company profile, VAT defaults, branding)
 * live in the database, so one build serves every installation.
 *
 * Validation runs once at startup; the app refuses to boot on invalid config.
 */

export const NODE_ENVS = ['development', 'test', 'production'] as const;
export type NodeEnv = (typeof NODE_ENVS)[number];

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** What database tools need (migrations, CLI scripts): no app secrets. */
export interface DatabaseEnv {
  NODE_ENV: NodeEnv;
  /** Connection string for the application role (DML only). */
  DATABASE_URL: string;
  /** Connection string for the schema owner role, used to run migrations. */
  MIGRATION_DATABASE_URL: string;
  DATABASE_SSL: boolean;
  DATABASE_POOL_MAX: number;
}

export interface AppEnv extends DatabaseEnv {
  PORT: number;
  LOG_LEVEL: LogLevel;
  /** Human-readable logs (development); JSON lines otherwise. Needs pino-pretty. */
  LOG_PRETTY: boolean;
  /** Serve OpenAPI docs at /api/docs. Off by default in production. */
  SWAGGER_ENABLED: boolean;
  /**
   * Express "trust proxy" setting: which proxies may set X-Forwarded-For. The default
   * trusts loopback and private networks (nginx in the same Docker network), so rate
   * limiting and audit logs see the real client IP.
   */
  TRUST_PROXY: string;
  /** Default rate limit: requests per window per client IP. */
  THROTTLE_LIMIT: number;
  THROTTLE_TTL_SECONDS: number;
  /** Secret for signing access tokens (HS256). At least 32 characters; keep it private. */
  JWT_SECRET: string;
  /** Access token lifetime. Short: the refresh cookie renews it. */
  ACCESS_TOKEN_TTL_SECONDS: number;
  /** A session ends after this many days without use. */
  SESSION_IDLE_DAYS: number;
  /** A session ends this many days after login, however active. */
  SESSION_MAX_DAYS: number;
  /** Mark the refresh cookie Secure (HTTPS only). Browsers also accept it on http://localhost. */
  COOKIE_SECURE: boolean;
  /** Directory for uploaded files (logo, documents). A Docker volume in production. */
  STORAGE_DIR: string;
  /** Chromium executable for PDF rendering (the Docker image installs /usr/bin/chromium). */
  CHROMIUM_PATH: string;
  /** Run the scheduled checks (due dates, maintenance, overdue invoices, low stock) hourly. */
  JOBS_ENABLED: boolean;
}

const DEFAULT_PORT = 3001;
const DEFAULT_POOL_MAX = 10;

function readInt(
  name: string,
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}, got "${raw}"`);
  }
  return value;
}

function readBool(name: string, raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw === '') return fallback;
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  throw new Error(`${name} must be "true" or "false", got "${raw}"`);
}

function readPostgresUrl(name: string, raw: string | undefined): string {
  if (raw === undefined || raw === '') {
    throw new Error(`${name} is required`);
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${name} is not a valid URL`);
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error(`${name} must use the postgres:// scheme`);
  }
  return raw;
}

/** Validates raw environment variables. Used by ConfigModule and the migration CLI. */
/** Full validation for the API server. */
export function validateEnv(raw: Record<string, string | undefined>): AppEnv {
  return validate(raw, 'app') as AppEnv;
}

/**
 * Validates only the database settings, so migrations and CLI scripts run without the
 * API's secrets (the migrate container never receives JWT_SECRET).
 */
export function validateDatabaseEnv(raw: Record<string, string | undefined>): DatabaseEnv {
  const env = validate(raw, 'database');
  return {
    NODE_ENV: env.NODE_ENV,
    DATABASE_URL: env.DATABASE_URL,
    MIGRATION_DATABASE_URL: env.MIGRATION_DATABASE_URL,
    DATABASE_SSL: env.DATABASE_SSL,
    DATABASE_POOL_MAX: env.DATABASE_POOL_MAX,
  };
}

function validate(
  raw: Record<string, string | undefined>,
  scope: 'database' | 'app',
): DatabaseEnv & Partial<AppEnv> {
  const errors: string[] = [];
  const attempt = <T>(fn: () => T): T | undefined => {
    try {
      return fn();
    } catch (e) {
      errors.push((e as Error).message);
      return undefined;
    }
  };
  /** Settings only the API server needs: skipped for database tools. */
  const appAttempt = <T>(fn: () => T): T | undefined => (scope === 'app' ? attempt(fn) : undefined);

  const nodeEnvRaw = raw['NODE_ENV'] ?? 'development';
  const nodeEnv = attempt(() => {
    if (!NODE_ENVS.includes(nodeEnvRaw as NodeEnv)) {
      throw new Error(`NODE_ENV must be one of ${NODE_ENVS.join(', ')}, got "${nodeEnvRaw}"`);
    }
    return nodeEnvRaw as NodeEnv;
  });
  const port = appAttempt(() => readInt('PORT', raw['PORT'], DEFAULT_PORT, 1, 65535));
  const databaseUrl = attempt(() => readPostgresUrl('DATABASE_URL', raw['DATABASE_URL']));
  const migrationUrl = attempt(() =>
    raw['MIGRATION_DATABASE_URL'] === undefined || raw['MIGRATION_DATABASE_URL'] === ''
      ? databaseUrl
      : readPostgresUrl('MIGRATION_DATABASE_URL', raw['MIGRATION_DATABASE_URL']),
  );
  const ssl = attempt(() => readBool('DATABASE_SSL', raw['DATABASE_SSL'], false));
  const poolMax = attempt(() =>
    readInt('DATABASE_POOL_MAX', raw['DATABASE_POOL_MAX'], DEFAULT_POOL_MAX, 1, 200),
  );

  const logLevel = appAttempt(() => {
    const raw_ = raw['LOG_LEVEL'] ?? 'info';
    if (!LOG_LEVELS.includes(raw_ as LogLevel)) {
      throw new Error(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}, got "${raw_}"`);
    }
    return raw_ as LogLevel;
  });
  const logPretty = appAttempt(() =>
    readBool('LOG_PRETTY', raw['LOG_PRETTY'], nodeEnv === 'development'),
  );
  const swagger = appAttempt(() =>
    readBool('SWAGGER_ENABLED', raw['SWAGGER_ENABLED'], nodeEnv !== 'production'),
  );
  const trustProxy = raw['TRUST_PROXY'] || 'loopback, uniquelocal';
  const throttleLimit = appAttempt(() =>
    readInt('THROTTLE_LIMIT', raw['THROTTLE_LIMIT'], 300, 1, 100_000),
  );
  const throttleTtl = appAttempt(() =>
    readInt('THROTTLE_TTL_SECONDS', raw['THROTTLE_TTL_SECONDS'], 60, 1, 86_400),
  );

  const jwtSecret = appAttempt(() => {
    const value = raw['JWT_SECRET'];
    if (value === undefined || value === '') throw new Error('JWT_SECRET is required');
    if (value.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
    return value;
  });
  const accessTtl = appAttempt(() =>
    readInt('ACCESS_TOKEN_TTL_SECONDS', raw['ACCESS_TOKEN_TTL_SECONDS'], 900, 60, 3600),
  );
  const idleDays = appAttempt(() =>
    readInt('SESSION_IDLE_DAYS', raw['SESSION_IDLE_DAYS'], 14, 1, 365),
  );
  const maxDays = appAttempt(() =>
    readInt('SESSION_MAX_DAYS', raw['SESSION_MAX_DAYS'], 90, 1, 365),
  );
  if (idleDays !== undefined && maxDays !== undefined && idleDays > maxDays) {
    errors.push('SESSION_IDLE_DAYS must not exceed SESSION_MAX_DAYS');
  }
  const cookieSecure = appAttempt(() => readBool('COOKIE_SECURE', raw['COOKIE_SECURE'], true));
  const storageDir = scope === 'app' ? raw['STORAGE_DIR'] || './storage' : undefined;
  const chromiumPath = scope === 'app' ? raw['CHROMIUM_PATH'] || '/usr/bin/chromium' : undefined;
  const jobsEnabled = appAttempt(() =>
    readBool('JOBS_ENABLED', raw['JOBS_ENABLED'], nodeEnv !== 'test'),
  );

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration:\n  - ${errors.join('\n  - ')}`);
  }

  return {
    NODE_ENV: nodeEnv!,
    PORT: port!,
    DATABASE_URL: databaseUrl!,
    MIGRATION_DATABASE_URL: migrationUrl!,
    DATABASE_SSL: ssl!,
    DATABASE_POOL_MAX: poolMax!,
    LOG_LEVEL: logLevel!,
    LOG_PRETTY: logPretty!,
    SWAGGER_ENABLED: swagger!,
    TRUST_PROXY: trustProxy,
    THROTTLE_LIMIT: throttleLimit!,
    THROTTLE_TTL_SECONDS: throttleTtl!,
    JWT_SECRET: jwtSecret!,
    ACCESS_TOKEN_TTL_SECONDS: accessTtl!,
    SESSION_IDLE_DAYS: idleDays!,
    SESSION_MAX_DAYS: maxDays!,
    COOKIE_SECURE: cookieSecure!,
    STORAGE_DIR: storageDir!,
    CHROMIUM_PATH: chromiumPath!,
    JOBS_ENABLED: jobsEnabled!,
  };
}
