import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import type { DocumentDetail, DocumentLink, DocumentVersion } from '@buildflow/contracts';
import { catchError, of, type Observable } from 'rxjs';
import { applyFieldErrors, generalErrorMessage, problemOf } from '../../../core/api/problem';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { DocumentsApi, saveBlob } from '../data-access/documents.api';
import { ACCEPT, ENTITY_LABELS, entityRoute, fileIcon, fileSize } from './document-format';

export interface DocumentDialogData {
  id: string;
  canManage: boolean;
}

/** One document: details, versions (download any), a new version, links, delete. */
@Component({
  selector: 'bf-document-dialog',
  imports: [
    DatePipe,
    ReactiveFormsModule,
    RouterLink,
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
    <h2 mat-dialog-title>{{ doc.value()?.title ?? '…' }}</h2>
    <mat-dialog-content>
      @if (doc.isLoading() || busy()) {
        <mat-progress-bar mode="indeterminate" />
      }
      @if (error()) {
        <p class="alert" role="alert">{{ error() }}</p>
      }
      @if (doc.value(); as d) {
        @if (data.canManage) {
          <form [formGroup]="form" class="grid" novalidate>
            <mat-form-field class="wide">
              <mat-label i18n>Cím</mat-label>
              <input matInput formControlName="title" />
              @if (form.controls.title.invalid) {
                <mat-error i18n>Kötelező.</mat-error>
              }
            </mat-form-field>
            <mat-form-field>
              <mat-label i18n>Kategória</mat-label>
              <mat-select formControlName="categoryId">
                <mat-option [value]="null" i18n>Nincs</mat-option>
                @for (c of categories(); track c.id) {
                  <mat-option [value]="c.id">{{ c.name }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field class="wide">
              <mat-label i18n>Leírás</mat-label>
              <textarea matInput formControlName="description" rows="2"></textarea>
            </mat-form-field>
          </form>
        } @else {
          <p class="secondary">
            {{ d.category?.name ?? '' }}
            @if (d.description) {
              · {{ d.description }}
            }
          </p>
        }

        <h3 i18n>Változatok</h3>
        @for (v of d.versions; track v.versionId) {
          <div class="row">
            <mat-icon [svgIcon]="icon(v.mimeType)" />
            <div class="grow">
              <strong>{{ v.versionNo }}.</strong> {{ v.fileName }}
              <div class="secondary">
                {{ size(v.sizeBytes) }} · {{ v.uploadedAt | date: 'yyyy. MM. dd. HH:mm' }}
                @if (v.uploadedBy) {
                  · {{ v.uploadedBy.fullName }}
                }
                @if (v.comment) {
                  · {{ v.comment }}
                }
              </div>
            </div>
            <button
              mat-icon-button
              type="button"
              (click)="download(d, v)"
              i18n-aria-label
              aria-label="Letöltés"
            >
              <mat-icon svgIcon="download" />
            </button>
          </div>
        }
        @if (data.canManage) {
          <div class="new-version">
            <mat-form-field subscriptSizing="dynamic">
              <mat-label i18n>Megjegyzés az új változathoz</mat-label>
              <input matInput [formControl]="comment" />
            </mat-form-field>
            <input #picker type="file" hidden [accept]="accept" (change)="newVersion(d, picker)" />
            <button mat-stroked-button type="button" (click)="picker.click()" [disabled]="busy()">
              <mat-icon svgIcon="upload_file" />
              <ng-container i18n>Új változat</ng-container>
            </button>
          </div>
        }

        <h3 i18n>Kapcsolódik</h3>
        @for (l of d.links; track l.entityType + l.entityId) {
          <div class="row">
            <span class="secondary type">{{ entityLabels[l.entityType] }}</span>
            <span class="grow">
              @if (route(l); as r) {
                <a [routerLink]="r" mat-dialog-close>{{ l.label }}</a>
              } @else {
                {{ l.label }}
              }
            </span>
            @if (data.canManage) {
              <button
                mat-icon-button
                type="button"
                (click)="unlink(d, l)"
                i18n-aria-label
                aria-label="Kapcsolat törlése"
              >
                <mat-icon svgIcon="close" />
              </button>
            }
          </div>
        } @empty {
          <p class="secondary" i18n>Céges dokumentum, nem kapcsolódik semmihez.</p>
        }
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      @if (data.canManage && doc.value(); as d) {
        @if (confirmDelete()) {
          <span class="warn" i18n>Biztosan törlöd?</span>
          <button mat-button type="button" class="danger" (click)="remove(d)" i18n>
            Igen, törlés
          </button>
        } @else {
          <button mat-button type="button" class="danger" (click)="confirmDelete.set(true)" i18n>
            Törlés
          </button>
        }
        <span class="spacer"></span>
      }
      <button mat-button type="button" (click)="close()" i18n>Bezárás</button>
      @if (data.canManage) {
        <button mat-flat-button type="button" (click)="save()" [disabled]="busy()" i18n>
          Mentés
        </button>
      }
    </mat-dialog-actions>
  `,
  styles: [
    DIALOG_STYLES,
    `
      .grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0 12px;
      }
      .wide {
        grid-column: 1 / -1;
      }
      .grid mat-form-field {
        margin-bottom: 8px;
      }
      h3 {
        margin: 16px 0 4px;
        font: var(--mat-sys-title-small);
      }
      .row {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 6px 0;
        border-bottom: 1px solid var(--mat-sys-outline-variant);
      }
      .grow {
        flex: 1;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .type {
        width: 96px;
        flex: none;
      }
      .new-version {
        display: flex;
        gap: 8px;
        align-items: center;
        margin-top: 8px;
        mat-form-field {
          flex: 1;
        }
      }
      .secondary {
        color: var(--mat-sys-on-surface-variant);
        font: var(--mat-sys-body-small);
      }
      .spacer {
        flex: 1;
      }
      .danger,
      .warn {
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
export class DocumentDialog {
  protected readonly data = inject<DocumentDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(DocumentsApi);
  private readonly ref = inject<MatDialogRef<DocumentDialog, boolean>>(MatDialogRef);
  protected readonly accept = ACCEPT;
  protected readonly entityLabels = ENTITY_LABELS;
  protected readonly categories = toSignal(this.api.categories().pipe(catchError(() => of([]))), {
    initialValue: [],
  });

  protected readonly doc = rxResource({ stream: () => this.api.get(this.data.id) });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly confirmDelete = signal(false);
  /** Something changed: the caller reloads its list. */
  private changed = false;

  protected readonly form = new FormGroup({
    title: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    categoryId: new FormControl<string | null>(null),
    description: new FormControl('', { nonNullable: true, validators: Validators.maxLength(2000) }),
  });
  protected readonly comment = new FormControl('', { nonNullable: true });

  constructor() {
    this.ref.disableClose = true;
    this.ref.backdropClick().subscribe(() => this.close());
    this.ref.keydownEvents().subscribe((e) => {
      if (e.key === 'Escape') this.close();
    });
    // Fill the form once, when the document first arrives.
    let filled = false;
    effect(() => {
      const d = this.doc.value();
      if (!d || filled) return;
      filled = true;
      this.form.reset({
        title: d.title,
        categoryId: d.category?.id ?? null,
        description: d.description ?? '',
      });
    });
  }

  protected icon(mime: string): string {
    return fileIcon(mime);
  }

  protected size(bytes: number): string {
    return fileSize(bytes);
  }

  protected route(l: DocumentLink): string[] | null {
    return entityRoute(l.entityType, l.entityId);
  }

  protected download(d: DocumentDetail, v: DocumentVersion): void {
    this.run(this.api.download(d.id, v.versionId), (blob) => saveBlob(blob, v.fileName), false);
  }

  protected newVersion(d: DocumentDetail, picker: HTMLInputElement): void {
    const file = picker.files?.[0];
    picker.value = '';
    if (!file) return;
    this.run(this.api.newVersion(d.id, file, this.comment.value.trim()), (updated) => {
      this.doc.set(updated);
      this.comment.setValue('');
    });
  }

  protected save(): void {
    const d = this.doc.value();
    if (!d) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    this.run(
      this.api.update(d.id, {
        title: v.title.trim(),
        categoryId: v.categoryId,
        description: v.description.trim() || null,
        version: d.version,
      }),
      () => this.ref.close(true),
    );
  }

  protected unlink(d: DocumentDetail, l: DocumentLink): void {
    this.run(this.api.unlink(d.id, l.entityType, l.entityId), (updated) => this.doc.set(updated));
  }

  protected remove(d: DocumentDetail): void {
    this.run(this.api.remove(d.id), () => this.ref.close(true));
  }

  protected close(): void {
    this.ref.close(this.changed);
  }

  private run<T>(request: Observable<T>, next: (value: T) => void, changes = true): void {
    this.busy.set(true);
    this.error.set(null);
    request.subscribe({
      next: (value) => {
        this.busy.set(false);
        if (changes) this.changed = true;
        next(value);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        const problem = problemOf(e);
        const unmatched = applyFieldErrors(this.form, problem);
        this.error.set(
          unmatched.length > 0 ? unmatched.join(' ') : (problem?.detail ?? generalErrorMessage(e)),
        );
      },
    });
  }
}
