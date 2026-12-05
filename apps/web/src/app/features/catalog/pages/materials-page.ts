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
import type { Material, MaterialSummary } from '@buildflow/contracts';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { MoneyPipe } from '../../../shared/format/decimal';
import { PageHeader } from '../../../shared/ui/page-header';
import { CatalogApi } from '../data-access/catalog.api';
import { MaterialCategoriesDialog } from '../ui/material-categories-dialog';
import { MaterialDialog } from '../ui/material-dialog';
import { treeOptions } from '../ui/tree-options';

@Component({
  selector: 'bf-materials-page',
  imports: [
    FormsModule,
    MoneyPipe,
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
      title="Anyagok"
      i18n-subtitle
      subtitle="Anyagkatalógus beszerzési és eladási árakkal, szállítókkal."
    >
      <button
        mat-stroked-button
        *bfHasPermission="'inventory.manage'"
        (click)="manageCategories()"
        i18n
      >
        Kategóriák
      </button>
      <button mat-flat-button *bfHasPermission="'inventory.manage'" (click)="create()">
        <mat-icon svgIcon="add" />
        <ng-container i18n>Új anyag</ng-container>
      </button>
    </bf-page-header>

    <div class="toolbar">
      <mat-form-field class="search" subscriptSizing="dynamic">
        <mat-icon matPrefix svgIcon="search" />
        <mat-label i18n>Megnevezés vagy cikkszám</mat-label>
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
          @for (o of categoryOptions(); track o.node.id) {
            <mat-option [value]="o.node.id">{{ o.path }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field class="filter" subscriptSizing="dynamic">
        <mat-label i18n>Állapot</mat-label>
        <mat-select
          [value]="list.query().filters['active'] ?? 'true'"
          (valueChange)="setFilter('active', $event)"
        >
          <mat-option value="true" i18n>Aktív</mat-option>
          <mat-option value="false" i18n>Inaktív</mat-option>
          <mat-option value="all" i18n>Mind</mat-option>
        </mat-select>
      </mat-form-field>
    </div>

    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    <div class="table-card">
      @if (materials.isLoading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      <div class="table-scroll">
        <table mat-table [dataSource]="rows()">
          <ng-container matColumnDef="name">
            <th mat-header-cell *matHeaderCellDef i18n>Anyag</th>
            <td mat-cell *matCellDef="let m">
              <strong>{{ m.name }}</strong>
              @if (!m.isActive) {
                <span class="chip muted" i18n>Inaktív</span>
              }
              <div class="secondary">{{ m.sku }}</div>
            </td>
          </ng-container>
          <ng-container matColumnDef="category">
            <th mat-header-cell *matHeaderCellDef i18n>Kategória</th>
            <td mat-cell *matCellDef="let m">{{ m.category?.name }}</td>
          </ng-container>
          <ng-container matColumnDef="supplier">
            <th mat-header-cell *matHeaderCellDef i18n>Szállító</th>
            <td mat-cell *matCellDef="let m">{{ m.defaultSupplier?.name }}</td>
          </ng-container>
          <ng-container matColumnDef="purchase">
            <th mat-header-cell *matHeaderCellDef class="num" i18n>Beszerzési ár</th>
            <td mat-cell *matCellDef="let m" class="num">
              @if (m.currentPurchasePrice) {
                {{ m.currentPurchasePrice | bfMoney: m.currency }}
                <span class="secondary">/ {{ m.unitCode }}</span>
              }
            </td>
          </ng-container>
          <ng-container matColumnDef="selling">
            <th mat-header-cell *matHeaderCellDef class="num" i18n>Eladási ár</th>
            <td mat-cell *matCellDef="let m" class="num">
              @if (m.defaultSellingPrice) {
                {{ m.defaultSellingPrice | bfMoney: m.currency }}
              }
            </td>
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
            <td class="empty" [attr.colspan]="columns.length" i18n>
              Nincs a szűrésnek megfelelő anyag.
            </td>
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
      width: 220px;
    }
    @media (max-width: 959.98px) {
      .mat-column-supplier,
      .mat-column-category {
        display: none;
      }
    }
    @media (max-width: 599.98px) {
      .mat-column-selling {
        display: none;
      }
    }
  `,
})
export class MaterialsPage {
  private readonly api = inject(CatalogApi);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  protected readonly list = injectUrlListState(['search', 'categoryId', 'active']);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly columns = ['name', 'category', 'supplier', 'purchase', 'selling'];

  protected readonly categories = rxResource({ stream: () => this.api.materialCategories() });
  protected readonly categoryOptions = computed(() => treeOptions(this.categories.value() ?? []));
  protected readonly materials = rxResource({
    params: () => {
      const q = this.list.query();
      // Active materials by default; "all" drops the filter.
      const active = q.filters['active'] ?? 'true';
      const filters = { ...q.filters, active: active === 'all' ? '' : active };
      return { ...q, filters };
    },
    stream: ({ params }) => this.api.materials(params),
  });
  protected readonly rows = computed(() => this.materials.value()?.data ?? []);
  protected readonly total = computed(() => this.materials.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const error = this.materials.error() ?? this.categories.error();
    return error ? generalErrorMessage(error) : null;
  });

  protected setFilter(key: string, value: string): void {
    this.list.update({ filters: { [key]: value } });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected open(m: MaterialSummary): void {
    void this.router.navigate(['/materials', m.id]);
  }

  protected manageCategories(): void {
    this.dialog
      .open(MaterialCategoriesDialog, { width: '560px', maxWidth: '95vw' })
      .afterClosed()
      .subscribe((changed) => {
        if (changed) {
          this.categories.reload();
          this.materials.reload();
        }
      });
  }

  protected create(): void {
    this.dialog
      .open<MaterialDialog, null, Material>(MaterialDialog, {
        data: null,
        width: '640px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) void this.router.navigate(['/materials', saved.id]);
      });
  }
}
