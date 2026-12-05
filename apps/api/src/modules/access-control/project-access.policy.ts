import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PermissionKey, PermissionScope } from '@buildflow/contracts';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams } from '../../common/database/sql.js';
import type { AuthUser } from './auth-user.js';

/**
 * The one place that decides which projects a user may see or change
 * (docs/architecture.md 7.2). Every project-related query goes through it.
 *
 * - scope `all`: every project;
 * - scope `assigned` (or `own`): projects where the user's employee record is the manager,
 *   a project member, or responsible for or assigned to a phase. Users without an employee
 *   record then see none.
 */
@Injectable()
export class ProjectAccessPolicy {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  scope(user: AuthUser, permission: PermissionKey): PermissionScope | undefined {
    return user.permissions[permission];
  }

  /** SQL condition on the projects table alias `alias`; parameters are added to `params`. */
  condition(user: AuthUser, permission: PermissionKey, alias: string, params: SqlParams): string {
    const scope = this.scope(user, permission);
    if (!scope) return 'FALSE';
    if (scope === 'all') return 'TRUE';
    if (!user.employeeId) return 'FALSE';
    const employee = params.add(user.employeeId);
    return `(${alias}.manager_employee_id = ${employee}
      OR EXISTS (SELECT 1 FROM project_members pa_m WHERE pa_m.project_id = ${alias}.id AND pa_m.employee_id = ${employee})
      OR EXISTS (SELECT 1 FROM project_phases pa_ph
                   LEFT JOIN project_phase_members pa_pm ON pa_pm.phase_id = pa_ph.id
                  WHERE pa_ph.project_id = ${alias}.id
                    AND (pa_ph.responsible_employee_id = ${employee} OR pa_pm.employee_id = ${employee})))`;
  }

  /**
   * Throws unless the user may use `permission` on the (not deleted) project. A project the
   * user cannot see answers 404, so its existence is not revealed; one they can see but
   * not change answers 403.
   */
  async assertCanAccess(
    user: AuthUser,
    projectId: string,
    permission: PermissionKey,
  ): Promise<void> {
    if (await this.can(user, projectId, permission)) return;
    if (permission !== 'projects.read' && (await this.can(user, projectId, 'projects.read'))) {
      throw new ForbiddenException('You may not change this project.');
    }
    throw new NotFoundException('Project not found.');
  }

  async can(user: AuthUser, projectId: string, permission: PermissionKey): Promise<boolean> {
    const params = new SqlParams();
    const id = params.add(projectId);
    const condition = this.condition(user, permission, 'p', params);
    if (condition === 'FALSE') return false;
    const rows = await this.txHost.tx.query<unknown[]>(
      `SELECT 1 FROM projects p WHERE p.id = ${id} AND p.deleted_at IS NULL AND ${condition}`,
      params.values,
    );
    return rows.length > 0;
  }
}
