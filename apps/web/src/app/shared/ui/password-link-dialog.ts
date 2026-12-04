import { Clipboard } from '@angular/cdk/clipboard';
import { DOCUMENT, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import type { PasswordLink } from '@buildflow/contracts';

export interface PasswordLinkDialogData {
  link: PasswordLink;
  fullName: string;
  kind: 'invite' | 'reset';
}

/** Shows a one-time password link for the admin to pass on (no e-mail delivery yet). */
@Component({
  selector: 'bf-password-link-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      @if (data.kind === 'invite') {
        <ng-container i18n>Meghívó link</ng-container>
      } @else {
        <ng-container i18n>Jelszó-visszaállító link</ng-container>
      }
    </h2>
    <mat-dialog-content>
      <p i18n>
        Küldd el ezt a linket neki: {{ data.fullName }}. Ezzel állíthatja be a jelszavát. A link
        egyszer használható, és {{ data.link.expiresAt | date: 'yyyy. MM. dd. HH:mm' }}-ig érvényes.
      </p>
      <div class="link">
        <code>{{ url }}</code>
      </div>
      <p class="note" i18n>A link nem jelenik meg újra. Ha elveszik, készíts újat.</p>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close i18n>Bezárás</button>
      <button mat-flat-button (click)="copy()">
        <mat-icon [svgIcon]="copied() ? 'check' : 'content_copy'" />
        @if (copied()) {
          <ng-container i18n>Másolva</ng-container>
        } @else {
          <ng-container i18n>Link másolása</ng-container>
        }
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .link {
      padding: 12px;
      border-radius: 8px;
      background: var(--mat-sys-surface-container-high);
      overflow-wrap: anywhere;
      user-select: all;
    }
    code {
      font-size: 13px;
    }
    .note {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
  `,
})
export class PasswordLinkDialog {
  protected readonly data = inject<PasswordLinkDialogData>(MAT_DIALOG_DATA);
  private readonly clipboard = inject(Clipboard);
  protected readonly url = inject(DOCUMENT).location.origin + this.data.link.path;
  protected readonly copied = signal(false);

  protected copy(): void {
    this.copied.set(this.clipboard.copy(this.url));
  }
}
