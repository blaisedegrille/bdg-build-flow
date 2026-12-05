import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { type Task, hasPermission } from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { PageHeader } from '../../../shared/ui/page-header';
import { selectPermissions, selectUser } from '../../../store/auth/auth.feature';
import { TasksApi } from '../data-access/tasks.api';
import { TaskActions } from '../ui/task-actions';
import { TaskList } from '../ui/task-list';

/** Defaults when the URL has no filter: open tasks, mine if I have an employee record. */
const DEFAULT_STATUS = 'open';

@Component({
  selector: 'bf-tasks-page',
  imports: [
    FormsModule,
    PageHeader,
    HasPermissionDirective,
    TaskList,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatPaginatorModule,
    MatProgressBarModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tasks-page.html',
  styleUrls: ['../../../shared/ui/list-page.scss', './tasks-page.scss'],
})
export class TasksPage {
  private readonly api = inject(TasksApi);
  private readonly actions = inject(TaskActions);
  private readonly store = inject(Store);
  private readonly grants = this.store.selectSignal(selectPermissions);
  private readonly user = this.store.selectSignal(selectUser);
  protected readonly canManage = computed(() => hasPermission(this.grants(), 'tasks.manage'));
  protected readonly hasEmployee = computed(() => !!this.user()?.employeeId);

  protected readonly list = injectUrlListState(['search', 'status', 'assignee', 'due']);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly status = computed(() => this.list.query().filters['status'] ?? DEFAULT_STATUS);
  protected readonly assignee = computed(
    () => this.list.query().filters['assignee'] ?? (this.hasEmployee() ? 'me' : 'all'),
  );

  protected readonly tasks = rxResource({
    params: () => {
      const q = this.list.query();
      const filters: Record<string, string> = { ...q.filters, status: this.status() };
      if (filters['status'] === 'all') delete filters['status'];
      if (this.assignee() === 'all') delete filters['assignee'];
      else filters['assignee'] = this.assignee();
      return { ...q, filters };
    },
    stream: ({ params }) => this.api.list(params),
  });
  protected readonly rows = computed(() => this.tasks.value()?.data ?? []);
  protected readonly total = computed(() => this.tasks.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const error = this.tasks.error();
    return error ? generalErrorMessage(error) : null;
  });

  protected setFilter(key: string, value: string): void {
    this.list.update({ filters: { [key]: value } });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected open(task: Task | null): void {
    this.actions.edit({ task }).subscribe((saved) => {
      if (saved) this.tasks.reload();
    });
  }

  protected toggle(event: { task: Task; done: boolean }): void {
    this.actions.toggle(event.task, event.done, () => this.tasks.reload());
  }
}
