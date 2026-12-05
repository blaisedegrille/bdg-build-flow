import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { Store } from '@ngrx/store';
import { hasPermission, type DocumentSummary } from '@buildflow/contracts';
import { catchError, of } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { PageHeader } from '../../../shared/ui/page-header';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { DocumentsApi } from '../data-access/documents.api';
import { DocumentDialog, type DocumentDialogData } from '../ui/document-dialog';
import { ACCEPT, ENTITY_LABELS, fileSize } from '../ui/document-format';
import { DocumentThumb } from '../ui/document-thumb';
import { UploadDialog, type UploadDialogData } from '../ui/upload-dialog';

/** Dokumentumok: every document the user may see, with filters. */
@Component({
  selector: 'bf-documents-page',
  imports: [
    DatePipe,
    FormsModule,
    PageHeader,
    DocumentThumb,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatPaginatorModule,
    MatProgressBarModule,
    MatSelectModule,
    MatTableModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bf-page-header
      i18n-title
      title="Dokumentumok"
      i18n-subtitle
      subtitle="Szerződések, tervek, fotók és bizonylatok egy helyen."
    >
      @if (canManageAll()) {
        <input #files type="file" hidden multiple [accept]="accept" (change)="picked(files)" />
        <button mat-flat-button (click)="files.click()">
          <mat-icon svgIcon="upload_file" />
          <ng-container i18n>Céges dokumentum</ng-container>
        </button>
      }
    </bf-page-header>

    <div class="toolbar">
      <mat-form-field class="search" subscriptSizing="dynamic">
        <mat-icon matPrefix svgIcon="search" />
        <mat-label i18n>Cím vagy fájlnév</mat-label>
        <input
          matInput
          type="search"
          [ngModel]="list.query().filters['search'] ?? ''"
          (keyup.enter)="setFilter('search', searchInput.value.trim())"
          (search)="setFilter('search', searchInput.value.trim())"
          #searchInput
        />
      </mat-form-field>
      <mat-form-field class="filter" subscriptSizing="dynamic">
        <mat-label i18n>Kategória</mat-label>
        <mat-select
          [value]="list.query().filters['categoryId'] ?? ''"
          (valueChange)="setFilter('categoryId', $event)"
        >
          <mat-option value="" i18n>Mind</mat-option>
          @for (c of categories(); track c.id) {
            <mat-option [value]="c.id">{{ c.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field class="filter" subscriptSizing="dynamic">
        <mat-label i18n>Típus</mat-label>
        <mat-select
          [value]="list.query().filters['kind'] ?? ''"
          (valueChange)="setFilter('kind', $event)"
        >
          <mat-option value="" i18n>Mind</mat-option>
          <mat-option value="image" i18n>Kép</mat-option>
          <mat-option value="pdf">PDF</mat-option>
          <mat-option value="office" i18n>Word, Excel</mat-option>
        </mat-select>
      </mat-form-field>
    </div>

    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    <div class="table-card">
      @if (docs.isLoading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      <div class="table-scroll">
        <table mat-table [dataSource]="rows()">
          <ng-container matColumnDef="title">
            <th mat-header-cell *matHeaderCellDef i18n>Dokumentum</th>
            <td mat-cell *matCellDef="let d">
              <div class="title-cell">
                <bf-document-thumb [documentId]="d.id" [mimeType]="d.current.mimeType" />
                <div class="min0">
                  <strong>{{ d.title }}</strong>
                  <div class="secondary ellipsis">
                    {{ d.current.fileName }} · {{ size(d.current.sizeBytes) }}
                  </div>
                </div>
              </div>
            </td>
          </ng-container>
          <ng-container matColumnDef="links">
            <th mat-header-cell *matHeaderCellDef i18n>Kapcsolódik</th>
            <td mat-cell *matCellDef="let d">
              @for (l of linksOf(d); track l.entityType + l.entityId) {
                <div>
                  <span class="secondary">{{ entityLabels[l.entityType] }}:</span> {{ l.label }}
                </div>
              } @empty {
                <span class="secondary" i18n>Céges</span>
              }
            </td>
          </ng-container>
          <ng-container matColumnDef="category">
            <th mat-header-cell *matHeaderCellDef i18n>Kategória</th>
            <td mat-cell *matCellDef="let d">{{ d.category?.name ?? '–' }}</td>
          </ng-container>
          <ng-container matColumnDef="updated">
            <th mat-header-cell *matHeaderCellDef i18n>Módosítva</th>
            <td mat-cell *matCellDef="let d" class="nowrap">
              {{ d.updatedAt | date: 'yyyy. MM. dd.' }}
              @if (d.versionCount > 1) {
                <div class="secondary" i18n>{{ d.versionCount }}. változat</div>
              }
            </td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="columns"></tr>
          <tr
            mat-row
            *matRowDef="let row; columns: columns"
            class="clickable"
            tabindex="0"
            (click)="open(row)"
            (keydown.enter)="open(row)"
          ></tr>
          <tr class="mat-row" *matNoDataRow>
            <td class="empty" [attr.colspan]="columns.length" i18n>Nincs dokumentum.</td>
          </tr>
        </table>
      </div>
      <mat-paginator
        [length]="total()"
        [pageIndex]="list.query().page - 1"
        [pageSize]="list.query().pageSize"
        [pageSizeOptions]="pageSizes"
        (page)="onPage($event)"
      />
    </div>
  `,
  styleUrl: '../../../shared/ui/list-page.scss',
  styles: `
    .filter {
      width: 180px;
    }
    .title-cell {
      display: flex;
      gap: 12px;
      align-items: center;
      min-width: 220px;
    }
    .min0 {
      min-width: 0;
    }
    .ellipsis {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 320px;
    }
    .nowrap {
      white-space: nowrap;
    }
    @media (max-width: 959.98px) {
      .mat-column-category {
        display: none;
      }
    }
    @media (max-width: 599.98px) {
      .mat-column-links,
      .mat-column-updated {
        display: none;
      }
    }
  `,
})
export class DocumentsPage {
  private readonly api = inject(DocumentsApi);
  private readonly dialog = inject(MatDialog);
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  protected readonly list = injectUrlListState(['search', 'categoryId', 'kind']);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly columns = ['title', 'links', 'category', 'updated'];
  protected readonly accept = ACCEPT;
  protected readonly entityLabels = ENTITY_LABELS;
  protected readonly canManage = computed(() => hasPermission(this.grants(), 'documents.manage'));
  protected readonly canManageAll = computed(() => this.grants()['documents.manage'] === 'all');
  protected readonly categories = toSignal(this.api.categories().pipe(catchError(() => of([]))), {
    initialValue: [],
  });

  protected readonly docs = rxResource({
    params: () => this.list.query(),
    stream: ({ params }) => this.api.list(params),
  });
  protected readonly rows = computed(() => this.docs.value()?.data ?? []);
  protected readonly total = computed(() => this.docs.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const e = this.docs.error();
    return e ? generalErrorMessage(e) : null;
  });

  protected linksOf(d: DocumentSummary) {
    return d.links;
  }

  protected size(bytes: number): string {
    return fileSize(bytes);
  }

  protected setFilter(key: string, value: string): void {
    this.list.update({ filters: { [key]: value } });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected picked(input: HTMLInputElement): void {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length === 0) return;
    this.dialog
      .open<UploadDialog, UploadDialogData, number>(UploadDialog, {
        data: { files },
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
