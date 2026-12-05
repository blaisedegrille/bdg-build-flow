import { DOCUMENT } from '@angular/common';
import { type EnvironmentProviders, Injector, inject, provideAppInitializer } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { filter } from 'rxjs';

/** A new version was downloaded in the background: offer to switch to it. */
export function provideUpdatePrompt(): EnvironmentProviders {
  return provideAppInitializer(() => {
    const updates = inject(SwUpdate);
    const injector = inject(Injector);
    const document = inject(DOCUMENT);
    if (!updates.isEnabled) return;
    updates.versionUpdates.pipe(filter((e) => e.type === 'VERSION_READY')).subscribe(() => {
      // Loaded only when needed, to keep the first download small.
      void import('@angular/material/snack-bar').then(({ MatSnackBar }) =>
        injector
          .get(MatSnackBar)
          .open($localize`Elérhető a BuildFlow új verziója.`, $localize`Frissítés`)
          .onAction()
          .subscribe(() => document.location.reload()),
      );
    });
    // An unrecoverable cache (e.g. evicted files): reload to start clean.
    updates.unrecoverable.subscribe(() => document.location.reload());
  });
}
