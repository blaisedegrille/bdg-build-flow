import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import type { DocumentEntityType } from '@buildflow/contracts';
import { catchError, concatMap, from, of, tap, toArray } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { DocumentsApi } from '../data-access/documents.api';
import { fileIcon, fileSize } from './document-format';

export interface UploadDialogData {
  files: File[];
  entityType?: DocumentEntityType;
  entityId?: string;
}

/** Uploads one or more chosen files with a category (and a title for a single file). */
@Component({
  selector: 'bf-upload-dialog',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title i18n>Feltöltés</h2>
    <mat-dialog-content>
      @if (errors().length > 0) {
        <div class="alert" role="alert">
          @for (e of errors(); track $index) {
            <div>{{ e }}</div>
          }
        </div>
      }
      <ul class="files">
        @for (f of data.files; track $index) {
          <li>
            <mat-icon [svgIcon]="icon(f)" />
            <span class="name">{{ f.name }}</span>
            <span class="secondary">{{ size(f) }}</span>
          </li>
        }
      </ul>
      @if (data.files.length === 1) {
        <mat-form-field class="full">
          <mat-label i18n>Cím (alapértelmezés: a fájlnév)</mat-label>
          <input matInput [formControl]="title" />
        </mat-form-field>
      }
      <mat-form-field class="full">
        <mat-label i18n>Kategória</mat-label>
        <mat-select [formControl]="categoryId">
          <mat-option [value]="null" i18n>Nincs</mat-option>
          @for (c of categories(); track c.id) {
            <mat-option [value]="c.id">{{ c.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @if (busy()) {
        <mat-progress-bar mode="determinate" [value]="progress()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      @if (uploaded() === null) {
        <button mat-button type="button" mat-dialog-close [disabled]="busy()" i18n>Mégse</button>
        <button mat-flat-button type="button" (click)="upload()" [disabled]="busy()" i18n>
          Feltöltés
        </button>
      } @else {
        <!-- Some files failed: the others are already up. -->
        <button mat-flat-button type="button" (click)="close()" i18n>Bezárás</button>
      }
    </mat-dialog-actions>
  `,
  styles: [
    DIALOG_STYLES,
    `
      .files {
        list-style: none;
        margin: 0 0 12px;
        padding: 0;
        li {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 4px 0;
        }
      }
      .name {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .secondary {
        color: var(--mat-sys-on-surface-variant);
        font: var(--mat-sys-body-small);
      }
      .full {
        width: 100%;
      }
    `,
  ],
})
export class UploadDialog {
  protected readonly data = inject<UploadDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(DocumentsApi);
  private readonly ref = inject<MatDialogRef<UploadDialog, number>>(MatDialogRef);

  protected readonly categories = toSignal(this.api.categories().pipe(catchError(() => of([]))), {
    initialValue: [],
  });
  protected readonly title = new FormControl('', { nonNullable: true });
  protected readonly categoryId = new FormControl<string | null>(null);
  protected readonly busy = signal(false);
  private readonly done = signal(0);
  protected readonly progress = computed(() => (this.done() / this.data.files.length) * 100);
  protected readonly errors = signal<string[]>([]);
  /** Set when an upload round finished with errors. */
  protected readonly uploaded = signal<number | null>(null);

  constructor() {
    // Photos go to the photo category by default.
    if (this.data.files.every((f) => f.type.startsWith('image/'))) {
      this.api
        .categories()
        .pipe(catchError(() => of([])))
        .subscribe((list) => {
          const photos = list.find((c) => /fot/i.test(c.name));
          if (photos && this.categoryId.value === null) this.categoryId.setValue(photos.id);
        });
    }
  }

  protected icon(f: File): string {
    return fileIcon(f.type);
  }

  protected size(f: File): string {
    return fileSize(f.size);
  }

  /** Uploads one at a time; failed files are listed, the rest still go up. */
  protected upload(): void {
    this.busy.set(true);
    this.errors.set([]);
    this.done.set(0);
    const single = this.data.files.length === 1;
    from(this.data.files)
      .pipe(
        concatMap((file) =>
          this.api
            .upload(file, {
              title: single ? this.title.value.trim() || undefined : undefined,
              categoryId: this.categoryId.value ?? undefined,
              entityType: this.data.entityType,
              entityId: this.data.entityId,
            })
            .pipe(
              catchError((e: unknown) => {
                this.errors.update((list) => [...list, `${file.name}: ${generalErrorMessage(e)}`]);
                return of(null);
              }),
              tap(() => this.done.update((n) => n + 1)),
            ),
        ),
        toArray(),
      )
      .subscribe((results) => {
        this.busy.set(false);
        const uploaded = results.filter(Boolean).length;
        if (this.errors().length === 0) this.ref.close(uploaded);
        else this.uploaded.set(uploaded);
      });
  }

  protected close(): void {
    this.ref.close(this.uploaded() ?? 0);
  }
}
