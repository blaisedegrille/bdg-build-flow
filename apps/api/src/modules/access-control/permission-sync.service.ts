import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  PERMISSIONS,
  PERMISSION_KEYS,
  SYSTEM_ROLE_GRANTS,
  SYSTEM_ROLE_KEYS,
  SYSTEM_ROLE_NAMES,
  permissionModule,
} from '@buildflow/contracts';
import { DataSource } from 'typeorm';

/**
 * Makes the database match the code on every start:
 * - the `permissions` table equals the registry in @buildflow/contracts;
 * - each system role holds exactly its default grants (system roles are not editable).
 * Custom roles keep their grants, minus permissions that no longer exist.
 */
@Injectable()
export class PermissionSyncService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PermissionSyncService.name);

  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.sync();
  }

  async sync(): Promise<void> {
    await this.db.transaction(async (tx) => {
      // Several API instances may start at once; let one sync at a time.
      await tx.query("SELECT pg_advisory_xact_lock(hashtext('buildflow.permission-sync'))");

      await tx.query(
        `INSERT INTO permissions (key, module, description)
         SELECT * FROM unnest($1::text[], $2::text[], $3::text[])
         ON CONFLICT (key) DO UPDATE SET module = EXCLUDED.module, description = EXCLUDED.description`,
        [
          PERMISSION_KEYS,
          PERMISSION_KEYS.map(permissionModule),
          PERMISSION_KEYS.map((k) => PERMISSIONS[k]),
        ],
      );
      await tx.query('DELETE FROM permissions WHERE NOT (key = ANY($1::text[]))', [
        PERMISSION_KEYS,
      ]);

      for (const role of SYSTEM_ROLE_KEYS) {
        const [row] = await tx.query<{ id: string }[]>(
          `INSERT INTO roles (key, name, is_system) VALUES ($1, $2, true)
           ON CONFLICT (key) DO UPDATE SET is_system = true
           RETURNING id`,
          [role, SYSTEM_ROLE_NAMES[role]],
        );
        const grants = Object.entries(SYSTEM_ROLE_GRANTS[role]);
        await tx.query('DELETE FROM role_permissions WHERE role_id = $1', [row!.id]);
        await tx.query(
          `INSERT INTO role_permissions (role_id, permission_id, scope)
           SELECT $1, p.id, g.scope
             FROM unnest($2::text[], $3::text[]) AS g(key, scope)
             JOIN permissions p ON p.key = g.key`,
          [row!.id, grants.map(([key]) => key), grants.map(([, scope]) => scope)],
        );
      }
    });
    this.logger.log(
      `Permissions synced: ${PERMISSION_KEYS.length} permissions, ${SYSTEM_ROLE_KEYS.length} system roles`,
    );
  }
}
