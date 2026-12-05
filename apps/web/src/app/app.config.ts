import { registerLocaleData } from '@angular/common';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import localeHu from '@angular/common/locales/hu';
import {
  type ApplicationConfig,
  LOCALE_ID,
  isDevMode,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { MAT_FORM_FIELD_DEFAULT_OPTIONS } from '@angular/material/form-field';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { provideEffects } from '@ngrx/effects';
import { provideState, provideStore } from '@ngrx/store';
import { provideStoreDevtools } from '@ngrx/store-devtools';
import { routes } from './app.routes';
import { authInterceptor } from './core/auth/auth.interceptor';
import { provideSessionRestore } from './core/auth/session.initializer';
import { provideIcons } from './core/ui/icons';
import * as authEffects from './store/auth/auth.effects';
import { authFeature } from './store/auth/auth.feature';
import * as notificationsEffects from './store/notifications/notifications.effects';
import * as offlineDataEffects from './core/pwa/offline-data';
import { provideUpdatePrompt } from './core/pwa/update-prompt';
import { notificationsFeature } from './store/notifications/notifications.feature';
import { brandingFeature } from './store/branding/branding.feature';
import { provideBranding } from './core/theming/branding.service';

registerLocaleData(localeHu);

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: LOCALE_ID, useValue: 'hu' },
    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ scrollPositionRestoration: 'top' }),
    ),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor])),
    provideStore(),
    provideState(authFeature),
    provideState(brandingFeature),
    provideState(notificationsFeature),
    provideEffects(authEffects, notificationsEffects, {
      clearApiCacheOnLogout$: offlineDataEffects.clearApiCacheOnLogout$,
    }),
    ...(isDevMode() ? [provideStoreDevtools({ maxAge: 50, connectInZone: false })] : []),
    provideIcons(),
    provideBranding(),
    provideSessionRestore(),
    {
      provide: MAT_FORM_FIELD_DEFAULT_OPTIONS,
      useValue: { appearance: 'outline', subscriptSizing: 'dynamic' },
    },
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
    provideUpdatePrompt(),
  ],
};
