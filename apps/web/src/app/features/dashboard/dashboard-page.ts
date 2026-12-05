import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';
import {
  type DashboardSummary,
  type ItemResponse,
  type ProjectSummary,
  type Task,
  hasPermission,
} from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { map } from 'rxjs';
import { apiUrl } from '../../core/api/api-url';
import { generalErrorMessage } from '../../core/api/problem';
import { PageHeader } from '../../shared/ui/page-header';
import { selectPermissions, selectUser } from '../../store/auth/auth.feature';
import { ProjectTable } from '../projects/ui/project-table';
import { STATUS_CATEGORY_LABELS } from '../settings/ui/reference-labels';
import { TaskActions } from '../tasks/ui/task-actions';
import { TaskList } from '../tasks/ui/task-list';

/** Start page: my tasks, running and late projects, project counts per stage. */
@Component({
  selector: 'bf-dashboard-page',
  imports: [PageHeader, ProjectTable, TaskList, RouterLink, MatButtonModule, MatProgressBarModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard-page.html',
  styleUrls: ['../../shared/ui/detail-page.scss', './dashboard-page.scss'],
})
export class DashboardPage {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly taskActions = inject(TaskActions);
  private readonly store = inject(Store);
  private readonly user = this.store.selectSignal(selectUser);
  private readonly grants = this.store.selectSignal(selectPermissions);
  protected readonly canManageTasks = computed(() => hasPermission(this.grants(), 'tasks.manage'));
  protected readonly categoryLabels = STATUS_CATEGORY_LABELS;

  protected readonly greeting = computed(() => {
    const first = this.user()?.fullName.split(/\s+/).at(-1) ?? '';
    return $localize`Üdv, ${first}:name:!`;
  });
  protected readonly summary = rxResource({
    stream: () =>
      this.http.get<ItemResponse<DashboardSummary>>(apiUrl('dashboard')).pipe(map((r) => r.data)),
  });
  protected readonly error = computed(() => {
    const error = this.summary.error();
    return error ? generalErrorMessage(error) : null;
  });
  protected readonly hasEmployee = computed(() => !!this.user()?.employeeId);
  protected readonly noTasksText = $localize`Nincs nyitott feladatod.`;
  protected readonly noEmployeeText = $localize`A fiókod nincs munkatárshoz kötve, ezért nincsenek saját feladataid.`;

  protected openProject(project: ProjectSummary): void {
    void this.router.navigate(['/projects', project.id]);
  }

  protected openTask(task: Task): void {
    this.taskActions.edit({ task }).subscribe((saved) => {
      if (saved) this.summary.reload();
    });
  }

  protected toggleTask(event: { task: Task; done: boolean }): void {
    this.taskActions.toggle(event.task, event.done, () => this.summary.reload());
  }
}
