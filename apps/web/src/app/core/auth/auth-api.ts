import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
  type AuthSession,
  type ChangePasswordRequest,
  type CurrentUser,
  type ItemResponse,
  type LoginRequest,
  type ResetPasswordRequest,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../api/api-url';

/** Endpoints that authenticate with the refresh cookie (not a token) need the CSRF header. */
const cookieAuth = { headers: new HttpHeaders({ [CSRF_HEADER]: CSRF_HEADER_VALUE }) };

/** Paths the auth interceptor must leave alone (no Bearer token, no refresh-and-retry). */
export const UNAUTHENTICATED_AUTH_PATHS = [
  'auth/login',
  'auth/refresh',
  'auth/logout',
  'auth/password/reset',
].map(apiUrl);

@Injectable({ providedIn: 'root' })
export class AuthApi {
  private readonly http = inject(HttpClient);

  login(body: LoginRequest): Observable<AuthSession> {
    return this.http
      .post<ItemResponse<AuthSession>>(apiUrl('auth/login'), body)
      .pipe(map((r) => r.data));
  }

  refresh(): Observable<AuthSession> {
    return this.http
      .post<ItemResponse<AuthSession>>(apiUrl('auth/refresh'), null, cookieAuth)
      .pipe(map((r) => r.data));
  }

  logout(): Observable<void> {
    return this.http.post<void>(apiUrl('auth/logout'), null, cookieAuth);
  }

  logoutEverywhere(): Observable<void> {
    return this.http.post<void>(apiUrl('auth/logout-all'), null);
  }

  me(): Observable<CurrentUser> {
    return this.http.get<ItemResponse<CurrentUser>>(apiUrl('auth/me')).pipe(map((r) => r.data));
  }

  changePassword(body: ChangePasswordRequest): Observable<void> {
    return this.http.post<void>(apiUrl('auth/password/change'), body);
  }

  resetPassword(body: ResetPasswordRequest): Observable<void> {
    return this.http.post<void>(apiUrl('auth/password/reset'), body);
  }
}
