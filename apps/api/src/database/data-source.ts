/**
 * DataSource used only by the TypeORM CLI (`pnpm migration:run`, `migration:revert`,
 * `migration:show`). It runs from compiled output and connects as the schema owner.
 */
import { DataSource } from 'typeorm';
import { validateEnv } from '../config/env.js';
import { loadEnvFile } from '../config/load-env-file.js';
import { buildDataSourceOptions } from './database.options.js';

loadEnvFile();

export default new DataSource(buildDataSourceOptions(validateEnv(process.env), 'migration'));
