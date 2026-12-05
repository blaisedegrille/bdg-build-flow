import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSortModule, type Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { Router } from '@angular/router';
import type { Customer, CustomerSummary } from '@buildflow/contracts';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES, sortParam, sortState } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { CUSTOMER_TYPE_LABELS, label } from '../../../shared/ui/labels';
import { PageHeader } from '../../../shared/ui/page-header';
import { CustomersApi } from '../data-access/customers.api';
import { CustomerDialog } from '../ui/customer-dialog';

@Component({
  selector: 'bf-customers-page',
  imports: [
    FormsModule,
    PageHeader,
    HasPermissionDirective,
    MatTableModule,
    MatSortModule,
    MatPaginatorModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressBarModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './customers-page.html',
  styleUrls: ['../../../shared/ui/list-page.scss', './customers-page.scss'],
})
export class CustomersPage {
  private readonly api = inject(CustomersApi);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  protected readonly list = injectUrlListState(['search', 'type', 'active']);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly columns = ['name', 'contact', 'city', 'projectCount'];
  protected readonly typeLabel = (type: string): string => label(CUSTOMER_TYPE_LABELS, type);

  protected readonly customers = rxResource({
    params: () => this.list.query(),
    stream: ({ params }) => this.api.list(params),
  });
  protected readonly rows = computed(() => this.customers.value()?.data ?? []);
  protected readonly total = computed(() => this.customers.value()?.meta.total ?? 0);
  protected readonly sort = computed(() => sortState(this.list.query().sort));
  protected readonly error = computed(() => {
    const error = this.customers.error();
    return error ? generalErrorMessage(error) : null;
  });

  protected search(value: string): void {
    this.list.update({ filters: { search: value.trim() } });
  }

  protected onSort(sort: Sort): void {
    const value = sortParam(sort.active, sort.direction);
    this.list.update(value ? { sort: value } : { sort: undefined });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected openDetail(row: CustomerSummary): void {
    void this.router.navigate(['/customers', row.id]);
  }

  protected create(): void {
    this.dialog
      .open<CustomerDialog, null, Customer>(CustomerDialog, {
        data: null,
        width: '720px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) void this.router.navigate(['/customers', saved.id]);
      });
  }
}
