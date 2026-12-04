import { existsSync } from 'node:fs';

/**
 * Loads `.env` from the working directory if present (local development).
 * Variables already set in the environment win. Containers set everything
 * through the environment and have no `.env` file.
 */
export function loadEnvFile(path = '.env'): void {
  if (existsSync(path)) process.loadEnvFile(path);
}
