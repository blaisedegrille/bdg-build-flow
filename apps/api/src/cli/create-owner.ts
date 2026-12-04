/**
 * Creates the first owner account of an installation and prints a one-time link for
 * setting its password. Refuses if an active owner already exists.
 *
 *   pnpm --filter @buildflow/api cli:create-owner -- --email owner@example.com --name "Kovács Anna"
 *   docker compose run --rm api node dist/cli/create-owner.js --email … --name …
 */
import 'reflect-metadata';
import { parseArgs } from 'node:util';
import { DataSource } from 'typeorm';
import { loadEnvFile } from '../config/load-env-file.js';
import { validateDatabaseEnv } from '../config/env.js';
import { buildDataSourceOptions } from '../database/database.options.js';
import { createOpaqueToken } from '../common/security/opaque-token.js';
import {
  PASSWORD_LINK_TTL_HOURS,
  SET_PASSWORD_PATH,
} from '../modules/auth/password-link.service.js';

const { values } = parseArgs({
  options: { email: { type: 'string' }, name: { type: 'string' } },
});
const email = values.email?.trim();
const name = values.name?.trim();
if (!email || !/^[^@\s]+@[^@\s]+$/.test(email) || !name) {
  process.stderr.write('Usage: create-owner --email <address> --name "<full name>"\n');
  process.exit(2);
}

loadEnvFile();
const db = new DataSource(buildDataSourceOptions(validateDatabaseEnv(process.env), 'app'));
await db.initialize();
try {
  const link = await db.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('buildflow.owner-guard'))");
    const [existing] = await tx.query<unknown[]>(
      `SELECT 1 FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
        WHERE r.key = 'owner' AND u.is_active`,
    );
    if (existing)
      throw new Error('An active owner already exists. Ask them to create further users.');
    const [user] = await tx.query<{ id: string }[]>(
      'INSERT INTO users (email, full_name) VALUES ($1, $2) RETURNING id',
      [email, name],
    );
    await tx.query(
      "INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE key = 'owner'",
      [user!.id],
    );
    const token = createOpaqueToken();
    const expiresAt = new Date(Date.now() + PASSWORD_LINK_TTL_HOURS.invite * 3_600_000);
    await tx.query(
      `INSERT INTO password_tokens (id, user_id, token_hash, purpose, expires_at) VALUES ($1, $2, $3, 'invite', $4)`,
      [token.id, user!.id, token.hash, expiresAt],
    );
    return { path: `${SET_PASSWORD_PATH}?token=${encodeURIComponent(token.value)}`, expiresAt };
  });
  process.stdout.write(
    `Owner ${email} created.\nOpen this path on the BuildFlow web address to set the password ` +
      `(valid until ${link.expiresAt.toISOString()}):\n\n  ${link.path}\n`,
  );
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
