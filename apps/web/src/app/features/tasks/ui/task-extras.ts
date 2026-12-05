import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import type { TaskChecklistItem, TaskComment } from '@buildflow/contracts';
import type { Observable } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { TasksApi } from '../data-access/tasks.api';

/** A task's checklist and comment thread; changes are saved at once. */
@Component({
  selector: 'bf-task-extras',
  imports: [
    DatePipe,
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }
    <section>
      <h3>
        <ng-container i18n>Ellenőrzőlista</ng-container>
        @if ((checklist.value() ?? []).length > 0) {
          <span class="secondary">{{ doneCount() }}/{{ checklist.value()!.length }}</span>
        }
      </h3>
      @for (item of checklist.value() ?? []; track item.id) {
        <div class="item">
          <mat-checkbox
            [checked]="item.isDone"
            [disabled]="!canManage() || busy()"
            (change)="toggle(item, $event.checked)"
            [class.done]="item.isDone"
            >{{ item.text }}</mat-checkbox
          >
          @if (canManage()) {
            <button
              mat-icon-button
              type="button"
              (click)="removeItem(item)"
              [disabled]="busy()"
              i18n-aria-label
              aria-label="Tétel törlése"
            >
              <mat-icon svgIcon="close" />
            </button>
          }
        </div>
      }
      @if (canManage()) {
        <div class="add">
          <mat-form-field subscriptSizing="dynamic">
            <mat-label i18n>Új tétel</mat-label>
            <input matInput [formControl]="newItem" (keydown.enter)="addItem($event)" />
          </mat-form-field>
          <button mat-stroked-button type="button" (click)="addItem()" [disabled]="busy()" i18n>
            Hozzáadás
          </button>
        </div>
      }
    </section>

    <section>
      <h3 i18n>Hozzászólások</h3>
      @for (c of comments.value() ?? []; track c.id) {
        <div class="comment" [class.deleted]="c.deleted">
          <div class="meta">
            <strong>{{ c.author?.fullName ?? deletedUser }}</strong>
            <span class="secondary">
              {{ c.createdAt | date: 'yyyy. MM. dd. HH:mm' }}
              @if (c.editedAt && !c.deleted) {
                · <ng-container i18n>szerkesztve</ng-container>
              }
            </span>
            @if (!c.deleted && editing() !== c.id) {
              <span class="spacer"></span>
              @if (c.mine) {
                <button mat-button type="button" (click)="startEdit(c)" i18n>Szerkesztés</button>
              }
              @if (c.mine || canDeleteAny()) {
                <button mat-button type="button" (click)="deleteComment(c)" i18n>Törlés</button>
              }
            }
          </div>
          @if (c.deleted) {
            <p class="secondary" i18n>Törölt hozzászólás.</p>
          } @else if (editing() === c.id) {
            <mat-form-field class="full" subscriptSizing="dynamic">
              <textarea matInput rows="2" [formControl]="editText"></textarea>
            </mat-form-field>
            <div class="actions">
              <button mat-button type="button" (click)="editing.set(null)" i18n>Mégse</button>
              <button mat-flat-button type="button" (click)="saveEdit(c)" [disabled]="busy()" i18n>
                Mentés
              </button>
            </div>
          } @else {
            <p class="body">{{ c.body }}</p>
          }
        </div>
      } @empty {
        <p class="secondary" i18n>Még nincs hozzászólás.</p>
      }
      <mat-form-field class="full" subscriptSizing="dynamic">
        <mat-label i18n>Hozzászólás</mat-label>
        <textarea matInput rows="2" [formControl]="newComment"></textarea>
      </mat-form-field>
      <div class="actions">
        <button
          mat-stroked-button
          type="button"
          (click)="addComment()"
          [disabled]="busy() || newComment.invalid || !newComment.value.trim()"
          i18n
        >
          Küldés
        </button>
      </div>
    </section>
  `,
  styles: `
    :host {
      display: block;
    }
    section {
      margin-top: 16px;
      padding-top: 12px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    h3 {
      display: flex;
      gap: 8px;
      align-items: baseline;
      margin: 0 0 8px;
      font: var(--mat-sys-title-small);
    }
    .item {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .item .done {
      text-decoration: line-through;
      opacity: 0.7;
    }
    .add {
      display: flex;
      gap: 8px;
      align-items: center;
      margin-top: 4px;
      mat-form-field {
        flex: 1;
      }
    }
    .comment {
      padding: 8px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .meta {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .spacer {
      flex: 1;
    }
    .body {
      margin: 4px 0 0;
      white-space: pre-wrap;
    }
    .deleted {
      opacity: 0.7;
    }
    .full {
      width: 100%;
      margin-top: 8px;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 4px;
    }
    .secondary {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
      margin: 0;
    }
  `,
})
export class TaskExtras {
  private readonly api = inject(TasksApi);
  readonly taskId = input.required<string>();
  readonly canManage = input(false);
  /** May delete anyone's comment (tasks.manage on all tasks). */
  readonly canDeleteAny = input(false);
  /** Something was saved, so lists showing counts need a reload. */
  readonly changed = output<void>();

  protected readonly deletedUser = $localize`Törölt felhasználó`;
  protected readonly checklist = rxResource({
    params: () => this.taskId(),
    stream: ({ params }) => this.api.checklist(params),
  });
  protected readonly comments = rxResource({
    params: () => this.taskId(),
    stream: ({ params }) => this.api.comments(params),
  });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly editing = signal<string | null>(null);
  protected readonly newItem = new FormControl('', { nonNullable: true });
  protected readonly newComment = new FormControl('', {
    nonNullable: true,
    validators: Validators.maxLength(4000),
  });
  protected readonly editText = new FormControl('', { nonNullable: true });

  protected doneCount(): number {
    return (this.checklist.value() ?? []).filter((i) => i.isDone).length;
  }

  protected addItem(event?: Event): void {
    event?.preventDefault();
    const text = this.newItem.value.trim();
    if (!text) return;
    this.run(this.api.addItem(this.taskId(), text), (items) => {
      this.checklist.set(items);
      this.newItem.setValue('');
    });
  }

  protected toggle(item: TaskChecklistItem, isDone: boolean): void {
    this.run(this.api.updateItem(this.taskId(), item.id, { isDone }), (items) =>
      this.checklist.set(items),
    );
  }

  protected removeItem(item: TaskChecklistItem): void {
    this.run(this.api.removeItem(this.taskId(), item.id), (items) => this.checklist.set(items));
  }

  protected addComment(): void {
    const body = this.newComment.value.trim();
    if (!body) return;
    this.run(this.api.addComment(this.taskId(), body), (thread) => {
      this.comments.set(thread);
      this.newComment.setValue('');
    });
  }

  protected startEdit(c: TaskComment): void {
    this.editText.setValue(c.body);
    this.editing.set(c.id);
  }

  protected saveEdit(c: TaskComment): void {
    const body = this.editText.value.trim();
    if (!body) return;
    this.run(this.api.editComment(this.taskId(), c.id, body), (thread) => {
      this.comments.set(thread);
      this.editing.set(null);
    });
  }

  protected deleteComment(c: TaskComment): void {
    this.run(this.api.deleteComment(this.taskId(), c.id), (thread) => this.comments.set(thread));
  }

  private run<T>(request: Observable<T>, next: (value: T) => void): void {
    this.busy.set(true);
    this.error.set(null);
    request.subscribe({
      next: (value) => {
        this.busy.set(false);
        next(value);
        this.changed.emit();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(generalErrorMessage(e));
      },
    });
  }
}
