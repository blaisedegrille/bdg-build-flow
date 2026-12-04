import { BusinessRuleProblem } from '../../common/errors/problem.exception.js';

export const OWNER_ROLE = 'owner';

export interface OwnershipChange {
  actorRoles: readonly string[];
  actorId: string;
  /** Null when creating a user. */
  target: { id: string; roles: readonly string[]; isActive: boolean } | null;
  nextRoles: readonly string[];
  nextIsActive: boolean;
  /** Active owners other than the target. */
  otherActiveOwners: number;
}

/**
 * Rules protecting the owner role (spec 5.2: the owner has full access):
 * - only an owner may grant or remove the owner role, or change an owner's account;
 * - nobody may deactivate themselves;
 * - the last active owner cannot lose the role or be deactivated.
 */
export function checkOwnershipRules(change: OwnershipChange): void {
  const actorIsOwner = change.actorRoles.includes(OWNER_ROLE);
  const wasOwner = change.target?.roles.includes(OWNER_ROLE) ?? false;
  const willBeOwner = change.nextRoles.includes(OWNER_ROLE);

  if (!actorIsOwner && (wasOwner || willBeOwner)) {
    throw new BusinessRuleProblem(
      'Only an owner can grant the owner role or change an owner account.',
    );
  }
  if (change.target?.id === change.actorId && change.target.isActive && !change.nextIsActive) {
    throw new BusinessRuleProblem('You cannot deactivate your own account.');
  }
  const ownerLost = wasOwner && change.target!.isActive && (!willBeOwner || !change.nextIsActive);
  if (ownerLost && change.otherActiveOwners === 0) {
    throw new BusinessRuleProblem('The company must keep at least one active owner.');
  }
}
