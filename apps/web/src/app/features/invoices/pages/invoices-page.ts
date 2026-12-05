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
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTableModule } from '@angular/material/table';
import { Router } from '@angular/router';
import {
  PAYMENT_STATUSES,
  type Invoice,
  type InvoiceKind,
  type InvoiceSummary,
  type PaymentStatus,
} from '@buildflow/contracts';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { MoneyPipe } from '../../../shared/format/decimal';
import { PageHeader } from '../../../shared/ui/page-header';
import { StatusChip } from '../../../shared/ui/status-chip';
import { PAYMENT_STATUS_LABELS } from '../../expenses/ui/expense-labels';
import { InvoicesApi } from '../data-access/invoices.api';
import { InvoiceDialog, type InvoiceDialogData } from '../ui/invoice-dialog';
import { INVOICE_KIND_LABELS } from '../ui/invoice-labels';
import { invoiceState } from '../ui/invoice-state';

/** Számlák: outgoing invoices with what is paid and what is overdue. */
@Component({
  selector: 'bf-invoices-page',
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
    MatSlideToggleModule,
    MatTableModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bf-page-header
      i18n-title
      title="Számlák"
      i18n-subtitle
      subtitle="Kimenő számlák projektenként: kiállítva, befizetve, lejárt."
    >
      <button mat-flat-button *bfHasPermission="'finance.manage'" (click)="create()">
        <mat-icon svgIcon="add" />
        <ng-container i18n>Számla rögzítése</ng-container>
      </button>
    </bf-page-header>

    <div class="toolbar">
      <mat-form-field class="search" subscriptSizing="dynamic">
        <mat-icon matPrefix svgIcon="search" />
        <mat-label i18n>Számlaszám, ügyfél, projekt</mat-label>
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
      <mat-slide-toggle
        [checked]="list.query().filters['overdue'] === 'true'"
        (change)="setFilter('overdue', $event.checked ? 'true' : '')"
        i18n
        >Csak a lejártak</mat-slide-toggle
      >
    </div>

    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    <div class="table-card">
      @if (invoices.isLoading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      <div class="table-scroll">
        <table mat-table [dataSource]="rows()">
          <ng-container matColumnDef="number">
            <th mat-header-cell *matHeaderCellDef i18n>Számla</th>
            <td mat-cell *matCellDef="let i" class="nowrap">
              <strong>{{ i.invoiceNumber }}</strong>
              <div class="secondary">
                {{ kindName(i.kind) }} · {{ i.issueDate | date: 'yyyy. MM. dd.' }}
              </div>
            </td>
          </ng-container>
          <ng-container matColumnDef="customer">
            <th mat-header-cell *matHeaderCellDef i18n>Ügyfél, projekt</th>
            <td mat-cell *matCellDef="let i">
              {{ i.customer.name }}
              <div class="secondary">{{ i.project.projectNo }} · {{ i.project.name }}</div>
            </td>
          </ng-container>
          <ng-container matColumnDef="gross">
            <th mat-header-cell *matHeaderCellDef class="num" i18n>Bruttó</th>
            <td mat-cell *matCellDef="let i" class="num nowrap">
              {{ i.gross | bfMoney }}
              <div class="secondary">
                <ng-container i18n>nettó</ng-container> {{ i.net | bfMoney }}
              </div>
            </td>
          </ng-container>
          <ng-container matColumnDef="open">
            <th mat-header-cell *matHeaderCellDef class="num" i18n>Nyitott</th>
            <td mat-cell *matCellDef="let i" class="num nowrap">
              {{ i.status === 'issued' ? (i.outstanding | bfMoney) : '–' }}
              @if (i.status === 'issued' && i.paymentStatus !== 'paid') {
                <div class="secondary" [class.warn]="i.overdue">
                  <ng-container i18n>határidő</ng-container> {{ i.dueDate | date: 'MM. dd.' }}
                </div>
              }
            </td>
          </ng-container>
          <ng-container matColumnDef="state">
            <th mat-header-cell *matHeaderCellDef i18n>Állapot</th>
            <td mat-cell *matCellDef="let i">
              <bf-status-chip [name]="state(i).name" [color]="state(i).color" />
            </td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="columns"></tr>
          <tr
            mat-row
            *matRowDef="let row; columns: columns"
            class="clickable"
            tabindex="0"
            [class.inactive]="row.status === 'cancelled'"
            (click)="open(row)"
            (keydown.enter)="open(row)"
          ></tr>
          <tr class="mat-row" *matNoDataRow>
            <td class="empty" [attr.colspan]="columns.length" i18n>Nincs számla.</td>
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
      .mat-column-gross {
        display: none;
      }
    }
    @media (max-width: 599.98px) {
      .mat-column-customer {
        display: none;
      }
    }
  `,
})
export class InvoicesPage {
  private readonly api = inject(InvoicesApi);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  protected readonly list = injectUrlListState(['search', 'paymentStatus', 'overdue']);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly columns = ['number', 'customer', 'gross', 'open', 'state'];
  protected readonly paymentStatuses = PAYMENT_STATUSES;

  protected readonly invoices = rxResource({
    params: () => this.list.query(),
    stream: ({ params }) => this.api.list(params),
  });
  protected readonly rows = computed(() => this.invoices.value()?.data ?? []);
  protected readonly total = computed(() => this.invoices.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const e = this.invoices.error();
    return e ? generalErrorMessage(e) : null;
  });

  protected readonly state = invoiceState;

  protected kindName(k: InvoiceKind): string {
    return INVOICE_KIND_LABELS[k];
  }

  protected paymentName(s: PaymentStatus): string {
    return PAYMENT_STATUS_LABELS[s];
  }

  protected setFilter(key: string, value: string): void {
    this.list.update({ filters: { [key]: value } });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected open(i: InvoiceSummary): void {
    void this.router.navigate(['/invoices', i.id]);
  }

  protected create(): void {
    this.dialog
      .open<InvoiceDialog, InvoiceDialogData, Invoice>(InvoiceDialog, {
        data: { invoice: null },
        width: '640px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .subscribe((i) => {
        if (i) void this.router.navigate(['/invoices', i.id]);
      });
  }
}
