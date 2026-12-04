import { inject } from '@angular/core';
import { type CanMatchFn, Router, type UrlSegment } from '@angular/router';
import type { PermissionKey } from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { filter, map, take } from 'rxjs';
import { selectPermissions, selectStatus } from '../../store/auth/auth.feature';

const knownStatus = () =>
  inject(Store)
    .select(selectStatus)
    .pipe(
      filter((status) => status !== 'unknown'),
      take(1),
    );

const pathOf = (segments: UrlSegment[]): string => '/' + segments.map((s) => s.path).join('/');

/** Signed-in users only; others go to the login page and come back afterwards. */
export const authGuard: CanMatchFn = (_route, segments) => {
  const router = inject(Router);
  return knownStatus().pipe(
    map((status) => {
      if (status === 'authenticated') return true;
      const target = router.currentNavigation()?.extractedUrl.toString() ?? pathOf(segments);
      return router.createUrlTree(['/login'], {
        queryParams: target && target !== '/' ? { returnUrl: target } : {},
      });
    }),
  );
};

/** The login and set-password pages are for signed-out users. */
export const guestGuard: CanMatchFn = () => {
  const router = inject(Router);
  return knownStatus().pipe(
    map((status) => (status === 'authenticated' ? router.createUrlTree(['/']) : true)),
  );
};

/** Requires every listed permission (any scope). Use after authGuard. */
export function permissionGuard(...keys: PermissionKey[]): CanMatchFn {
  return () => {
    const router = inject(Router);
    return inject(Store)
      .select(selectPermissions)
      .pipe(
        take(1),
        map((grants) =>
          keys.every((key) => grants[key]) ? true : router.createUrlTree(['/forbidden']),
        ),
      );
  };
}
