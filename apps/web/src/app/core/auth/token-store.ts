import { Injectable, type OnDestroy, inject } from '@angular/core';
import type { AuthSession, CurrentUser } from '@buildflow/contracts';
import { type Observable, finalize, map, shareReplay, tap } from 'rxjs';
import { AuthApi } from './auth-api';

/** Refresh this long before the access token expires. */
const REFRESH_MARGIN_MS = 60_000;

/**
 * Holds the access token in memory only (never localStorage, so XSS cannot lift a
 * long-lived credential) and renews it with the HttpOnly refresh cookie.
 *
 * Refreshing is single-flight: concurrent 401s, the renewal timer and app start all
 * share one request, because the server rotates the refresh token on every use.
 */
@Injectable({ providedIn: 'root' })
export class TokenStore implements OnDestroy {
  private readonly api = inject(AuthApi);
  private token: string | null = null;
  private inFlight: Observable<CurrentUser> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Called after a background renewal fails (the session has ended elsewhere). */
  onExpired: (() => void) | null = null;
  /** Called after every successful renewal with the fresh user (roles may have changed). */
  onRenewed: ((user: CurrentUser) => void) | null = null;

  get accessToken(): string | null {
    return this.token;
  }

  /** Stores a session from login or refresh and schedules its renewal. */
  accept(session: AuthSession): CurrentUser {
    this.token = session.accessToken;
    clearTimeout(this.timer);
    const delay = Math.max(session.expiresIn * 1000 - REFRESH_MARGIN_MS, 5_000);
    this.timer = setTimeout(() => {
      this.refresh().subscribe({
        next: (user) => this.onRenewed?.(user),
        error: () => this.onExpired?.(),
      });
    }, delay);
    return session.user;
  }

  refresh(): Observable<CurrentUser> {
    this.inFlight ??= this.api.refresh().pipe(
      map((session) => this.accept(session)),
      tap({ error: () => this.clear() }),
      finalize(() => (this.inFlight = null)),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.inFlight;
  }

  clear(): void {
    this.token = null;
    clearTimeout(this.timer);
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
  }
}
