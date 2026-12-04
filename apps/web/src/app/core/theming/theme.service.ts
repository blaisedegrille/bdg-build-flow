import { DOCUMENT, Injectable, computed, effect, inject, signal } from '@angular/core';

export type ThemePreference = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'bf.theme';

/**
 * Light, dark or follow the device. Material's M3 tokens use `light-dark()`, so switching
 * only changes `color-scheme` on the root element.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  /** The user's own choice on this device, or null to follow the company default. */
  private readonly own = signal<ThemePreference | null>(this.read());
  private readonly companyDefault = signal<ThemePreference>('system');
  readonly preference = computed(() => this.own() ?? this.companyDefault());

  constructor() {
    effect(() => {
      const preference = this.preference();
      const root = this.document.documentElement;
      root.style.colorScheme = preference === 'system' ? 'light dark' : preference;
    });
  }

  set(preference: ThemePreference): void {
    this.own.set(preference);
    try {
      localStorage.setItem(STORAGE_KEY, preference);
    } catch {
      // Storage may be unavailable (private mode); the choice then lasts for this visit.
    }
  }

  setCompanyDefault(preference: ThemePreference): void {
    this.companyDefault.set(preference);
  }

  private read(): ThemePreference | null {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : null;
    } catch {
      return null;
    }
  }
}
