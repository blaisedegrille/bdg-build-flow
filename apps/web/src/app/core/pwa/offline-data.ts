import { inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { tap } from 'rxjs';
import { AuthActions } from '../../store/auth/auth.actions';

/**
 * The service worker keeps recent API reads for offline use (ngsw-config.json dataGroups).
 * They belong to the signed-in user, so they go when the session ends. Offline drafts stay:
 * they are tied to their author and sent after the next sign-in.
 */
export async function clearApiCache(): Promise<void> {
  if (typeof caches === 'undefined') return;
  const names = await caches.keys();
  await Promise.all(names.filter((n) => n.includes(':data:')).map((n) => caches.delete(n)));
}

export const clearApiCacheOnLogout$ = createEffect(
  (actions$ = inject(Actions)) =>
    actions$.pipe(
      ofType(AuthActions.loggedOut, AuthActions.sessionExpired),
      tap(() => void clearApiCache()),
    ),
  { functional: true, dispatch: false },
);
