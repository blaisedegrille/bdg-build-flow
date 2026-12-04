import type { CurrentUser, LoginRequest } from '@buildflow/contracts';
import { createActionGroup, emptyProps, props } from '@ngrx/store';

export const AuthActions = createActionGroup({
  source: 'Auth',
  events: {
    'Session Restored': props<{ user: CurrentUser }>(),
    'No Session': emptyProps(),
    Login: props<{ credentials: LoginRequest; returnUrl: string | null }>(),
    'Login Succeeded': props<{ user: CurrentUser; returnUrl: string | null }>(),
    'Login Failed': props<{ message: string }>(),
    /** Fresh user data after a token renewal (roles or name may have changed). */
    'User Updated': props<{ user: CurrentUser }>(),
    Logout: emptyProps(),
    'Logout Everywhere': emptyProps(),
    'Logged Out': emptyProps(),
    /** The server no longer accepts the session (revoked, expired, user deactivated). */
    'Session Expired': emptyProps(),
  },
});
