import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import {
  CALENDAR_EVENT_TYPES,
  type CalendarEvent,
  type CalendarEventType,
  type PersonRef,
} from '@buildflow/contracts';
import { catchError, of } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { EmployeeOptions } from '../../../shared/data/employee-options';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { ProjectPicker, type ProjectRef } from '../../projects/ui/project-picker';
import { CalendarApi } from '../data-access/calendar.api';
import { EVENT_TYPE_LABELS } from './calendar-labels';
import { fromLocalInput, toLocalInput } from './local-time';

export interface EventDialogData {
  event: CalendarEvent | null;
  /** New event on this day. */
  date?: string;
  readOnly?: boolean;
}

export type EventDialogResult = CalendarEvent | 'deleted';

/** Creates, edits or shows a calendar event; timed or all-day. */
@Component({
  selector: 'bf-event-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
    ProjectPicker,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ title }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error() || deleteError()) {
          <p class="alert" role="alert">{{ state.error() ?? deleteError() }}</p>
        }
        <div class="grid">
          <mat-form-field class="wide">
            <mat-label i18n>Megnevezés</mat-label>
            <input matInput formControlName="title" />
            @if (form.controls.title.invalid) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Típus</mat-label>
            <mat-select formControlName="type">
              @for (t of types; track t) {
                <mat-option [value]="t">{{ typeLabels[t] }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-slide-toggle formControlName="allDay" (change)="switchAllDay($event.checked)" i18n
            >Egész napos</mat-slide-toggle
          >
          <mat-form-field>
            <mat-label i18n>Kezdés</mat-label>
            @if (allDay()) {
              <input matInput type="date" formControlName="start" />
            } @else {
              <input matInput type="datetime-local" formControlName="start" />
            }
            @if (form.controls.start.hasError('server')) {
              <mat-error>{{ form.controls.start.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Vége</mat-label>
            @if (allDay()) {
              <input matInput type="date" formControlName="end" />
            } @else {
              <input matInput type="datetime-local" formControlName="end" />
            }
            @if (form.controls.end.hasError('server')) {
              <mat-error>{{ form.controls.end.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Helyszín</mat-label>
            <input matInput formControlName="location" />
          </mat-form-field>
        </div>
        <bf-project-picker
          [control]="form.controls.project"
          i18n-label
          label="Projekt (nem kötelező)"
        />
        <mat-form-field class="full">
          <mat-label i18n>Résztvevők</mat-label>
          <mat-select formControlName="attendeeIds" multiple>
            @for (e of attendeeOptions(); track e.id) {
              <mat-option [value]="e.id">{{ e.fullName }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field class="full">
          <mat-label i18n>Leírás</mat-label>
          <textarea matInput formControlName="description" rows="3"></textarea>
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        @if (data.event && !data.readOnly) {
          <button mat-button type="button" class="danger" (click)="remove()" i18n>Törlés</button>
          <span class="spacer"></span>
        }
        <button mat-button type="button" mat-dialog-close>
          {{ data.readOnly ? closeLabel : cancelLabel }}
        </button>
        @if (!data.readOnly) {
          <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Mentés</button>
        }
      </mat-dialog-actions>
    </form>
  `,
  styles: [
    DIALOG_STYLES,
    `
      .grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0 12px;
        align-items: center;
      }
      .wide {
        grid-column: 1 / -1;
      }
      mat-form-field {
        margin-bottom: 8px;
      }
      mat-slide-toggle {
        margin-bottom: 20px;
      }
      .full,
      bf-project-picker {
        width: 100%;
      }
      bf-project-picker {
        display: block;
        margin-bottom: 8px;
      }
      .spacer {
        flex: 1;
      }
      .danger {
        color: var(--mat-sys-error);
      }
      @media (max-width: 599.98px) {
        .grid {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
})
export class EventDialog {
  protected readonly data = inject<EventDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(CalendarApi);
  private readonly ref = inject<MatDialogRef<EventDialog, EventDialogResult>>(MatDialogRef);
  protected readonly types = CALENDAR_EVENT_TYPES;
  protected readonly typeLabels = EVENT_TYPE_LABELS;
  protected readonly title = this.data.readOnly
    ? (this.data.event?.title ?? '')
    : this.data.event
      ? $localize`Esemény szerkesztése`
      : $localize`Új esemény`;
  protected readonly closeLabel = $localize`Bezárás`;
  protected readonly cancelLabel = $localize`Mégse`;

  private readonly event = this.data.event;
  private readonly day = this.data.date ?? new Date().toLocaleDateString('sv-SE');
  protected readonly form = new FormGroup({
    type: new FormControl<CalendarEventType>(this.event?.type ?? 'site_visit', {
      nonNullable: true,
    }),
    title: new FormControl(this.event?.title ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    allDay: new FormControl(this.event?.allDay ?? false, { nonNullable: true }),
    start: new FormControl(
      this.event
        ? this.event.allDay
          ? this.event.start
          : toLocalInput(this.event.start)
        : `${this.day}T08:00`,
      { nonNullable: true, validators: Validators.required },
    ),
    end: new FormControl(
      this.event
        ? this.event.allDay
          ? this.event.end
          : toLocalInput(this.event.end)
        : `${this.day}T09:00`,
      { nonNullable: true, validators: Validators.required },
    ),
    location: new FormControl(this.event?.location ?? '', {
      nonNullable: true,
      validators: Validators.maxLength(300),
    }),
    project: new FormControl<ProjectRef | null>(this.event?.project ?? null),
    attendeeIds: new FormControl<string[]>(this.event?.attendees.map((a) => a.id) ?? [], {
      nonNullable: true,
    }),
    description: new FormControl(this.event?.description ?? '', {
      nonNullable: true,
      validators: Validators.maxLength(4000),
    }),
  });
  protected readonly allDay = signal(this.form.controls.allDay.value);
  protected readonly state = new DialogSaveState<EventDialogResult>(this.form, this.ref);
  protected readonly deleteError = signal<string | null>(null);

  private readonly employees = toSignal(
    inject(EmployeeOptions)
      .active()
      .pipe(catchError(() => of([] as PersonRef[]))),
    { initialValue: [] as PersonRef[] },
  );
  /** Active employees plus anyone already attending. */
  protected readonly attendeeOptions = computed(() => {
    const list = this.employees();
    const extra = (this.event?.attendees ?? []).filter((a) => !list.some((e) => e.id === a.id));
    return [...list, ...extra];
  });

  constructor() {
    if (this.data.readOnly) this.form.disable();
  }

  /** Keeps the days when switching between all-day and timed. */
  protected switchAllDay(allDay: boolean): void {
    this.allDay.set(allDay);
    const { start, end } = this.form.getRawValue();
    if (allDay) {
      this.form.patchValue({ start: start.slice(0, 10), end: end.slice(0, 10) });
    } else {
      this.form.patchValue({
        start: `${start.slice(0, 10)}T08:00`,
        end: `${end.slice(0, 10)}T09:00`,
      });
    }
  }

  protected save(): void {
    const v = this.form.getRawValue();
    this.state.run(() =>
      this.api.save(this.event?.id ?? null, {
        type: v.type,
        title: v.title.trim(),
        description: v.description.trim() || null,
        allDay: v.allDay,
        start: v.allDay ? v.start : fromLocalInput(v.start),
        end: v.allDay ? v.end : fromLocalInput(v.end),
        location: v.location.trim() || null,
        projectId: v.project?.id ?? null,
        attendeeIds: v.attendeeIds,
        ...(this.event ? { version: this.event.version } : {}),
      }),
    );
  }

  protected remove(): void {
    if (!this.event) return;
    this.deleteError.set(null);
    this.api.remove(this.event.id).subscribe({
      next: () => this.ref.close('deleted'),
      error: (e: unknown) => this.deleteError.set(generalErrorMessage(e)),
    });
  }
}
