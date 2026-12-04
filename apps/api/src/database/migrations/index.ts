/**
 * Every migration, in order. Add new migrations to the end of this list.
 * Migrations are forward-only once released: fix mistakes with a new migration.
 */
import { Baseline1796411663269 } from './1796411663269-Baseline.js';
import { Identity1796416783030 } from './1796416783030-Identity.js';

export const MIGRATIONS = [Baseline1796411663269, Identity1796416783030];
