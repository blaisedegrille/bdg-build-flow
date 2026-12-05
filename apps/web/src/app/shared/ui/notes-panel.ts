import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormGroup,
  FormGroupDirective,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import type { ItemResponse, ListResponse, Note } from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { map } from 'rxjs';
import { apiUrl } from '../../core/api/api-url';
import { generalErrorMessage } from '../../core/api/problem';
import { selectUser } from '../../store/auth/auth.feature';
import { confirmAction } from './confirm-dialog';
import { Connectivity } from '../../core/pwa/connectivity';
import { Outbox, isNetworkError } from '../../core/pwa/outbox';

/**
 * Notes of a project or customer: newest first, pinned on top. Anyone who can see the
 * record may add one; the author (or an editor, `canModerate`) may pin or delete it.
 */
@Component({
  selector: 'bf-notes-panel',
  imports: [
    DatePipe,
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="new" [formGroup]="form" (ngSubmit)="add()" #formDir="ngForm">
      <mat-form-field>
        <mat-label i18n>Új jegyzet</mat-label>
        <textarea matInput [formControl]="body" rows="2"></textarea>
      </mat-form-field>
      <button mat-flat-button type="submit" [disabled]="saving() || body.invalid" i18n>
        Hozzáadás
      </button>
    </form>
    @if (notes.error()) {
      <p class="alert" role="alert" i18n>A jegyzetek nem tölthetők be.</p>
    }
    <ul>
      @for (p of pending(); track p.clientRef) {
        <li class="waiting">
          <div class="meta">
            <strong>{{ user()?.fullName }}</strong>
            <time>{{ p.createdAt | date: 'yyyy. MM. dd. HH:mm' }}</time>
            <span class="pin" i18n>Küldésre vár</span>
          </div>
          <p class="body">{{ p.body['body'] }}</p>
          @if (p.lastError) {
            <p class="error-text">{{ p.lastError }}</p>
          }
        </li>
      }
      @for (note of notes.value() ?? []; track note.id) {
        <li [class.pinned]="note.isPinned">
          <div class="meta">
            <strong>{{ note.author?.fullName ?? '–' }}</strong>
            <time>{{ note.createdAt | date: 'yyyy. MM. dd. HH:mm' }}</time>
            @if (note.isPinned) {
              <span class="pin" i18n>Kitűzve</span>
            }
            <span class="spacer"></span>
            @if (canChange(note)) {
              <button mat-button type="button" (click)="togglePin(note)">
                @if (note.isPinned) {
                  <ng-container i18n>Levétel</ng-container>
                } @else {
                  <ng-container i18n>Kitűzés</ng-container>
                }
              </button>
              <button mat-button type="button" class="danger" (click)="remove(note)" i18n>
                Törlés
              </button>
            }
          </div>
          <p class="body">{{ note.body }}</p>
        </li>
      } @empty {
        @if (!notes.isLoading()) {
          <li class="empty" i18n>Még nincs jegyzet.</li>
        }
      }
    </ul>
  `,
  styles: `
    .new {
      display: flex;
      gap: 12px;
      align-items: flex-start;
      mat-form-field {
        flex: 1;
      }
      button {
        margin-top: 8px;
      }
    }
    ul {
      margin: 8px 0 0;
      padding: 0;
      list-style: none;
    }
    li {
      padding: 12px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    li.pinned {
      padding: 12px;
      border-radius: 8px;
      border-bottom: 0;
      margin-bottom: 8px;
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    li.empty {
      color: var(--mat-sys-on-surface-variant);
      border: 0;
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
      font: var(--mat-sys-body-small);
    }
    time {
      color: inherit;
      opacity: 0.75;
    }
    .pin {
      font: var(--mat-sys-label-small);
      text-transform: uppercase;
    }
    .spacer {
      flex: 1;
    }
    .danger,
    .error-text {
      color: var(--mat-sys-error);
    }
    .waiting {
      opacity: 0.75;
      border-style: dashed;
    }
    .body {
      margin: 4px 0 0;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .alert {
      padding: 12px 16px;
      border-radius: 8px;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
  `,
})
export class NotesPanel {
  /** API path of the parent, e.g. `projects/<id>`. */
  readonly parentPath = input.required<string>();
  readonly canModerate = input(false);

  private readonly http = inject(HttpClient);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  protected readonly user = inject(Store).selectSignal(selectUser);
  private readonly outbox = inject(Outbox);
  private readonly connectivity = inject(Connectivity);
  /** Notes written offline for this record, not yet sent. */
  protected readonly pending = computed(() =>
    this.outbox.items().filter((i) => i.path === `${this.parentPath()}/notes`),
  );
  protected readonly saving = signal(false);
  protected readonly body = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(10_000)],
  });
  /** A form directive makes `ngSubmit` fire (and stops the browser's own submit). */
  protected readonly form = new FormGroup({ body: this.body });
  /** Reset through the directive, so the emptied field is not shown as an error. */
  private readonly formDir = viewChild.required(FormGroupDirective);
  private readonly url = computed(() => apiUrl(`${this.parentPath()}/notes`));

  protected readonly notes = rxResource({
    params: () => this.url(),
    stream: ({ params }) => this.http.get<ListResponse<Note>>(params).pipe(map((r) => r.data)),
  });

  protected canChange(note: Note): boolean {
    return this.canModerate() || note.author?.id === this.user()?.id;
  }

  constructor() {
    // A pending note was sent: show it from the server.
    let waiting = 0;
    effect(() => {
      const now = this.pending().length;
      if (now < waiting) this.notes.reload();
      waiting = now;
    });
  }

  protected add(): void {
    const body = this.body.value.trim();
    if (!body) return;
    // Same id on a retry, so a note is never stored twice.
    const clientRef = crypto.randomUUID();
    if (!this.connectivity.online()) {
      void this.keepOffline(body, clientRef);
      return;
    }
    this.saving.set(true);
    this.http.post<ItemResponse<Note>>(this.url(), { body, clientRef }).subscribe({
      next: () => {
        this.saving.set(false);
        this.formDir().resetForm();
        this.notes.reload();
      },
      error: (error: unknown) => {
        if (isNetworkError(error)) void this.keepOffline(body, clientRef);
        else this.fail(error);
      },
    });
  }

  private async keepOffline(body: string, clientRef: string): Promise<void> {
    await this.outbox.add({
      clientRef,
      kind: 'note',
      label: $localize`Jegyzet: ${body.length > 60 ? `${body.slice(0, 59)}…` : body}:text:`,
      path: `${this.parentPath()}/notes`,
      body: { body },
    });
    this.saving.set(false);
    this.formDir().resetForm();
    this.snackBar.open(
      $localize`Nincs kapcsolat: a jegyzetet elküldjük, amint lesz.`,
      $localize`Rendben`,
      { duration: 6000 },
    );
  }

  protected togglePin(note: Note): void {
    this.http
      .patch<ItemResponse<Note>>(`${this.url()}/${note.id}`, {
        version: note.version,
        isPinned: !note.isPinned,
      })
      .subscribe({ next: () => this.notes.reload(), error: (e: unknown) => this.fail(e) });
  }

  protected remove(note: Note): void {
    confirmAction(this.dialog, {
      title: $localize`Jegyzet törlése`,
      message: $localize`Biztosan törlöd ezt a jegyzetet?`,
      confirm: $localize`Törlés`,
      danger: true,
    }).subscribe((ok) => {
      if (!ok) return;
      this.http
        .delete(`${this.url()}/${note.id}`)
        .subscribe({ next: () => this.notes.reload(), error: (e: unknown) => this.fail(e) });
    });
  }

  private fail(error: unknown): void {
    this.saving.set(false);
    this.snackBar.open(generalErrorMessage(error), $localize`Bezárás`, { duration: 8000 });
  }
}
