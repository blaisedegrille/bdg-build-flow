import { HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { catchError, exhaustMap, map, of, tap } from 'rxjs';
import { generalErrorMessage } from '../../core/api/problem';
import { AuthApi } from '../../core/auth/auth-api';
import { safeReturnUrl } from '../../core/auth/return-url';
import { TokenStore } from '../../core/auth/token-store';
import { AuthActions } from './auth.actions';

function loginErrorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 401) return $localize`Hibás e-mail-cím vagy jelszó.`;
    if (error.status === 429)
      return $localize`Túl sok próbálkozás. Várj egy percet, majd próbáld újra.`;
  }
  return generalErrorMessage(error);
}

export const login$ = createEffect(
  (actions$ = inject(Actions), api = inject(AuthApi), tokens = inject(TokenStore)) =>
    actions$.pipe(
      ofType(AuthActions.login),
      exhaustMap(({ credentials, returnUrl }) =>
        api.login(credentials).pipe(
          map((session) => AuthActions.loginSucceeded({ user: tokens.accept(session), returnUrl })),
          catchError((error: unknown) =>
            of(AuthActions.loginFailed({ message: loginErrorMessage(error) })),
          ),
        ),
      ),
    ),
  { functional: true },
);

export const navigateAfterLogin$ = createEffect(
  (actions$ = inject(Actions), router = inject(Router)) =>
    actions$.pipe(
      ofType(AuthActions.loginSucceeded),
      tap(({ returnUrl }) => void router.navigateByUrl(safeReturnUrl(returnUrl))),
    ),
  { functional: true, dispatch: false },
);

export const logout$ = createEffect(
  (actions$ = inject(Actions), api = inject(AuthApi), tokens = inject(TokenStore)) =>
    actions$.pipe(
      ofType(AuthActions.logout, AuthActions.logoutEverywhere),
      exhaustMap((action) =>
        (action.type === AuthActions.logoutEverywhere.type
          ? api.logoutEverywhere()
          : api.logout()
        ).pipe(
          // Signed out locally even if the server call fails (offline, already expired).
          catchError(() => of(undefined)),
          map(() => {
            tokens.clear();
            return AuthActions.loggedOut();
          }),
        ),
      ),
    ),
  { functional: true },
);

export const navigateToLogin$ = createEffect(
  (actions$ = inject(Actions), router = inject(Router), tokens = inject(TokenStore)) =>
    actions$.pipe(
      ofType(AuthActions.loggedOut, AuthActions.sessionExpired),
      tap((action) => {
        tokens.clear();
        const current = router.url;
        const returnUrl =
          action.type === AuthActions.sessionExpired.type && !current.startsWith('/login')
            ? current
            : null;
        void router.navigate(['/login'], { queryParams: returnUrl ? { returnUrl } : {} });
      }),
    ),
  { functional: true, dispatch: false },
);
