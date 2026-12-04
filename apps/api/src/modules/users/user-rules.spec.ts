import { checkOwnershipRules, type OwnershipChange } from './user-rules.js';

const owner = { actorRoles: ['owner'], actorId: 'a' };
const admin = { actorRoles: ['admin'], actorId: 'a' };
const target = (roles: string[], isActive = true) => ({ id: 't', roles, isActive });

function check(change: Partial<OwnershipChange> & Pick<OwnershipChange, 'actorRoles' | 'actorId'>) {
  return () =>
    checkOwnershipRules({
      target: null,
      nextRoles: [],
      nextIsActive: true,
      otherActiveOwners: 1,
      ...change,
    });
}

describe('checkOwnershipRules', () => {
  it('lets admins manage non-owners', () => {
    expect(check({ ...admin, nextRoles: ['worker'] })).not.toThrow();
    expect(
      check({ ...admin, target: target(['worker']), nextRoles: ['viewer'], nextIsActive: false }),
    ).not.toThrow();
  });

  it('keeps the owner role in owners’ hands', () => {
    expect(check({ ...admin, nextRoles: ['owner'] })).toThrow(/Only an owner/);
    expect(check({ ...admin, target: target(['owner']), nextRoles: ['owner'] })).toThrow(
      /Only an owner/,
    );
    expect(check({ ...owner, nextRoles: ['owner'] })).not.toThrow();
  });

  it('forbids self-deactivation', () => {
    expect(
      check({
        ...owner,
        target: { id: 'a', roles: ['owner'], isActive: true },
        nextRoles: ['owner'],
        nextIsActive: false,
      }),
    ).toThrow(/your own account/);
  });

  it('protects the last active owner', () => {
    const last = { ...owner, target: target(['owner']), otherActiveOwners: 0 };
    expect(check({ ...last, nextRoles: ['admin'] })).toThrow(/at least one active owner/);
    expect(check({ ...last, nextRoles: ['owner'], nextIsActive: false })).toThrow(
      /at least one active owner/,
    );
    expect(check({ ...last, nextRoles: ['owner', 'admin'] })).not.toThrow();
    expect(
      check({ ...owner, target: target(['owner']), nextRoles: ['admin'], otherActiveOwners: 1 }),
    ).not.toThrow();
  });
});
