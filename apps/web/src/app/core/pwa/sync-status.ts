import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { Connectivity } from './connectivity';
import { Outbox } from './outbox';

/** Top bar: offline, and how many drafts wait to be sent. Hidden when all is well. */
@Component({
  selector: 'bf-sync-status',
  imports: [RouterLink, MatButtonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!online() || waiting() > 0) {
      <a
        mat-button
        routerLink="/sync"
        class="status"
        [class.offline]="!online()"
        [attr.title]="tooltip()"
        [attr.aria-label]="tooltip()"
      >
        <mat-icon [svgIcon]="online() ? 'cloud_upload' : 'cloud_off'" />
        @if (!online()) {
          <span i18n>Offline</span>
        }
        @if (waiting() > 0) {
          <span class="count">{{ waiting() }}</span>
        }
      </a>
    }
  `,
  styles: `
    .status.offline {
      color: var(--mat-sys-error);
    }
    .count {
      margin-left: 4px;
      font-weight: 600;
    }
  `,
})
export class SyncStatus {
  private readonly outbox = inject(Outbox);
  protected readonly online = inject(Connectivity).online;
  protected readonly waiting = computed(() => this.outbox.items().length);
  protected readonly tooltip = computed(() =>
    this.waiting() > 0
      ? $localize`${this.waiting()}:count: tétel vár küldésre`
      : $localize`Nincs internetkapcsolat`,
  );
}
