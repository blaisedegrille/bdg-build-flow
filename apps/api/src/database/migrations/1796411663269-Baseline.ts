import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Baseline: database prerequisites every later migration relies on.
 *
 * - Requires PostgreSQL 18+ (built-in uuidv7() for time-ordered primary keys).
 * - Extensions: citext (case-insensitive e-mail), pg_trgm + unaccent (accent-insensitive
 *   Hungarian search), btree_gist (exclusion constraints on date ranges).
 * - immutable_unaccent(): unaccent() wrapped as IMMUTABLE so it can be used in indexes.
 * - set_updated_at(): trigger function keeping updated_at correct even for raw SQL updates.
 */
export class Baseline1796411663269 implements MigrationInterface {
  name = 'Baseline1796411663269';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF current_setting('server_version_num')::int < 180000 THEN
          RAISE EXCEPTION 'BuildFlow requires PostgreSQL 18 or newer (found %)', current_setting('server_version');
        END IF;
      END
      $$;
    `);

    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS citext');
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS unaccent');
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS btree_gist');

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION immutable_unaccent(input text)
      RETURNS text
      LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
      AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, input) $$
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION set_updated_at()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        NEW.updated_at = now();
        RETURN NEW;
      END
      $$
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP FUNCTION IF EXISTS set_updated_at()');
    await queryRunner.query('DROP FUNCTION IF EXISTS immutable_unaccent(text)');
    await queryRunner.query('DROP EXTENSION IF EXISTS btree_gist');
    await queryRunner.query('DROP EXTENSION IF EXISTS unaccent');
    await queryRunner.query('DROP EXTENSION IF EXISTS pg_trgm');
    await queryRunner.query('DROP EXTENSION IF EXISTS citext');
  }
}
