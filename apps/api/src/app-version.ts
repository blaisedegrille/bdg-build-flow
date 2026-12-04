import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Application version from package.json. Resolves the same way from `src/` (tests,
 * watch mode) and from `dist/` (production), since both sit one level below it.
 */
export const APP_VERSION: string = (
  JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as {
    version: string;
  }
).version;
