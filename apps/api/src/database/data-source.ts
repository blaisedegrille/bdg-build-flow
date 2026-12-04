/**
 * DataSource used only by the TypeORM CLI (`pnpm migration:run`, `migration:revert`,
 * `migration:show`). It runs from compiled output and connects as the schema owner.
 */
import { existsSync } from 'node:fs';
import { DataSource } from 'typeorm';
import { validateEnv } from '../config/env.js';
import { buildDataSourceOptions } from './database.options.js';

if (existsSync('.env')) process.loadEnvFile('.env');

export default new DataSource(buildDataSourceOptions(validateEnv(process.env), 'migration'));
