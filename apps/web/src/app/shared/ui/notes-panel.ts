import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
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
    <form class="new" (ngSubmit)="add()">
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
    .danger {
      color: var(--mat-sys-error);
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
  private readonly user = inject(Store).selectSignal(selectUser);
  protected readonly saving = signal(false);
  protected readonly body = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(10_000)],
  });
  private readonly url = computed(() => apiUrl(`${this.parentPath()}/notes`));

  protected readonly notes = rxResource({
    params: () => this.url(),
    stream: ({ params }) => this.http.get<ListResponse<Note>>(params).pipe(map((r) => r.data)),
  });

  protected canChange(note: Note): boolean {
    return this.canModerate() || note.author?.id === this.user()?.id;
  }

  protected add(): void {
    const body = this.body.value.trim();
    if (!body) return;
    this.saving.set(true);
    this.http.post<ItemResponse<Note>>(this.url(), { body }).subscribe({
      next: () => {
        this.saving.set(false);
        this.body.reset();
        this.notes.reload();
      },
      error: (error: unknown) => this.fail(error),
    });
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
