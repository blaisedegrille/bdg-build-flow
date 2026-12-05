import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { PageHeader } from '../../shared/ui/page-header';
import { Connectivity } from './connectivity';
import { Outbox, type OutboxItem } from './outbox';

/** Szinkronizálás: drafts written offline, waiting to be sent. */
@Component({
  selector: 'bf-sync-page',
  imports: [DatePipe, PageHeader, MatButtonModule, MatIconModule, MatProgressBarModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bf-page-header
      i18n-title
      title="Küldésre váró tételek"
      i18n-subtitle
      subtitle="Kapcsolat nélkül rögzített munkalapok és jegyzetek. Amint van internet, elküldjük őket."
    >
      <button
        mat-flat-button
        type="button"
        (click)="syncNow()"
        [disabled]="outbox.syncing() || outbox.items().length === 0"
      >
        <mat-icon svgIcon="sync" />
        <ng-container i18n>Küldés most</ng-container>
      </button>
    </bf-page-header>

    @if (!connectivity.online()) {
      <p class="alert offline" role="status">
        <mat-icon svgIcon="cloud_off" />
        <ng-container i18n>Nincs internetkapcsolat.</ng-container>
      </p>
    }
    @if (outbox.syncing()) {
      <mat-progress-bar mode="indeterminate" />
    }

    <ul class="items">
      @for (item of outbox.items(); track item.clientRef) {
        <li [class.failed]="item.lastError">
          <mat-icon [svgIcon]="item.kind === 'work-report' ? 'assignment' : 'chat_bubble'" />
          <div class="text">
            <strong>{{ item.label }}</strong>
            <span class="secondary">
              <ng-container i18n>Rögzítve:</ng-container>
              {{ item.createdAt | date: 'yyyy. MM. dd. HH:mm' }}
            </span>
            @if (item.lastError) {
              <span class="error" i18n>A szerver nem fogadta el: {{ item.lastError }}</span>
            }
          </div>
          @if (item.kind === 'work-report') {
            <button mat-button type="button" (click)="open(item)" i18n>Megnyitás</button>
          }
          <button mat-button type="button" class="danger" (click)="discard(item)" i18n>
            Elvetés
          </button>
        </li>
      } @empty {
        <li class="empty">
          <mat-icon svgIcon="cloud_done" />
          <span i18n>Minden el van küldve.</span>
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
      max-width: 880px;
    }
    .offline {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .items {
      list-style: none;
      margin: 16px 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    li {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
      background: var(--mat-sys-surface);
    }
    li.failed {
      border-color: var(--mat-sys-error);
    }
    li.empty {
      justify-content: center;
      color: var(--mat-sys-on-surface-variant);
    }
    .text {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .secondary {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .error,
    .danger {
      color: var(--mat-sys-error);
    }
    .error {
      font: var(--mat-sys-body-small);
    }
  `,
})
export class SyncPage {
  protected readonly outbox = inject(Outbox);
  protected readonly connectivity = inject(Connectivity);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);

  protected async syncNow(): Promise<void> {
    const sent = await this.outbox.sync(true);
    const left = this.outbox.items().length;
    this.snackBar.open(
      left === 0
        ? $localize`Elküldve: ${sent}:count:.`
        : $localize`Elküldve: ${sent}:count:, még vár: ${left}:left:.`,
      $localize`Bezárás`,
      { duration: 5000 },
    );
  }

  protected open(item: OutboxItem): void {
    void this.router.navigate(['/work-reports/new'], { queryParams: { draft: item.clientRef } });
  }

  protected discard(item: OutboxItem): void {
    if (confirm($localize`Biztosan elveted? Nem küldjük el, és nem lehet visszahozni.`)) {
      void this.outbox.remove(item.clientRef);
    }
  }
}
