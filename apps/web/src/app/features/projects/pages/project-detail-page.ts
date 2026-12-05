import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  type Project,
  type ProjectMember,
  type ProjectPhase,
  type Task,
  hasPermission,
} from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { type Observable, of } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { FIELD_LABELS } from '../../activity-log/activity-labels';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { confirmAction } from '../../../shared/ui/confirm-dialog';
import { PHASE_STATUS_LABELS, PRIORITY_LABELS } from '../../../shared/ui/labels';
import { NotesPanel } from '../../../shared/ui/notes-panel';
import { PageHeader } from '../../../shared/ui/page-header';
import { StatusChip } from '../../../shared/ui/status-chip';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { TasksApi } from '../../tasks/data-access/tasks.api';
import { TaskActions } from '../../tasks/ui/task-actions';
import { QuotationsApi } from '../../quotations/data-access/quotations.api';
import {
  NewQuotationDialog,
  type NewQuotationData,
} from '../../quotations/ui/new-quotation-dialog';
import { QuotationTable } from '../../quotations/ui/quotation-table';
import { TaskList } from '../../tasks/ui/task-list';
import { ProjectsApi } from '../data-access/projects.api';
import { MemberDialog, type MemberDialogData } from '../ui/member-dialog';
import { PhaseDialog, type PhaseDialogData } from '../ui/phase-dialog';
import { ProjectDialog, type ProjectDialogData } from '../ui/project-dialog';
import { StatusDialog } from '../ui/status-dialog';
import { DocumentsPanel } from '../../documents/ui/documents-panel';
import { ProjectCommercials } from '../ui/project-commercials';

export const PROJECT_TABS = [
  'overview',
  'phases',
  'tasks',
  'finance',
  'documents',
  'notes',
  'history',
] as const;
const tab = (name: (typeof PROJECT_TABS)[number]) => PROJECT_TABS.indexOf(name);

const DIALOG = { width: '720px', maxWidth: '95vw' };

@Component({
  selector: 'bf-project-detail-page',
  imports: [
    DatePipe,
    RouterLink,
    PageHeader,
    HasPermissionDirective,
    NotesPanel,
    StatusChip,
    TaskList,
    QuotationTable,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    MatTabsModule,
    MatTooltipModule,
    ProjectCommercials,
    DocumentsPanel,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './project-detail-page.html',
  styleUrls: ['../../../shared/ui/detail-page.scss', './project-detail-page.scss'],
})
export class ProjectDetailPage {
  /** Route parameter. */
  readonly id = input.required<string>();
  /** Query parameter: selected tab. */
  readonly tab = input<string>();
  private readonly api = inject(ProjectsApi);
  private readonly tasksApi = inject(TasksApi);
  private readonly taskActions = inject(TaskActions);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly grants = inject(Store).selectSignal(selectPermissions);

  /** Shown when the role allows it; the server still checks the project scope. */
  protected readonly canUpdate = computed(() => hasPermission(this.grants(), 'projects.update'));
  protected readonly canManageTasks = computed(() => hasPermission(this.grants(), 'tasks.manage'));
  protected readonly canSeeCustomer = computed(() =>
    hasPermission(this.grants(), 'customers.read'),
  );
  protected readonly canSeeQuotations = computed(() =>
    hasPermission(this.grants(), 'quotations.read'),
  );
  protected readonly canCreateQuotation = computed(() =>
    hasPermission(this.grants(), 'quotations.create'),
  );
  private readonly quotationsApi = inject(QuotationsApi);
  protected readonly priorityLabels = PRIORITY_LABELS;
  protected readonly phaseStatusLabels = PHASE_STATUS_LABELS;
  protected readonly tabIndex = computed(() =>
    Math.max(0, PROJECT_TABS.indexOf((this.tab() ?? 'overview') as (typeof PROJECT_TABS)[number])),
  );

  protected readonly project = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.get(params),
  });
  protected readonly phases = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.phases(params),
  });
  protected readonly tasks = rxResource({
    params: () => (this.tabIndex() === tab('tasks') ? this.id() : null),
    stream: ({ params }) =>
      params
        ? this.tasksApi.list({
            page: 1,
            pageSize: 200,
            sort: 'dueDate',
            filters: { projectId: params, status: 'all' },
          })
        : of(null),
  });
  protected readonly history = rxResource({
    params: () => (this.tabIndex() === tab('history') ? this.id() : null),
    stream: ({ params }) => (params ? this.api.statusHistory(params) : of(null)),
  });
  protected readonly activity = rxResource({
    params: () => (this.tabIndex() === tab('history') ? this.id() : null),
    stream: ({ params }) => (params ? this.api.activity(params, 1, 50) : of(null)),
  });

  protected readonly quotations = rxResource({
    params: () =>
      this.tabIndex() === tab('overview') && this.canSeeQuotations() ? this.id() : null,
    stream: ({ params }) =>
      params
        ? this.quotationsApi.list({
            page: 1,
            pageSize: 50,
            sort: '-updatedAt',
            filters: { projectId: params },
          })
        : of(null),
  });
  protected readonly taskRows = computed(() => this.tasks.value()?.data ?? []);
  protected readonly projectError = computed(() => {
    const error = this.project.error();
    return error ? generalErrorMessage(error) : null;
  });
  protected readonly siteAddress = computed(() => {
    const a = this.project.value()?.siteAddress;
    if (!a) return null;
    const line = [a.postalCode, a.city].filter(Boolean).join(' ');
    return [line, a.street].filter(Boolean).join(', ') || null;
  });
  protected readonly isLate = computed(() => {
    const p = this.project.value();
    const today = new Date().toISOString().slice(0, 10);
    return (
      !!p?.plannedEnd &&
      p.plannedEnd < today &&
      p.status.category !== 'closed' &&
      p.status.category !== 'cancelled'
    );
  });

  protected selectTab(index: number): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: index === 0 ? null : PROJECT_TABS[index] },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private afterSave<T>(ref: Observable<T | undefined>, then: (value: T) => void): void {
    ref.subscribe((value) => {
      if (value !== undefined && value !== null) then(value);
    });
  }

  private fail = (error: unknown): void => {
    this.snackBar.open(generalErrorMessage(error), $localize`Bezárás`, { duration: 8000 });
  };

  protected edit(project: Project): void {
    this.afterSave(
      this.dialog
        .open<ProjectDialog, ProjectDialogData, Project>(ProjectDialog, {
          data: { project },
          ...DIALOG,
        })
        .afterClosed(),
      (saved) => this.project.set(saved),
    );
  }

  protected changeStatus(project: Project): void {
    this.afterSave(
      this.dialog
        .open<StatusDialog, Project, Project>(StatusDialog, {
          data: project,
          width: '480px',
          maxWidth: '95vw',
        })
        .afterClosed(),
      (saved) => {
        this.project.set(saved);
        this.history.reload();
      },
    );
  }

  protected remove(project: Project): void {
    confirmAction(this.dialog, {
      title: $localize`Projekt törlése`,
      message: $localize`Biztosan törlöd: ${project.projectNo}:no: ${project.name}:name:? A projekt az archívumba kerül, a feladatai eltűnnek a listákból.`,
      confirm: $localize`Törlés`,
      danger: true,
    }).subscribe((ok) => {
      if (!ok) return;
      this.api.remove(project.id).subscribe({
        next: () => {
          this.snackBar.open($localize`Projekt törölve.`, undefined, { duration: 3000 });
          void this.router.navigate(['/projects']);
        },
        error: this.fail,
      });
    });
  }

  protected addMember(project: Project): void {
    this.afterSave(
      this.dialog
        .open<MemberDialog, MemberDialogData, ProjectMember[]>(MemberDialog, {
          data: { projectId: project.id, existing: project.members.map((m) => m.employeeId) },
          width: '520px',
          maxWidth: '95vw',
        })
        .afterClosed(),
      () => this.project.reload(),
    );
  }

  protected removeMember(project: Project, member: ProjectMember): void {
    confirmAction(this.dialog, {
      title: $localize`Projekttag eltávolítása`,
      message: $localize`${member.fullName}:name: lekerül a projektről. A neki kiosztott feladatok megmaradnak.`,
      confirm: $localize`Eltávolítás`,
    }).subscribe((ok) => {
      if (!ok) return;
      this.api.removeMember(project.id, member.employeeId).subscribe({
        next: () => this.project.reload(),
        error: this.fail,
      });
    });
  }

  protected editPhase(phase: ProjectPhase | null): void {
    this.afterSave(
      this.dialog
        .open<PhaseDialog, PhaseDialogData, ProjectPhase>(PhaseDialog, {
          data: { projectId: this.id(), phase },
          ...DIALOG,
        })
        .afterClosed(),
      () => this.phases.reload(),
    );
  }

  protected removePhase(phase: ProjectPhase): void {
    confirmAction(this.dialog, {
      title: $localize`Munkafázis törlése`,
      message: $localize`Biztosan törlöd: ${phase.name}:name:? A fázis feladatai megmaradnak, fázis nélkül.`,
      confirm: $localize`Törlés`,
      danger: true,
    }).subscribe((ok) => {
      if (!ok) return;
      this.api.removePhase(this.id(), phase.id).subscribe({
        next: () => this.phases.reload(),
        error: this.fail,
      });
    });
  }

  protected movePhase(index: number, delta: -1 | 1): void {
    const list = [...(this.phases.value() ?? [])];
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target]!, list[index]!];
    this.phases.set(list);
    this.api
      .reorderPhases(
        this.id(),
        list.map((p) => p.id),
      )
      .subscribe({
        next: (saved) => this.phases.set(saved),
        error: (error: unknown) => {
          this.fail(error);
          this.phases.reload();
        },
      });
  }

  protected openTask(task: Task | null, phaseId: string | null = null): void {
    const p = this.project.value();
    if (!p) return;
    this.taskActions
      .edit({ task, project: { id: p.id, projectNo: p.projectNo, name: p.name }, phaseId })
      .subscribe((saved) => {
        if (!saved) return;
        this.tasks.reload();
        this.phases.reload();
        this.project.reload();
      });
  }

  protected toggleTask(event: { task: Task; done: boolean }): void {
    this.taskActions.toggle(event.task, event.done, () => {
      this.tasks.reload();
      this.phases.reload();
      this.project.reload();
    });
  }

  protected readonly systemLabel = $localize`rendszer`;

  protected names(people: { fullName: string }[]): string {
    return people.map((p) => p.fullName).join(', ');
  }

  protected fieldLabel(key: string): string {
    return FIELD_LABELS[key] ?? key;
  }

  protected newQuotation(project: Project, kind: 'original' | 'change_order'): void {
    this.dialog
      .open<NewQuotationDialog, NewQuotationData, { id: string }>(NewQuotationDialog, {
        data: {
          customer: project.customer,
          project: { id: project.id, projectNo: project.projectNo, name: project.name },
          kind,
        },
        width: '560px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) void this.router.navigate(['/quotations', saved.id]);
      });
  }

  protected openQuotation(id: string): void {
    void this.router.navigate(['/quotations', id]);
  }

  protected changeKeys(changes: Record<string, unknown> | null): string[] {
    return changes ? Object.keys(changes) : [];
  }
}
