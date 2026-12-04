import type { CurrentUser } from '@buildflow/contracts';
import { AuthActions } from './auth.actions';
import { authFeature, initialAuthState, selectHasPermission } from './auth.feature';

const user: CurrentUser = {
  id: 'u1',
  email: 'a@b.hu',
  fullName: 'A B',
  employeeId: null,
  roles: ['worker'],
  permissions: { 'projects.read': 'assigned' },
};
const reduce = authFeature.reducer;

describe('auth state', () => {
  it('starts unknown and resolves to signed in or out', () => {
    expect(initialAuthState.status).toBe('unknown');
    expect(reduce(initialAuthState, AuthActions.sessionRestored({ user }))).toMatchObject({
      status: 'authenticated',
      user,
    });
    expect(reduce(initialAuthState, AuthActions.noSession()).status).toBe('anonymous');
  });

  it('tracks a login attempt', () => {
    const pending = reduce(
      { ...initialAuthState, status: 'anonymous', loginError: 'old' },
      AuthActions.login({ credentials: { email: 'a@b.hu', password: 'x' }, returnUrl: null }),
    );
    expect(pending).toMatchObject({ loginPending: true, loginError: null });
    expect(reduce(pending, AuthActions.loginFailed({ message: 'Hibás' }))).toMatchObject({
      loginPending: false,
      loginError: 'Hibás',
      status: 'anonymous',
    });
    expect(reduce(pending, AuthActions.loginSucceeded({ user, returnUrl: null })).status).toBe(
      'authenticated',
    );
  });

  it('forgets the user on logout and expiry', () => {
    const signedIn = reduce(initialAuthState, AuthActions.sessionRestored({ user }));
    for (const action of [AuthActions.loggedOut(), AuthActions.sessionExpired()]) {
      expect(reduce(signedIn, action)).toEqual({ ...initialAuthState, status: 'anonymous' });
    }
  });

  it('answers permission questions with scopes', () => {
    const state = { auth: reduce(initialAuthState, AuthActions.sessionRestored({ user })) };
    expect(selectHasPermission('projects.read')(state)).toBe(true);
    expect(selectHasPermission('projects.read', 'all')(state)).toBe(false);
    expect(selectHasPermission('users.read')(state)).toBe(false);
  });
});
