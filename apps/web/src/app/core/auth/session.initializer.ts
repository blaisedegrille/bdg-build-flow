import { type EnvironmentProviders, inject, provideAppInitializer } from '@angular/core';
import { Store } from '@ngrx/store';
import { catchError, firstValueFrom, map, of } from 'rxjs';
import { AuthActions } from '../../store/auth/auth.actions';
import { TokenStore } from './token-store';

/**
 * Before the first navigation, tries to resume the session from the refresh cookie, so a
 * reload keeps the user signed in without storing a token in the browser.
 */
export function provideSessionRestore(): EnvironmentProviders {
  return provideAppInitializer(() => {
    const tokens = inject(TokenStore);
    const store = inject(Store);
    tokens.onRenewed = (user) => store.dispatch(AuthActions.userUpdated({ user }));
    tokens.onExpired = () => store.dispatch(AuthActions.sessionExpired());
    return firstValueFrom(
      tokens.refresh().pipe(
        map((user) => AuthActions.sessionRestored({ user })),
        catchError(() => of(AuthActions.noSession())),
      ),
    ).then((action) => store.dispatch(action));
  });
}
