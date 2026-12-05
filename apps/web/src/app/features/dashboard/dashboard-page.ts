import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';
import {
  type DashboardMonth,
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
import { formatMoney } from '../../shared/format/decimal';
import { PageHeader } from '../../shared/ui/page-header';
import { selectPermissions, selectUser } from '../../store/auth/auth.feature';
import { ProjectTable } from '../projects/ui/project-table';
import { STATUS_CATEGORY_LABELS } from '../settings/ui/reference-labels';
import { TaskActions } from '../tasks/ui/task-actions';
import { TaskList } from '../tasks/ui/task-list';

/** Start page: my tasks, running and late projects, project counts per stage. */
@Component({
  selector: 'bf-dashboard-page',
  imports: [
    PageHeader,
    ProjectTable,
    TaskList,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
  ],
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

  /** Counts that need someone: only the non-zero ones the user may see. */
  protected attention(s: DashboardSummary): Attention[] | null {
    const a = s.attention;
    const items: Attention[] = [];
    if (a.workReportsToApprove) {
      items.push({
        count: a.workReportsToApprove,
        label: $localize`munkalap vár jóváhagyásra`,
        icon: 'fact_check',
        link: '/work-reports',
        query: { status: 'submitted' },
      });
    }
    if (a.maintenanceDue) {
      items.push({
        count: a.maintenanceDue,
        label: $localize`karbantartás esedékes egy héten belül`,
        icon: 'build',
        link: '/calendar',
        query: { view: 'list', kinds: 'maintenance' },
      });
    }
    if (a.lowStock) {
      items.push({
        count: a.lowStock,
        label: $localize`anyag a minimum készlet alatt`,
        icon: 'inventory_2',
        link: '/reports/low-stock',
        query: {},
      });
    }
    return items.length > 0 ? items : null;
  }

  protected money(value: string): string {
    return formatMoney(value);
  }

  protected monthName(month: string): string {
    const [y, m] = month.split('-').map(Number);
    return new Date(y!, (m ?? 1) - 1, 1).toLocaleDateString('hu-HU', { month: 'short' });
  }

  protected barsLabel(months: DashboardMonth[]): string {
    return months
      .map(
        (m) => `${this.monthName(m.month)}: ${formatMoney(m.revenue)} / ${formatMoney(m.expenses)}`,
      )
      .join('; ');
  }

  /** `máj. 4.` for a day; with the time for a timestamp. */
  protected when(value: string, allDay: boolean): string {
    const date = allDay || value.length === 10 ? new Date(`${value}T00:00:00`) : new Date(value);
    return date.toLocaleString('hu-HU', {
      month: 'short',
      day: 'numeric',
      ...(allDay || value.length === 10 ? {} : { hour: '2-digit', minute: '2-digit' }),
    });
  }

  protected waiting(sentOn: string): string {
    const days = Math.max(
      0,
      Math.round((Date.now() - new Date(`${sentOn}T00:00:00`).getTime()) / 86_400_000),
    );
    return days === 0 ? $localize`ma küldve` : $localize`${days}:days: napja vár`;
  }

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

interface Attention {
  count: number;
  label: string;
  icon: string;
  link: string;
  query: Record<string, string>;
}
