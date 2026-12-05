import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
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
import { Router } from '@angular/router';
import { SUPPLIER_KINDS, type Supplier, type SupplierSummary } from '@buildflow/contracts';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { PageHeader } from '../../../shared/ui/page-header';
import { CatalogApi } from '../data-access/catalog.api';
import { SUPPLIER_KIND_LABELS } from '../ui/catalog-labels';
import { SupplierDialog } from '../ui/supplier-dialog';

@Component({
  selector: 'bf-suppliers-page',
  imports: [
    FormsModule,
    PageHeader,
    HasPermissionDirective,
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
      title="Szállítók"
      i18n-subtitle
      subtitle="Anyagszállítók, alvállalkozók, gépkölcsönzők és szolgáltatók."
    >
      <button mat-flat-button *bfHasPermission="'suppliers.manage'" (click)="create()">
        <mat-icon svgIcon="add" />
        <ng-container i18n>Új szállító</ng-container>
      </button>
    </bf-page-header>

    <div class="toolbar">
      <mat-form-field class="search" subscriptSizing="dynamic">
        <mat-icon matPrefix svgIcon="search" />
        <mat-label i18n>Név, kapcsolattartó, e-mail</mat-label>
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
        <mat-label i18n>Típus</mat-label>
        <mat-select
          [value]="list.query().filters['kind'] ?? ''"
          (valueChange)="setFilter('kind', $event)"
        >
          <mat-option value="" i18n>Mind</mat-option>
          @for (k of kinds; track k) {
            <mat-option [value]="k">{{ kindLabels[k] }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </div>

    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    <div class="table-card">
      @if (suppliers.isLoading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      <div class="table-scroll">
        <table mat-table [dataSource]="rows()">
          <ng-container matColumnDef="name">
            <th mat-header-cell *matHeaderCellDef i18n>Név</th>
            <td mat-cell *matCellDef="let s">
              <strong>{{ s.name }}</strong>
              @if (!s.isActive) {
                <span class="chip muted" i18n>Inaktív</span>
              }
              <div class="secondary">{{ kindName(s) }}</div>
            </td>
          </ng-container>
          <ng-container matColumnDef="contact">
            <th mat-header-cell *matHeaderCellDef i18n>Kapcsolat</th>
            <td mat-cell *matCellDef="let s">
              {{ s.contactName }}
              <div class="secondary">{{ s.phone }} {{ s.email }}</div>
            </td>
          </ng-container>
          <ng-container matColumnDef="city">
            <th mat-header-cell *matHeaderCellDef i18n>Település</th>
            <td mat-cell *matCellDef="let s">{{ s.city }}</td>
          </ng-container>
          <ng-container matColumnDef="materials">
            <th mat-header-cell *matHeaderCellDef class="num" i18n>Anyagok</th>
            <td mat-cell *matCellDef="let s" class="num">{{ s.materialCount }}</td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="columns"></tr>
          <tr
            mat-row
            *matRowDef="let row; columns: columns"
            class="clickable"
            tabindex="0"
            [class.inactive]="!row.isActive"
            (click)="open(row)"
            (keydown.enter)="open(row)"
          ></tr>
          <tr class="mat-row" *matNoDataRow>
            <td class="empty" [attr.colspan]="columns.length" i18n>Nincs szállító.</td>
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
      width: 200px;
    }
    @media (max-width: 599.98px) {
      .mat-column-city,
      .mat-column-materials {
        display: none;
      }
    }
  `,
})
export class SuppliersPage {
  private readonly api = inject(CatalogApi);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  protected readonly list = injectUrlListState(['search', 'kind']);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly kinds = SUPPLIER_KINDS;
  protected readonly kindLabels = SUPPLIER_KIND_LABELS;
  protected readonly columns = ['name', 'contact', 'city', 'materials'];

  protected readonly suppliers = rxResource({
    params: () => this.list.query(),
    stream: ({ params }) => this.api.suppliers(params),
  });
  protected readonly rows = computed(() => this.suppliers.value()?.data ?? []);
  protected readonly total = computed(() => this.suppliers.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const error = this.suppliers.error();
    return error ? generalErrorMessage(error) : null;
  });

  protected kindName(s: SupplierSummary): string {
    return SUPPLIER_KIND_LABELS[s.kind];
  }

  protected setFilter(key: string, value: string): void {
    this.list.update({ filters: { [key]: value } });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected open(s: SupplierSummary): void {
    void this.router.navigate(['/suppliers', s.id]);
  }

  protected create(): void {
    this.dialog
      .open<SupplierDialog, null, Supplier>(SupplierDialog, {
        data: null,
        width: '640px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) void this.router.navigate(['/suppliers', saved.id]);
      });
  }
}
