/**
 * SQL for "active users who hold `permission` for this project": scope `all`, or an
 * assigned/own scope and a role on the project (manager, member, phase responsible or
 * phase member), the same rule as ProjectAccessPolicy. With no project, scope `all` only.
 *
 * `permission` and `project` are SQL expressions (a bound parameter or a column).
 * Yields one column, `user_id`.
 */
export function permissionHolders(permission: string, project: string | null): string {
  const onProject =
    project === null
      ? 'FALSE'
      : `(u.employee_id IS NOT NULL AND (
          EXISTS (SELECT 1 FROM projects ph_p WHERE ph_p.id = ${project} AND ph_p.manager_employee_id = u.employee_id)
          OR EXISTS (SELECT 1 FROM project_members ph_m WHERE ph_m.project_id = ${project} AND ph_m.employee_id = u.employee_id)
          OR EXISTS (SELECT 1 FROM project_phases ph_ph
                       LEFT JOIN project_phase_members ph_pm ON ph_pm.phase_id = ph_ph.id
                      WHERE ph_ph.project_id = ${project}
                        AND (ph_ph.responsible_employee_id = u.employee_id OR ph_pm.employee_id = u.employee_id))))`;
  return `SELECT DISTINCT u.id AS user_id
            FROM users u
            JOIN user_roles ph_ur ON ph_ur.user_id = u.id
            JOIN role_permissions ph_rp ON ph_rp.role_id = ph_ur.role_id
            JOIN permissions ph_k ON ph_k.id = ph_rp.permission_id
           WHERE u.is_active AND ph_k.key = ${permission}
             AND (ph_rp.scope = 'all' OR ${onProject})`;
}

/** Insert target shared by the event and scheduled notifications. */
export const INSERT_NOTIFICATION = `INSERT INTO notifications
  (recipient_user_id, type, title, body, entity_type, entity_id, project_id, actor_user_id, dedupe_key)`;

/** Repeated checks write nothing twice. */
export const ON_DUPLICATE = `ON CONFLICT (recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`;
