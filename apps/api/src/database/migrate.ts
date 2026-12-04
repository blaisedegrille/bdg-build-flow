/**
 * Applies pending migrations as the schema owner, then exits.
 *
 * Used by the `migrate` container before the API starts (deploy/compose.yaml) and by
 * `pnpm migration:run` locally. Exits non-zero on any failure, so the API never starts
 * against a half-migrated database.
 */
import { DataSource } from 'typeorm';
import { validateDatabaseEnv } from '../config/env.js';
import { loadEnvFile } from '../config/load-env-file.js';
import { buildDataSourceOptions } from './database.options.js';

loadEnvFile();

const log = (message: string): void => {
  process.stdout.write(`[migrate] ${message}\n`);
};

const dataSource = new DataSource(
  buildDataSourceOptions(validateDatabaseEnv(process.env), 'migration'),
);

await dataSource.initialize();
try {
  const applied = await dataSource.runMigrations({ transaction: 'each' });
  if (applied.length === 0) {
    log('Database is up to date.');
  } else {
    for (const migration of applied) log(`Applied ${migration.name}`);
    log(`${applied.length} migration(s) applied.`);
  }
} finally {
  await dataSource.destroy();
}
