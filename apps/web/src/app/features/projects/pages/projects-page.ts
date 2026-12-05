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
import { MatSelectModule } from '@angular/material/select';
import { Router } from '@angular/router';
import type { Project, ProjectSummary } from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { PageHeader } from '../../../shared/ui/page-header';
import { selectUser } from '../../../store/auth/auth.feature';
import { ProjectsApi } from '../data-access/projects.api';
import { ProjectDialog, type ProjectDialogData } from '../ui/project-dialog';
import { ProjectTable } from '../ui/project-table';

/** Views map to status categories; "open" is everything not finished. */
export const PROJECT_VIEWS: Record<string, string | null> = {
  open: 'lead,pre_contract,contracted,active,on_hold',
  running: 'contracted,active',
  sales: 'lead,pre_contract',
  closed: 'closed',
  cancelled: 'cancelled',
  all: null,
};

@Component({
  selector: 'bf-projects-page',
  imports: [
    FormsModule,
    PageHeader,
    HasPermissionDirective,
    ProjectTable,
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
  templateUrl: './projects-page.html',
  styleUrls: ['../../../shared/ui/list-page.scss', './projects-page.scss'],
})
export class ProjectsPage {
  private readonly api = inject(ProjectsApi);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly user = inject(Store).selectSignal(selectUser);
  protected readonly hasEmployee = computed(() => !!this.user()?.employeeId);
  protected readonly list = injectUrlListState(['search', 'view', 'mine', 'priority']);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly view = computed(() => this.list.query().filters['view'] ?? 'open');

  protected readonly projects = rxResource({
    params: () => {
      const q = this.list.query();
      const filters = { ...q.filters };
      delete filters['view'];
      const category = PROJECT_VIEWS[this.view()];
      return { ...q, filters: { ...filters, ...(category ? { category } : {}) } };
    },
    stream: ({ params }) => this.api.list(params),
  });
  protected readonly rows = computed(() => this.projects.value()?.data ?? []);
  protected readonly total = computed(() => this.projects.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const error = this.projects.error();
    return error ? generalErrorMessage(error) : null;
  });

  protected setFilter(key: string, value: string): void {
    this.list.update({ filters: { [key]: value } });
  }

  protected setSort(value: string): void {
    this.list.update({ sort: value || undefined });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected open(project: ProjectSummary): void {
    void this.router.navigate(['/projects', project.id]);
  }

  protected create(): void {
    this.dialog
      .open<ProjectDialog, ProjectDialogData, Project>(ProjectDialog, {
        data: { project: null },
        width: '720px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) void this.router.navigate(['/projects', saved.id]);
      });
  }
}
