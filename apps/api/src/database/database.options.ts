import pg from 'pg';
import type { DataSourceOptions } from 'typeorm';
import type { DatabaseEnv } from '../config/env.js';
import { MIGRATIONS } from './migrations/index.js';
import { SnakeNamingStrategy } from './snake-naming.strategy.js';

export type ConnectionRole = 'app' | 'migration';

/**
 * PostgreSQL `date` values stay `YYYY-MM-DD` strings. The driver's default turns them into
 * JavaScript Dates at local midnight, which shifts them by a day in some time zones.
 * NUMERIC already arrives as a string (exact decimals, see decimal.js usage).
 */
const PG_DATE_OID = 1082;
pg.types.setTypeParser(PG_DATE_OID, (value: string) => value);

/**
 * Builds TypeORM options. The running app connects with the application role;
 * the migration CLI connects with the schema owner role.
 *
 * - `synchronize` is always off: the schema changes only through reviewed migrations.
 * - Migrations are listed explicitly (not globbed) so they load the same way
 *   from compiled output, from tests and from the CLI.
 */
export function buildDataSourceOptions(env: DatabaseEnv, role: ConnectionRole): DataSourceOptions {
  return {
    type: 'postgres',
    url: role === 'migration' ? env.MIGRATION_DATABASE_URL : env.DATABASE_URL,
    ssl: env.DATABASE_SSL ? { rejectUnauthorized: true } : false,
    namingStrategy: new SnakeNamingStrategy(),
    synchronize: false,
    migrationsRun: false,
    migrations: MIGRATIONS,
    migrationsTableName: 'schema_migrations',
    migrationsTransactionMode: 'each',
    applicationName: role === 'migration' ? 'buildflow-migrations' : 'buildflow-api',
    extra: { max: env.DATABASE_POOL_MAX },
    logging:
      env.NODE_ENV === 'development' ? ['error', 'warn', 'migration'] : ['error', 'migration'],
  };
}
