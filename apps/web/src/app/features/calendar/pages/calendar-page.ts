import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatChipsModule } from '@angular/material/chips';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import {
  CALENDAR_ITEM_KINDS,
  hasPermission,
  type CalendarItem,
  type CalendarItemKind,
} from '@buildflow/contracts';
import { catchError, of } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { PageHeader } from '../../../shared/ui/page-header';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { CalendarApi } from '../data-access/calendar.api';
import { KIND_LABELS, itemColor, itemDone } from '../ui/calendar-labels';
import { EventDialog, type EventDialogData, type EventDialogResult } from '../ui/event-dialog';
import { localDate, localTime } from '../ui/local-time';
import { addDays, addMonths, layoutWeek, monthWeeks } from '../ui/month-layout';

const WEEKDAYS = [
  $localize`H`,
  $localize`K`,
  $localize`Sze`,
  $localize`Cs`,
  $localize`P`,
  $localize`Szo`,
  $localize`V`,
];

/** The local days an item covers. */
function itemRange(i: CalendarItem): { start: string; end: string } {
  return i.allDay
    ? { start: i.start, end: i.end }
    : { start: localDate(i.start), end: localDate(i.end) };
}

/**
 * Naptár: events, task deadlines, project and phase periods, maintenance and equipment
 * returns in one month view or as a list.
 */
@Component({
  selector: 'bf-calendar-page',
  imports: [
    DatePipe,
    PageHeader,
    MatButtonModule,
    MatButtonToggleModule,
    MatChipsModule,
    MatIconModule,
    MatProgressBarModule,
    MatSlideToggleModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bf-page-header
      i18n-title
      title="Naptár"
      [subtitle]="(monthStart() | date: 'yyyy. MMMM') ?? ''"
    >
      <div class="nav">
        <button mat-icon-button (click)="go(-1)" i18n-aria-label aria-label="Előző hónap">
          <mat-icon svgIcon="chevron_left" />
        </button>
        <button mat-stroked-button (click)="go(0)" i18n>Ma</button>
        <button mat-icon-button (click)="go(1)" i18n-aria-label aria-label="Következő hónap">
          <mat-icon svgIcon="chevron_right" />
        </button>
      </div>
      @if (canManage()) {
        <button mat-flat-button (click)="create(today)">
          <mat-icon svgIcon="add" />
          <ng-container i18n>Esemény</ng-container>
        </button>
      }
    </bf-page-header>

    <div class="toolbar">
      <mat-button-toggle-group
        [value]="view()"
        (change)="setParams({ view: $event.value === 'list' ? 'list' : null })"
        hideSingleSelectionIndicator
        i18n-aria-label
        aria-label="Nézet"
      >
        <mat-button-toggle value="month" i18n>Hónap</mat-button-toggle>
        <mat-button-toggle value="list" i18n>Lista</mat-button-toggle>
      </mat-button-toggle-group>
      <mat-slide-toggle
        [checked]="mine()"
        (change)="setParams({ mine: $event.checked ? 'true' : null })"
        i18n
        >Csak az enyém</mat-slide-toggle
      >
      <mat-chip-listbox
        multiple
        [value]="kindList()"
        (change)="setKinds($event.value)"
        i18n-aria-label
        aria-label="Megjelenített elemek"
      >
        @for (k of allKinds; track k) {
          <mat-chip-option [value]="k">{{ kindLabels[k] }}</mat-chip-option>
        }
      </mat-chip-listbox>
    </div>

    @if (items.isLoading()) {
      <mat-progress-bar mode="indeterminate" />
    }
    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    @if (view() === 'month') {
      <div class="month" role="grid">
        <div class="weekdays" role="row">
          @for (d of weekdays; track $index) {
            <div role="columnheader">{{ d }}</div>
          }
        </div>
        @for (w of weeks(); track w.days[0]) {
          <div
            class="week"
            role="row"
            [style.grid-template-rows]="'26px repeat(' + w.lanes + ', 24px) minmax(12px, 1fr)'"
          >
            @for (d of w.days; track d; let i = $index) {
              <div
                class="day"
                role="gridcell"
                [style.grid-column]="i + 1"
                [class.out]="d.slice(0, 7) !== month()"
                [class.today]="d === today"
                [class.clickable]="canManage()"
                [attr.tabindex]="canManage() ? 0 : -1"
                (click)="canManage() && create(d)"
                (keydown.enter)="canManage() && create(d)"
              >
                <span class="num">{{ +d.slice(8) }}</span>
              </div>
            }
            @for (s of w.segments; track s.item.kind + s.item.id) {
              <button
                type="button"
                class="seg"
                [class.done]="done(s.item)"
                [class.cont-before]="s.continuesBefore"
                [class.cont-after]="s.continuesAfter"
                [style.grid-column]="s.col + ' / span ' + s.span"
                [style.grid-row]="s.lane + 2"
                [style.background]="color(s.item)"
                [title]="tooltip(s.item)"
                (click)="open(s.item)"
              >
                @if (!s.item.allDay && !s.continuesBefore) {
                  <span class="time">{{ time(s.item) }}</span>
                }
                {{ s.item.title }}
              </button>
            }
          </div>
        }
      </div>
    } @else {
      <div class="agenda">
        @for (g of agenda(); track g.date) {
          <section class="card day-group" [class.today]="g.date === today">
            <h2>{{ g.date | date: 'MMMM d., EEEE' }}</h2>
            @for (i of g.items; track i.kind + i.id) {
              <button type="button" class="entry" [class.done]="done(i)" (click)="open(i)">
                <span class="dot" [style.background]="color(i)"></span>
                <span class="when">
                  @if (i.allDay) {
                    @if (range(i).end !== range(i).start) {
                      → {{ range(i).end | date: 'MM. dd.' }}
                    } @else {
                      <ng-container i18n>egész nap</ng-container>
                    }
                  } @else {
                    {{ time(i) }}–{{ endTime(i) }}
                  }
                </span>
                <span class="what">
                  <strong>{{ i.title }}</strong>
                  <span class="secondary">
                    {{ kindLabel(i) }}
                    @if (i.project) {
                      · {{ i.project.projectNo }} {{ i.project.name }}
                    }
                    @if (i.equipment && i.equipment.name !== i.title) {
                      · {{ i.equipment.name }}
                    }
                  </span>
                </span>
              </button>
            }
          </section>
        } @empty {
          @if (!items.isLoading()) {
            <p class="empty" i18n>Ebben a hónapban nincs bejegyzés.</p>
          }
        }
      </div>
    }
  `,
  styles: `
    .nav {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px 20px;
      margin-bottom: 16px;
    }
    .month {
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
      overflow: hidden;
      background: var(--mat-sys-surface);
    }
    .weekdays {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      div {
        padding: 6px 8px;
      }
    }
    .week {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      row-gap: 2px;
      min-height: 104px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .week:last-child {
      border-bottom: none;
    }
    .day {
      grid-row: 1 / -1;
      border-right: 1px solid var(--mat-sys-outline-variant);
      padding: 4px 6px;
    }
    .day:nth-child(7) {
      border-right: none;
    }
    .day.clickable {
      cursor: pointer;
    }
    .day.clickable:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .day.out {
      background: var(--mat-sys-surface-container-lowest);
      color: var(--mat-sys-outline);
    }
    .day.today .num {
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
      border-radius: 999px;
      padding: 1px 7px;
    }
    .num {
      font: var(--mat-sys-label-medium);
    }
    .seg {
      z-index: 1;
      margin: 0 3px;
      padding: 0 6px;
      border: none;
      border-radius: 6px;
      color: #fff;
      font: var(--mat-sys-label-small);
      text-align: left;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      cursor: pointer;
      min-width: 0;
    }
    .seg.cont-before {
      margin-left: 0;
      border-top-left-radius: 0;
      border-bottom-left-radius: 0;
    }
    .seg.cont-after {
      margin-right: 0;
      border-top-right-radius: 0;
      border-bottom-right-radius: 0;
    }
    .seg .time {
      font-weight: 600;
      margin-right: 2px;
    }
    .done {
      opacity: 0.55;
      text-decoration: line-through;
    }
    .agenda {
      display: grid;
      gap: 12px;
      max-width: 880px;
    }
    .day-group h2 {
      margin: 0 0 8px;
      font: var(--mat-sys-title-small);
    }
    .day-group.today h2 {
      color: var(--mat-sys-primary);
    }
    .entry {
      display: grid;
      grid-template-columns: 12px 92px minmax(0, 1fr);
      gap: 10px;
      align-items: baseline;
      width: 100%;
      padding: 8px 4px;
      border: none;
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: none;
      color: inherit;
      text-align: left;
      font: inherit;
      cursor: pointer;
    }
    .entry:first-of-type {
      border-top: none;
    }
    .entry:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: 999px;
    }
    .when {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
      white-space: nowrap;
    }
    .what {
      display: flex;
      flex-direction: column;
    }
    .secondary,
    .empty {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    @media (max-width: 599.98px) {
      .week {
        min-height: 72px;
      }
      .seg {
        margin: 0 1px;
        padding: 0 3px;
      }
      .seg .time {
        display: none;
      }
    }
  `,
})
export class CalendarPage {
  private readonly api = inject(CalendarApi);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly grants = inject(Store).selectSignal(selectPermissions);

  /** Query parameters (component input binding). */
  readonly m = input<string>();
  readonly view = input<'month' | 'list', string | undefined>('month', {
    transform: (v) => (v === 'list' ? 'list' : 'month'),
  });
  readonly kinds = input<string>();
  readonly mine = input<boolean, string | undefined>(false, { transform: (v) => v === 'true' });

  protected readonly today = new Date().toLocaleDateString('sv-SE');
  protected readonly weekdays = WEEKDAYS;
  protected readonly allKinds = CALENDAR_ITEM_KINDS;
  protected readonly kindLabels = KIND_LABELS;
  protected readonly color = itemColor;
  protected readonly done = itemDone;
  protected readonly range = itemRange;

  protected readonly month = computed(() => {
    const m = this.m();
    return m && /^\d{4}-\d{2}$/.test(m) ? m : this.today.slice(0, 7);
  });
  protected readonly monthStart = computed(() => `${this.month()}-01`);
  protected readonly kindList = computed<CalendarItemKind[]>(() => {
    const asked = (this.kinds() ?? '')
      .split(',')
      .filter((k): k is CalendarItemKind => (CALENDAR_ITEM_KINDS as readonly string[]).includes(k));
    return asked.length > 0 ? asked : [...CALENDAR_ITEM_KINDS];
  });
  protected readonly canManage = computed(() => hasPermission(this.grants(), 'calendar.manage'));
  private readonly grid = computed(() => monthWeeks(this.month()));

  protected readonly items = rxResource({
    params: () => ({
      from: this.grid()[0]![0]!,
      to: this.grid().at(-1)!.at(-1)!,
      kinds:
        this.kindList().length === CALENDAR_ITEM_KINDS.length
          ? undefined
          : this.kindList().join(','),
      employeeId: this.mine() ? 'me' : undefined,
    }),
    stream: ({ params }) => this.api.items(params),
  });
  protected readonly error = computed(() => {
    const e = this.items.error();
    return e ? generalErrorMessage(e) : null;
  });

  protected readonly weeks = computed(() => {
    const items = this.items.value() ?? [];
    return this.grid().map((days) => ({ days, ...layoutWeek(days, items, itemRange) }));
  });

  /** The month's days that have something, each item under its first day in the month. */
  protected readonly agenda = computed(() => {
    const first = this.monthStart();
    const last = addDays(`${addMonths(this.month(), 1)}-01`, -1);
    const groups = new Map<string, CalendarItem[]>();
    for (const i of this.items.value() ?? []) {
      const r = itemRange(i);
      if (r.end < first || r.start > last) continue;
      const day = r.start < first ? first : r.start;
      groups.set(day, [...(groups.get(day) ?? []), i]);
    }
    return [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, items]) => ({ date, items }));
  });

  protected time(i: CalendarItem): string {
    return localTime(i.start);
  }

  protected endTime(i: CalendarItem): string {
    return localTime(i.end);
  }

  protected kindLabel(i: CalendarItem): string {
    return KIND_LABELS[i.kind];
  }

  protected tooltip(i: CalendarItem): string {
    const parts = [i.title, KIND_LABELS[i.kind]];
    if (i.project) parts.push(`${i.project.projectNo} ${i.project.name}`);
    return parts.join(' · ');
  }

  protected go(months: number): void {
    this.setParams({ m: months === 0 ? null : addMonths(this.month(), months) });
  }

  protected setKinds(kinds: CalendarItemKind[]): void {
    const all = kinds.length === 0 || kinds.length === CALENDAR_ITEM_KINDS.length;
    this.setParams({ kinds: all ? null : kinds.join(',') });
  }

  protected setParams(params: Record<string, string | null>): void {
    void this.router.navigate([], { queryParams: params, queryParamsHandling: 'merge' });
  }

  protected create(date: string): void {
    this.openDialog({ event: null, date });
  }

  protected open(i: CalendarItem): void {
    switch (i.kind) {
      case 'event':
        this.api
          .get(i.id)
          .pipe(catchError(() => of(null)))
          .subscribe((event) => {
            if (event) this.openDialog({ event, readOnly: !this.canManage() });
          });
        return;
      case 'task':
        void this.router.navigate(
          i.project ? ['/projects', i.project.id] : ['/tasks'],
          i.project ? { queryParams: { tab: 'tasks' } } : {},
        );
        return;
      case 'project':
        void this.router.navigate(['/projects', i.id]);
        return;
      case 'phase':
        void this.router.navigate(['/projects', i.project!.id], { queryParams: { tab: 'phases' } });
        return;
      case 'maintenance':
      case 'equipment_return':
        void this.router.navigate(['/equipment', i.equipment!.id]);
        return;
    }
  }

  private openDialog(data: EventDialogData): void {
    this.dialog
      .open<EventDialog, EventDialogData, EventDialogResult>(EventDialog, {
        data,
        width: '640px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .subscribe((result) => {
        if (result) this.items.reload();
      });
  }
}
