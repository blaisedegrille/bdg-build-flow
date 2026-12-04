import { DatePipe } from '@angular/common';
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
import type { Employee } from '@buildflow/contracts';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES, sortParam, sortState } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { PageHeader } from '../../../shared/ui/page-header';
import { EmployeesApi } from '../data-access/employees.api';
import { EmployeeDialog, type EmployeeDialogData } from '../ui/employee-dialog';

@Component({
  selector: 'bf-employees-page',
  imports: [
    FormsModule,
    DatePipe,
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
  templateUrl: './employees-page.html',
  styleUrl: '../../../shared/ui/list-page.scss',
})
export class EmployeesPage {
  private readonly api = inject(EmployeesApi);
  private readonly dialog = inject(MatDialog);
  protected readonly list = injectUrlListState(['search', 'active']);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly columns = [
    'fullName',
    'trade',
    'phone',
    'employmentType',
    'hiredOn',
    'status',
  ];

  protected readonly employees = rxResource({
    params: () => this.list.query(),
    stream: ({ params }) => this.api.list(params),
  });
  protected readonly rows = computed(() => this.employees.value()?.data ?? []);
  protected readonly total = computed(() => this.employees.value()?.meta.total ?? 0);
  protected readonly sort = computed(() => sortState(this.list.query().sort));
  protected readonly error = computed(() => {
    const error = this.employees.error();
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

  protected open(employee: Employee | null): void {
    this.dialog
      .open<EmployeeDialog, EmployeeDialogData, Employee>(EmployeeDialog, {
        data: { employee },
        width: '640px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) this.employees.reload();
      });
  }
}
