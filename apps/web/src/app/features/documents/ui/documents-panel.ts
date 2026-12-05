import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Store } from '@ngrx/store';
import { hasPermission, type DocumentEntityType, type DocumentSummary } from '@buildflow/contracts';
import { generalErrorMessage } from '../../../core/api/problem';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { DocumentsApi } from '../data-access/documents.api';
import { DocumentDialog, type DocumentDialogData } from './document-dialog';
import { ACCEPT, fileSize } from './document-format';
import { DocumentThumb } from './document-thumb';
import { UploadDialog, type UploadDialogData } from './upload-dialog';

/** The documents of one project, task, equipment…; upload (also photos from the camera). */
@Component({
  selector: 'bf-documents-panel',
  imports: [DatePipe, DocumentThumb, MatButtonModule, MatIconModule, MatProgressBarModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!canRead()) {
      <p class="secondary" i18n>Nincs jogosultságod a dokumentumokhoz.</p>
    } @else {
      @if (canManage()) {
        <div class="actions">
          <input #files type="file" hidden multiple [accept]="accept" (change)="picked(files)" />
          <input
            #camera
            type="file"
            hidden
            accept="image/*"
            capture="environment"
            (change)="picked(camera)"
          />
          <button mat-flat-button type="button" (click)="files.click()">
            <mat-icon svgIcon="upload_file" />
            <ng-container i18n>Feltöltés</ng-container>
          </button>
          <button mat-stroked-button type="button" class="camera" (click)="camera.click()">
            <mat-icon svgIcon="image" />
            <ng-container i18n>Fotó</ng-container>
          </button>
        </div>
      }
      @if (docs.isLoading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      @if (error()) {
        <p class="alert" role="alert">{{ error() }}</p>
      }
      <div class="list">
        @for (d of rows(); track d.id) {
          <button type="button" class="doc" (click)="open(d)">
            <bf-document-thumb [documentId]="d.id" [mimeType]="d.current.mimeType" />
            <span class="text">
              <strong>{{ d.title }}</strong>
              <span class="secondary">
                {{ d.category?.name ?? '' }}
                @if (d.category) {
                  ·
                }
                {{ size(d.current.sizeBytes) }} · {{ d.updatedAt | date: 'yyyy. MM. dd.' }}
                @if (d.versionCount > 1) {
                  · <ng-container i18n>{{ d.versionCount }}. változat</ng-container>
                }
              </span>
            </span>
          </button>
        } @empty {
          @if (!docs.isLoading()) {
            <p class="secondary" i18n>Még nincs dokumentum.</p>
          }
        }
      </div>
      @if (total() > rows().length) {
        <p class="secondary" i18n>Az első {{ rows().length }} látszik a(z) {{ total() }} közül.</p>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .actions {
      display: flex;
      gap: 8px;
      margin-bottom: 12px;
    }
    .list {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: 8px;
    }
    .doc {
      display: flex;
      gap: 12px;
      align-items: center;
      padding: 8px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 10px;
      background: var(--mat-sys-surface);
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
      min-width: 0;
    }
    .doc:hover,
    .doc:focus-visible {
      border-color: var(--mat-sys-primary);
    }
    .text {
      display: flex;
      flex-direction: column;
      min-width: 0;
      strong {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    }
    .secondary {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    /* The camera button matters on phones. */
    @media (min-width: 960px) {
      .camera {
        display: none;
      }
    }
  `,
})
export class DocumentsPanel {
  private readonly api = inject(DocumentsApi);
  private readonly dialog = inject(MatDialog);
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  readonly entityType = input.required<DocumentEntityType>();
  readonly entityId = input.required<string>();

  protected readonly accept = ACCEPT;
  protected readonly canRead = computed(() => hasPermission(this.grants(), 'documents.read'));
  protected readonly canManage = computed(() => hasPermission(this.grants(), 'documents.manage'));
  protected readonly docs = rxResource({
    params: () =>
      this.canRead()
        ? {
            page: 1,
            pageSize: 100,
            filters: { entityType: this.entityType(), entityId: this.entityId() },
          }
        : undefined,
    stream: ({ params }) => this.api.list(params),
  });
  protected readonly rows = computed<DocumentSummary[]>(() => this.docs.value()?.data ?? []);
  protected readonly total = computed(() => this.docs.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const e = this.docs.error();
    return e ? generalErrorMessage(e) : null;
  });

  protected size(bytes: number): string {
    return fileSize(bytes);
  }

  protected picked(input: HTMLInputElement): void {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length === 0) return;
    this.dialog
      .open<UploadDialog, UploadDialogData, number>(UploadDialog, {
        data: { files, entityType: this.entityType(), entityId: this.entityId() },
        width: '520px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .subscribe((uploaded) => {
        if (uploaded) this.docs.reload();
      });
  }

  protected open(d: DocumentSummary): void {
    this.dialog
      .open<DocumentDialog, DocumentDialogData, boolean>(DocumentDialog, {
        data: { id: d.id, canManage: this.canManage() },
        width: '680px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .subscribe((changed) => {
        if (changed) this.docs.reload();
      });
  }
}
