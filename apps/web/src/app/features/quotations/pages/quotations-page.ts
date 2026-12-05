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
import { Router } from '@angular/router';
import type { Quotation, QuotationSummary } from '@buildflow/contracts';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { PageHeader } from '../../../shared/ui/page-header';
import { QuotationsApi } from '../data-access/quotations.api';
import { NewQuotationDialog, type NewQuotationData } from '../ui/new-quotation-dialog';
import { QuotationTable } from '../ui/quotation-table';

@Component({
  selector: 'bf-quotations-page',
  imports: [
    FormsModule,
    PageHeader,
    HasPermissionDirective,
    QuotationTable,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatPaginatorModule,
    MatProgressBarModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './quotations-page.html',
  styleUrls: ['../../../shared/ui/list-page.scss'],
  styles: `
    .filter {
      width: 200px;
    }
  `,
})
export class QuotationsPage {
  private readonly api = inject(QuotationsApi);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  protected readonly list = injectUrlListState(['search', 'status', 'kind']);
  protected readonly pageSizes = PAGE_SIZES;

  protected readonly quotations = rxResource({
    params: () => this.list.query(),
    stream: ({ params }) => this.api.list(params),
  });
  protected readonly rows = computed(() => this.quotations.value()?.data ?? []);
  protected readonly total = computed(() => this.quotations.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const error = this.quotations.error();
    return error ? generalErrorMessage(error) : null;
  });

  protected setFilter(key: string, value: string): void {
    this.list.update({ filters: { [key]: value } });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected open(q: QuotationSummary): void {
    void this.router.navigate(['/quotations', q.id]);
  }

  protected create(): void {
    this.dialog
      .open<NewQuotationDialog, NewQuotationData, Quotation>(NewQuotationDialog, {
        data: {},
        width: '560px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) void this.router.navigate(['/quotations', saved.id]);
      });
  }
}
