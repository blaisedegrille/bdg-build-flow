import { ChangeDetectionStrategy, Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

const styles = `
  :host { display: block; max-width: 560px; margin: 48px auto; text-align: center; }
  h1 { font: var(--mat-sys-headline-medium); margin: 0 0 8px; }
  p { color: var(--mat-sys-on-surface-variant); margin: 0 0 24px; }
`;

@Component({
  selector: 'bf-forbidden-page',
  imports: [RouterLink, MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles,
  template: `
    <h1 i18n>Nincs jogosultságod</h1>
    <p i18n>
      Ehhez az oldalhoz nincs hozzáférésed. Ha szükséged van rá, szólj a cég adminisztrátorának.
    </p>
    <a mat-flat-button routerLink="/" i18n>Vissza a kezdőlapra</a>
  `,
})
export class ForbiddenPage {}

@Component({
  selector: 'bf-not-found-page',
  imports: [RouterLink, MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles,
  template: `
    <h1 i18n>Az oldal nem található</h1>
    <p i18n>Lehet, hogy a link elavult, vagy elírás van a címben.</p>
    <a mat-flat-button routerLink="/" i18n>Vissza a kezdőlapra</a>
  `,
})
export class NotFoundPage {}
