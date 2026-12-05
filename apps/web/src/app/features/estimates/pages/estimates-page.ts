import { DatePipe } from '@angular/common';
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
import {
  ESTIMATE_STATUSES,
  hasPermission,
  type CostEstimate,
  type CostEstimateSummary,
  type EstimateStatus,
} from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { MoneyPipe } from '../../../shared/format/decimal';
import { PageHeader } from '../../../shared/ui/page-header';
import { StatusChip } from '../../../shared/ui/status-chip';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { EstimatesApi } from '../data-access/estimates.api';
import { ESTIMATE_STATUS_COLORS, ESTIMATE_STATUS_LABELS } from '../ui/estimate-labels';
import { NewEstimateDialog, type NewEstimateData } from '../ui/new-estimate-dialog';

@Component({
  selector: 'bf-estimates-page',
  imports: [
    DatePipe,
    FormsModule,
    MoneyPipe,
    PageHeader,
    StatusChip,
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
      title="Költségvetések"
      i18n-subtitle
      subtitle="Részletes költségbecslés normákkal, rezsivel és nyereséggel."
    >
      <button mat-flat-button *bfHasPermission="'cost-estimation.create'" (click)="create()">
        <mat-icon svgIcon="add" />
        <ng-container i18n>Új költségvetés</ng-container>
      </button>
    </bf-page-header>

    <div class="toolbar">
      <mat-form-field class="search" subscriptSizing="dynamic">
        <mat-icon matPrefix svgIcon="search" />
        <mat-label i18n>Szám, megnevezés, ügyfél</mat-label>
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
        <mat-label i18n>Állapot</mat-label>
        <mat-select
          [value]="list.query().filters['status'] ?? ''"
          (valueChange)="setFilter('status', $event)"
        >
          <mat-option value="" i18n>Mind</mat-option>
          @for (s of statuses; track s) {
            <mat-option [value]="s">{{ statusLabels[s] }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </div>

    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    <div class="table-card">
      @if (estimates.isLoading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      <div class="table-scroll">
        <table mat-table [dataSource]="rows()">
          <ng-container matColumnDef="name">
            <th mat-header-cell *matHeaderCellDef i18n>Költségvetés</th>
            <td mat-cell *matCellDef="let e">
              <strong>{{ e.name }}</strong>
              <div class="secondary">{{ e.estimateNo }} · {{ e.revisionNo }}. változat</div>
            </td>
          </ng-container>
          <ng-container matColumnDef="customer">
            <th mat-header-cell *matHeaderCellDef i18n>Ügyfél, projekt</th>
            <td mat-cell *matCellDef="let e">
              {{ e.customer?.name ?? '–' }}
              @if (e.project) {
                <div class="secondary">{{ e.project.projectNo }} {{ e.project.name }}</div>
              }
            </td>
          </ng-container>
          <ng-container matColumnDef="status">
            <th mat-header-cell *matHeaderCellDef i18n>Állapot</th>
            <td mat-cell *matCellDef="let e">
              <bf-status-chip [name]="statusName(e.status)" [color]="statusColor(e.status)" />
            </td>
          </ng-container>
          <ng-container matColumnDef="cost">
            <th mat-header-cell *matHeaderCellDef class="num" i18n>Önköltség</th>
            <td mat-cell *matCellDef="let e" class="num">
              {{ e.totalCost | bfMoney: e.currency }}
            </td>
          </ng-container>
          <ng-container matColumnDef="net">
            <th mat-header-cell *matHeaderCellDef class="num" i18n>Nettó ár</th>
            <td mat-cell *matCellDef="let e" class="num nowrap">
              <strong>{{ e.netPrice | bfMoney: e.currency }}</strong>
            </td>
          </ng-container>
          <ng-container matColumnDef="updated">
            <th mat-header-cell *matHeaderCellDef i18n>Módosítva</th>
            <td mat-cell *matCellDef="let e" class="nowrap">
              {{ e.updatedAt | date: 'yyyy. MM. dd.' }}
            </td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="columns()"></tr>
          <tr
            mat-row
            *matRowDef="let row; columns: columns()"
            class="clickable"
            tabindex="0"
            (click)="open(row)"
            (keydown.enter)="open(row)"
          ></tr>
          <tr class="mat-row" *matNoDataRow>
            <td class="empty" [attr.colspan]="columns().length" i18n>
              Nincs a szűrésnek megfelelő költségvetés.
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
      width: 200px;
    }
    @media (max-width: 599.98px) {
      .mat-column-customer,
      .mat-column-cost,
      .mat-column-updated {
        display: none;
      }
    }
  `,
})
export class EstimatesPage {
  private readonly api = inject(EstimatesApi);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  protected readonly list = injectUrlListState(['search', 'status']);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly statuses = ESTIMATE_STATUSES;
  protected readonly statusLabels = ESTIMATE_STATUS_LABELS;
  protected readonly columns = computed(() =>
    hasPermission(this.grants(), 'cost-estimation.view-internal')
      ? ['name', 'customer', 'status', 'cost', 'net', 'updated']
      : ['name', 'customer', 'status', 'net', 'updated'],
  );

  protected readonly estimates = rxResource({
    params: () => this.list.query(),
    stream: ({ params }) => this.api.list(params),
  });
  protected readonly rows = computed(() => this.estimates.value()?.data ?? []);
  protected readonly total = computed(() => this.estimates.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const error = this.estimates.error();
    return error ? generalErrorMessage(error) : null;
  });

  protected statusName(s: EstimateStatus): string {
    return ESTIMATE_STATUS_LABELS[s];
  }

  protected statusColor(s: EstimateStatus): string {
    return ESTIMATE_STATUS_COLORS[s];
  }

  protected setFilter(key: string, value: string): void {
    this.list.update({ filters: { [key]: value } });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected open(e: CostEstimateSummary): void {
    void this.router.navigate(['/estimates', e.id]);
  }

  protected create(): void {
    this.dialog
      .open<NewEstimateDialog, NewEstimateData, CostEstimate>(NewEstimateDialog, {
        data: {},
        width: '520px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) void this.router.navigate(['/estimates', saved.id]);
      });
  }
}
