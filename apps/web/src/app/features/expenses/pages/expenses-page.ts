import { DatePipe } from '@angular/common';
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
import {
  EXPENSE_STATUSES,
  PAYMENT_STATUSES,
  type ExpenseStatus,
  type ExpenseSummary,
  type PaymentStatus,
} from '@buildflow/contracts';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { MoneyPipe } from '../../../shared/format/decimal';
import { PageHeader } from '../../../shared/ui/page-header';
import { StatusChip } from '../../../shared/ui/status-chip';
import { ExpensesApi } from '../data-access/expenses.api';
import {
  EXPENSE_STATUS_COLORS,
  EXPENSE_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
} from '../ui/expense-labels';

/** Kiadások: supplier invoices and receipts; drafts first. */
@Component({
  selector: 'bf-expenses-page',
  imports: [
    DatePipe,
    FormsModule,
    MoneyPipe,
    PageHeader,
    RouterLink,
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
      title="Kiadások"
      i18n-subtitle
      subtitle="Szállítói számlák és blokkok: projektre, raktárra vagy rezsire könyvelve."
    >
      <a mat-flat-button *bfHasPermission="'finance.manage'" routerLink="/expenses/new">
        <mat-icon svgIcon="add" />
        <ng-container i18n>Új kiadás</ng-container>
      </a>
    </bf-page-header>

    <div class="toolbar">
      <mat-form-field class="search" subscriptSizing="dynamic">
        <mat-icon matPrefix svgIcon="search" />
        <mat-label i18n>Szállító, bizonylatszám</mat-label>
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
      <mat-form-field class="filter" subscriptSizing="dynamic">
        <mat-label i18n>Fizetés</mat-label>
        <mat-select
          [value]="list.query().filters['paymentStatus'] ?? ''"
          (valueChange)="setFilter('paymentStatus', $event)"
        >
          <mat-option value="" i18n>Mind</mat-option>
          @for (s of paymentStatuses; track s) {
            <mat-option [value]="s">{{ paymentName(s) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </div>

    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    <div class="table-card">
      @if (expenses.isLoading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      <div class="table-scroll">
        <table mat-table [dataSource]="rows()">
          <ng-container matColumnDef="date">
            <th mat-header-cell *matHeaderCellDef i18n>Kelt</th>
            <td mat-cell *matCellDef="let x" class="nowrap">
              <strong>{{ x.documentDate | date: 'yyyy. MM. dd.' }}</strong>
              <div class="secondary">{{ x.expenseNo }}</div>
            </td>
          </ng-container>
          <ng-container matColumnDef="partner">
            <th mat-header-cell *matHeaderCellDef i18n>Szállító</th>
            <td mat-cell *matCellDef="let x">
              {{ x.supplier?.name ?? x.vendorName }}
              @if (x.documentNumber) {
                <div class="secondary">{{ x.documentNumber }}</div>
              }
            </td>
          </ng-container>
          <ng-container matColumnDef="projects">
            <th mat-header-cell *matHeaderCellDef i18n>Projekt</th>
            <td mat-cell *matCellDef="let x">
              @for (p of x.projects; track p.id) {
                <div class="nowrap">{{ p.projectNo }}</div>
              }
            </td>
          </ng-container>
          <ng-container matColumnDef="gross">
            <th mat-header-cell *matHeaderCellDef class="num" i18n>Bruttó</th>
            <td mat-cell *matCellDef="let x" class="num nowrap">
              {{ x.totalGross | bfMoney }}
              <div class="secondary">
                <ng-container i18n>nettó</ng-container> {{ x.totalNet | bfMoney }}
              </div>
            </td>
          </ng-container>
          <ng-container matColumnDef="status">
            <th mat-header-cell *matHeaderCellDef i18n>Állapot</th>
            <td mat-cell *matCellDef="let x">
              <bf-status-chip [name]="statusName(x.status)" [color]="statusColor(x.status)" />
              @if (x.status === 'posted') {
                <div class="secondary" [class.warn]="overdue(x)">
                  {{ paymentName(x.paymentStatus) }}
                  @if (x.paymentStatus !== 'paid' && x.dueDate) {
                    · {{ x.dueDate | date: 'MM. dd.' }}
                  }
                </div>
              }
            </td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="columns"></tr>
          <tr
            mat-row
            *matRowDef="let row; columns: columns"
            class="clickable"
            tabindex="0"
            [class.inactive]="row.status === 'voided'"
            (click)="open(row)"
            (keydown.enter)="open(row)"
          ></tr>
          <tr class="mat-row" *matNoDataRow>
            <td class="empty" [attr.colspan]="columns.length" i18n>Nincs kiadás.</td>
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
    .nowrap {
      white-space: nowrap;
    }
    .num {
      text-align: right;
    }
    .warn {
      color: var(--mat-sys-error);
    }
    tr.inactive {
      opacity: 0.6;
    }
    @media (max-width: 959.98px) {
      .mat-column-projects {
        display: none;
      }
    }
    @media (max-width: 599.98px) {
      .mat-column-status {
        display: none;
      }
    }
  `,
})
export class ExpensesPage {
  private readonly api = inject(ExpensesApi);
  private readonly router = inject(Router);
  protected readonly list = injectUrlListState(['search', 'status', 'paymentStatus']);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly columns = ['date', 'partner', 'projects', 'gross', 'status'];
  protected readonly statuses = EXPENSE_STATUSES;
  protected readonly paymentStatuses = PAYMENT_STATUSES;
  protected readonly statusLabels = EXPENSE_STATUS_LABELS;
  private readonly today = new Date().toLocaleDateString('sv-SE');

  protected readonly expenses = rxResource({
    params: () => this.list.query(),
    stream: ({ params }) => this.api.list(params),
  });
  protected readonly rows = computed(() => this.expenses.value()?.data ?? []);
  protected readonly total = computed(() => this.expenses.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const e = this.expenses.error();
    return e ? generalErrorMessage(e) : null;
  });

  protected statusName(s: ExpenseStatus): string {
    return EXPENSE_STATUS_LABELS[s];
  }

  protected statusColor(s: ExpenseStatus): string {
    return EXPENSE_STATUS_COLORS[s];
  }

  protected paymentName(s: PaymentStatus): string {
    return PAYMENT_STATUS_LABELS[s];
  }

  protected overdue(x: ExpenseSummary): boolean {
    return x.paymentStatus !== 'paid' && !!x.dueDate && x.dueDate < this.today;
  }

  protected setFilter(key: string, value: string): void {
    this.list.update({ filters: { [key]: value } });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected open(x: ExpenseSummary): void {
    void this.router.navigate(['/expenses', x.id]);
  }
}
