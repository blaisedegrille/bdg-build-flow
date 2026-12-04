import type { DataSourceOptions } from 'typeorm';
import type { DatabaseEnv } from '../config/env.js';
import { MIGRATIONS } from './migrations/index.js';
import { SnakeNamingStrategy } from './snake-naming.strategy.js';

export type ConnectionRole = 'app' | 'migration';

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
