import {
  type CurrentUser,
  type PermissionKey,
  type PermissionScope,
  hasPermission,
} from '@buildflow/contracts';
import { createFeature, createReducer, createSelector, on } from '@ngrx/store';
import { AuthActions } from './auth.actions';

export interface AuthState {
  /** `unknown` until the app has tried to restore a session from the refresh cookie. */
  status: 'unknown' | 'authenticated' | 'anonymous';
  user: CurrentUser | null;
  loginPending: boolean;
  loginError: string | null;
}

export const initialAuthState: AuthState = {
  status: 'unknown',
  user: null,
  loginPending: false,
  loginError: null,
};

const signedOut = (): AuthState => ({ ...initialAuthState, status: 'anonymous' });

export const authFeature = createFeature({
  name: 'auth',
  reducer: createReducer(
    initialAuthState,
    on(AuthActions.sessionRestored, AuthActions.userUpdated, (state, { user }) => ({
      ...state,
      status: 'authenticated' as const,
      user,
    })),
    on(AuthActions.noSession, AuthActions.loggedOut, AuthActions.sessionExpired, signedOut),
    on(AuthActions.login, (state) => ({ ...state, loginPending: true, loginError: null })),
    on(AuthActions.loginSucceeded, (_, { user }) => ({
      status: 'authenticated' as const,
      user,
      loginPending: false,
      loginError: null,
    })),
    on(AuthActions.loginFailed, (state, { message }) => ({
      ...state,
      loginPending: false,
      loginError: message,
    })),
  ),
  extraSelectors: ({ selectUser }) => ({
    selectPermissions: createSelector(selectUser, (user) => user?.permissions ?? {}),
  }),
});

export const { selectStatus, selectUser, selectPermissions, selectLoginPending, selectLoginError } =
  authFeature;

export const selectHasPermission = (key: PermissionKey, minScope: PermissionScope = 'own') =>
  createSelector(selectPermissions, (grants) => hasPermission(grants, key, minScope));
