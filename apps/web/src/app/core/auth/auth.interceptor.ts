import { HttpErrorResponse, type HttpInterceptorFn, type HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { Store } from '@ngrx/store';
import { catchError, switchMap, throwError } from 'rxjs';
import { API_BASE_URL } from '../api/api-url';
import { AuthActions } from '../../store/auth/auth.actions';
import { UNAUTHENTICATED_AUTH_PATHS } from './auth-api';
import { TokenStore } from './token-store';

const withToken = (req: HttpRequest<unknown>, token: string | null): HttpRequest<unknown> =>
  token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

/**
 * Adds the access token to API calls. On 401 it renews the token once (shared with any
 * other request doing the same) and retries; if renewal fails the session has ended.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const path = req.url.split('?')[0] ?? req.url;
  if (!path.startsWith(API_BASE_URL) || UNAUTHENTICATED_AUTH_PATHS.includes(path)) return next(req);

  const tokens = inject(TokenStore);
  const store = inject(Store);
  return next(withToken(req, tokens.accessToken)).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse) || error.status !== 401)
        return throwError(() => error);
      return tokens.refresh().pipe(
        catchError(() => {
          store.dispatch(AuthActions.sessionExpired());
          return throwError(() => error);
        }),
        switchMap(() => next(withToken(req, tokens.accessToken))),
      );
    }),
  );
};
