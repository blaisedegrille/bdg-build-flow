/**
 * Environment configuration: infrastructure settings only (ports, connection
 * strings, secrets). Business settings (company profile, VAT defaults, branding)
 * live in the database, so one build serves every installation.
 *
 * Validation runs once at startup; the app refuses to boot on invalid config.
 */

export const NODE_ENVS = ['development', 'test', 'production'] as const;
export type NodeEnv = (typeof NODE_ENVS)[number];

export interface AppEnv {
  NODE_ENV: NodeEnv;
  PORT: number;
  /** Connection string for the application role (DML only). */
  DATABASE_URL: string;
  /** Connection string for the schema owner role, used to run migrations. */
  MIGRATION_DATABASE_URL: string;
  DATABASE_SSL: boolean;
  DATABASE_POOL_MAX: number;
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
export function validateEnv(raw: Record<string, string | undefined>): AppEnv {
  const errors: string[] = [];
  const attempt = <T>(fn: () => T): T | undefined => {
    try {
      return fn();
    } catch (e) {
      errors.push((e as Error).message);
      return undefined;
    }
  };

  const nodeEnvRaw = raw['NODE_ENV'] ?? 'development';
  const nodeEnv = attempt(() => {
    if (!NODE_ENVS.includes(nodeEnvRaw as NodeEnv)) {
      throw new Error(`NODE_ENV must be one of ${NODE_ENVS.join(', ')}, got "${nodeEnvRaw}"`);
    }
    return nodeEnvRaw as NodeEnv;
  });
  const port = attempt(() => readInt('PORT', raw['PORT'], DEFAULT_PORT, 1, 65535));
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
  };
}
