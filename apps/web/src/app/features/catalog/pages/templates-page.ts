import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { Router, RouterLink } from '@angular/router';
import type { WorkItemTemplateSummary } from '@buildflow/contracts';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { DecimalPipe } from '../../../shared/format/decimal';
import { PageHeader } from '../../../shared/ui/page-header';
import { CatalogApi } from '../data-access/catalog.api';
import { treeOptions } from '../ui/tree-options';

@Component({
  selector: 'bf-templates-page',
  imports: [
    FormsModule,
    RouterLink,
    DecimalPipe,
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
      title="Normagyűjtemény"
      i18n-subtitle
      subtitle="Munkatételek anyag-, munkaóra- és gépnormákkal, a költségvetések alapja."
    >
      <a
        mat-flat-button
        *bfHasPermission="'cost-estimation.manage-library'"
        routerLink="/norm-library/new"
      >
        <mat-icon svgIcon="add" />
        <ng-container i18n>Új normatétel</ng-container>
      </a>
    </bf-page-header>

    <div class="toolbar">
      <mat-form-field class="search" subscriptSizing="dynamic">
        <mat-icon matPrefix svgIcon="search" />
        <mat-label i18n>Kód vagy megnevezés</mat-label>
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
        <mat-label i18n>Munkakategória</mat-label>
        <mat-select
          [value]="list.query().filters['workCategoryId'] ?? ''"
          (valueChange)="setFilter('workCategoryId', $event)"
        >
          <mat-option value="" i18n>Mind</mat-option>
          @for (o of categoryOptions(); track o.node.id) {
            <mat-option [value]="o.node.id">{{ o.path }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </div>

    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    <div class="table-card">
      @if (templates.isLoading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      <div class="table-scroll">
        <table mat-table [dataSource]="rows()">
          <ng-container matColumnDef="name">
            <th mat-header-cell *matHeaderCellDef i18n>Normatétel</th>
            <td mat-cell *matCellDef="let t">
              <strong>{{ t.code }}</strong> {{ t.name }}
              @if (!t.isActive) {
                <span class="chip muted" i18n>Inaktív</span>
              }
              @if (t.workCategory) {
                <div class="secondary">{{ t.workCategory.code }} {{ t.workCategory.name }}</div>
              }
            </td>
          </ng-container>
          <ng-container matColumnDef="unit">
            <th mat-header-cell *matHeaderCellDef i18n>Egység</th>
            <td mat-cell *matCellDef="let t">{{ t.unitCode }}</td>
          </ng-container>
          <ng-container matColumnDef="materials">
            <th mat-header-cell *matHeaderCellDef class="num" i18n>Anyagok</th>
            <td mat-cell *matCellDef="let t" class="num">{{ t.materialCount }}</td>
          </ng-container>
          <ng-container matColumnDef="hours">
            <th mat-header-cell *matHeaderCellDef class="num" i18n>Munkaóra / egység</th>
            <td mat-cell *matCellDef="let t" class="num">
              {{ t.laborHours | bfDecimal: 0 : true }}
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
            <td class="empty" [attr.colspan]="columns.length" i18n>Nincs normatétel.</td>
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
      width: 260px;
    }
    @media (max-width: 599.98px) {
      .mat-column-materials {
        display: none;
      }
    }
  `,
})
export class TemplatesPage {
  private readonly api = inject(CatalogApi);
  private readonly router = inject(Router);
  protected readonly list = injectUrlListState(['search', 'workCategoryId']);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly columns = ['name', 'unit', 'materials', 'hours'];

  protected readonly categories = rxResource({ stream: () => this.api.workCategories() });
  protected readonly categoryOptions = computed(() =>
    treeOptions(this.categories.value() ?? [], (c) => `${c.code} ${c.name}`),
  );
  protected readonly templates = rxResource({
    params: () => this.list.query(),
    stream: ({ params }) => this.api.templates(params),
  });
  protected readonly rows = computed(() => this.templates.value()?.data ?? []);
  protected readonly total = computed(() => this.templates.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const error = this.templates.error();
    return error ? generalErrorMessage(error) : null;
  });

  protected setFilter(key: string, value: string): void {
    this.list.update({ filters: { [key]: value } });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected open(t: WorkItemTemplateSummary): void {
    void this.router.navigate(['/norm-library', t.id]);
  }
}
