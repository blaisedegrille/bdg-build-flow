import { DOCUMENT, Injectable, effect, inject, signal } from '@angular/core';

export type ThemePreference = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'bf.theme';

/**
 * Light, dark or follow the device. Material's M3 tokens use `light-dark()`, so switching
 * only changes `color-scheme` on the root element.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  readonly preference = signal<ThemePreference>(this.read());

  constructor() {
    effect(() => {
      const preference = this.preference();
      const root = this.document.documentElement;
      root.style.colorScheme = preference === 'system' ? 'light dark' : preference;
      try {
        localStorage.setItem(STORAGE_KEY, preference);
      } catch {
        // Storage may be unavailable (private mode); the choice then lasts for this visit.
      }
    });
  }

  set(preference: ThemePreference): void {
    this.preference.set(preference);
  }

  private read(): ThemePreference {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return stored === 'light' || stored === 'dark' ? stored : 'system';
    } catch {
      return 'system';
    }
  }
}
