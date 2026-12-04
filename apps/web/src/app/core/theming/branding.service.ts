import { HttpClient } from '@angular/common/http';
import {
  DOCUMENT,
  type EnvironmentProviders,
  Injectable,
  effect,
  inject,
  provideAppInitializer,
} from '@angular/core';
import type { Branding, ItemResponse } from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { catchError, firstValueFrom, map, of } from 'rxjs';
import { apiUrl } from '../api/api-url';
import { BrandingActions, selectBranding } from '../../store/branding/branding.feature';
import { brandTokens } from './brand-palette';
import { ThemeService } from './theme.service';

/** Applies the company's brand colours, name and default theme to the document. */
@Injectable({ providedIn: 'root' })
export class BrandingService {
  private readonly http = inject(HttpClient);
  private readonly store = inject(Store);
  private readonly document = inject(DOCUMENT);
  private readonly theme = inject(ThemeService);
  readonly branding = this.store.selectSignal(selectBranding);
  private applied: string[] = [];

  constructor() {
    effect(() => this.apply(this.branding()));
  }

  /** Fetches branding (public endpoint). Never fails the app: the default branding stays. */
  load(): Promise<void> {
    return firstValueFrom(
      this.http.get<ItemResponse<Branding>>(apiUrl('company/branding')).pipe(
        map((r) => BrandingActions.loaded({ branding: r.data })),
        catchError(() => of(BrandingActions.loadFailed())),
      ),
    ).then((action) => this.store.dispatch(action));
  }

  private apply(branding: Branding): void {
    const root = this.document.documentElement;
    for (const name of this.applied) root.style.removeProperty(name);
    const tokens = brandTokens(
      branding.primaryColor,
      branding.secondaryColor,
      branding.accentColor,
    );
    for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value);
    this.applied = Object.keys(tokens);
    this.document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', branding.primaryColor);
    this.theme.setCompanyDefault(branding.defaultTheme);
  }
}

export function provideBranding(): EnvironmentProviders {
  return provideAppInitializer(() => inject(BrandingService).load());
}
