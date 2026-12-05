import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatBadgeModule } from '@angular/material/badge';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import type { Notification, NotificationType } from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { NotificationsActions } from '../../store/notifications/notifications.actions';
import {
  selectItems,
  selectLoading,
  selectUnread,
} from '../../store/notifications/notifications.feature';

const ICONS: Record<NotificationType, string> = {
  'task.assigned': 'task_alt',
  'task.commented': 'chat_bubble',
  'task.due_soon': 'event',
  'task.overdue': 'warning',
  'work_report.submitted': 'fact_check',
  'work_report.approved': 'thumb_up',
  'work_report.rejected': 'undo',
  'project.status_changed': 'construction',
  'quotation.decided': 'request_quote',
  'equipment.maintenance_due': 'build',
  'invoice.overdue': 'request_page',
  'inventory.low_stock': 'inventory_2',
};

/** The top bar's bell: unread count, the latest notifications, mark all read. */
@Component({
  selector: 'bf-notification-bell',
  imports: [
    DatePipe,
    MatBadgeModule,
    MatButtonModule,
    MatDividerModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      mat-icon-button
      [matMenuTriggerFor]="panel"
      (menuOpened)="opened()"
      [attr.aria-label]="label()"
    >
      <mat-icon
        svgIcon="notifications"
        [matBadge]="badge()"
        [matBadgeHidden]="unread() === 0"
        matBadgeColor="warn"
        aria-hidden="false"
      />
    </button>
    <mat-menu #panel="matMenu" xPosition="before" class="bf-notification-panel">
      <div class="head" role="presentation" (click)="$event.stopPropagation()">
        <strong i18n>Értesítések</strong>
        @if (unread() > 0) {
          <button mat-button type="button" (click)="markAll()">
            <mat-icon svgIcon="done_all" />
            <ng-container i18n>Mind olvasott</ng-container>
          </button>
        }
      </div>
      @if (loading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      <mat-divider />
      @for (n of items(); track n.id) {
        <button mat-menu-item class="item" [class.unread]="!n.readAt" (click)="open(n)">
          <mat-icon [svgIcon]="icon(n)" />
          <span class="text">
            <span class="title">{{ n.title }}</span>
            @if (n.body) {
              <span class="body">{{ n.body }}</span>
            }
            <span class="time">{{ n.createdAt | date: 'MMM d. HH:mm' }}</span>
          </span>
        </button>
      } @empty {
        @if (!loading()) {
          <p class="empty" i18n>Nincs értesítés.</p>
        }
      }
    </mat-menu>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    ::ng-deep .bf-notification-panel {
      width: min(380px, 94vw);
      max-width: 94vw !important;
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 4px 8px 8px 16px;
        min-height: 40px;
      }
      .item {
        height: auto;
        min-height: 56px;
        padding-top: 8px;
        padding-bottom: 8px;
        align-items: flex-start;
      }
      .item.unread {
        background: color-mix(in srgb, var(--mat-sys-primary) 8%, transparent);
      }
      .item.unread .title {
        font-weight: 600;
      }
      .text {
        display: flex;
        flex-direction: column;
        gap: 2px;
        white-space: normal;
        line-height: 1.3;
      }
      .body,
      .time {
        font: var(--mat-sys-body-small);
        color: var(--mat-sys-on-surface-variant);
      }
      .body {
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .empty {
        padding: 16px;
        margin: 0;
        color: var(--mat-sys-on-surface-variant);
      }
    }
  `,
})
export class NotificationBell {
  private readonly store = inject(Store);
  protected readonly unread = this.store.selectSignal(selectUnread);
  protected readonly items = this.store.selectSignal(selectItems);
  protected readonly loading = this.store.selectSignal(selectLoading);

  protected badge(): string {
    const n = this.unread();
    return n > 99 ? '99+' : String(n);
  }

  protected label(): string {
    const n = this.unread();
    return n > 0 ? $localize`Értesítések (${n} olvasatlan)` : $localize`Értesítések`;
  }

  protected icon(n: Notification): string {
    return ICONS[n.type] ?? 'notifications';
  }

  protected opened(): void {
    this.store.dispatch(NotificationsActions.panelOpened());
  }

  protected open(notification: Notification): void {
    this.store.dispatch(NotificationsActions.opened({ notification }));
  }

  protected markAll(): void {
    this.store.dispatch(NotificationsActions.markAllRead());
  }
}
