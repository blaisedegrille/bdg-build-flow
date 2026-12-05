import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Store } from '@ngrx/store';
import {
  PRIORITIES,
  TASK_STATUSES,
  type PersonRef,
  type Priority,
  type Task,
  type TaskStatus,
  hasPermission,
} from '@buildflow/contracts';
import { catchError, debounceTime, distinctUntilChanged, of } from 'rxjs';
import { EmployeeOptions } from '../../../shared/data/employee-options';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { PRIORITY_LABELS, TASK_STATUS_LABELS } from '../../../shared/ui/labels';
import { ProjectsApi } from '../../projects/data-access/projects.api';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { TasksApi } from '../data-access/tasks.api';
import { TaskExtras } from './task-extras';

export interface TaskDialogData {
  task: Task | null;
  /** Fixed project, e.g. when opened from a project page. */
  project?: { id: string; projectNo: string; name: string };
  phaseId?: string | null;
}

interface ProjectRef {
  id: string;
  projectNo: string;
  name: string;
}

@Component({
  selector: 'bf-task-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatAutocompleteModule,
    TaskExtras,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './task-dialog.html',
  styleUrl: '../../customers/ui/customer-dialog.scss',
})
export class TaskDialog {
  protected readonly data = inject<TaskDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(TasksApi);
  private readonly projectsApi = inject(ProjectsApi);
  protected readonly task = this.data.task;
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  protected readonly canManage = computed(() => hasPermission(this.grants(), 'tasks.manage'));
  protected readonly canDeleteAny = computed(() => this.grants()['tasks.manage'] === 'all');
  protected readonly statuses = TASK_STATUSES;
  protected readonly statusLabels = TASK_STATUS_LABELS;
  protected readonly priorities = PRIORITIES;
  protected readonly priorityLabels = PRIORITY_LABELS;
  protected readonly projectFixed = !!this.data.project;

  protected readonly project = signal<ProjectRef | null>(
    this.task?.project ?? this.data.project ?? null,
  );
  protected readonly projectSearch = new FormControl(this.projectLabel(this.project()), {
    nonNullable: true,
  });
  private readonly term = toSignal(
    this.projectSearch.valueChanges.pipe(debounceTime(250), distinctUntilChanged()),
    { initialValue: '' },
  );
  protected readonly projectOptions = rxResource({
    params: () => this.term(),
    stream: ({ params }) =>
      params.trim().length < 2 || params === this.projectLabel(this.project())
        ? of([])
        : this.projectsApi.search(params.trim()).pipe(catchError(() => of([]))),
  });
  protected readonly phases = rxResource({
    params: () => this.project()?.id ?? null,
    stream: ({ params }) =>
      params ? this.projectsApi.phases(params).pipe(catchError(() => of([]))) : of([]),
  });

  private readonly employees = toSignal(
    inject(EmployeeOptions)
      .active()
      .pipe(catchError(() => of([] as PersonRef[]))),
    { initialValue: [] as PersonRef[] },
  );
  /** Active employees plus anyone already assigned, so existing assignees always show. */
  protected readonly assigneeOptions = computed(() => {
    const list = this.employees();
    const extra = (this.task?.assignees ?? []).filter((a) => !list.some((e) => e.id === a.id));
    return [...extra, ...list];
  });

  protected readonly form = new FormGroup({
    title: new FormControl(this.task?.title ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(300)],
    }),
    description: new FormControl(this.task?.description ?? '', { nonNullable: true }),
    phaseId: new FormControl<string | null>(this.task?.phase?.id ?? this.data.phaseId ?? null),
    status: new FormControl<TaskStatus>(this.task?.status ?? 'todo', { nonNullable: true }),
    priority: new FormControl<Priority>(this.task?.priority ?? 'normal', { nonNullable: true }),
    startDate: new FormControl(this.task?.startDate ?? '', { nonNullable: true }),
    dueDate: new FormControl(this.task?.dueDate ?? '', { nonNullable: true }),
    assigneeIds: new FormControl<string[]>(this.task?.assignees.map((a) => a.id) ?? [], {
      nonNullable: true,
    }),
  });
  protected readonly state = new DialogSaveState<Task>(this.form, inject(MatDialogRef));

  private projectLabel(p: ProjectRef | null): string {
    return p ? `${p.projectNo} ${p.name}` : '';
  }

  protected chooseProject(p: ProjectRef): void {
    this.project.set({ id: p.id, projectNo: p.projectNo, name: p.name });
    this.projectSearch.setValue(this.projectLabel(this.project()), { emitEvent: false });
    this.form.controls.phaseId.setValue(null);
  }

  protected projectInput(): void {
    if (this.projectSearch.value.trim() === '') {
      this.project.set(null);
      this.form.controls.phaseId.setValue(null);
    }
  }

  protected displayProject = (p: ProjectRef | string | null): string =>
    typeof p === 'string' ? p : this.projectLabel(p);

  protected save(): void {
    const v = this.form.getRawValue();
    const body = {
      title: v.title.trim(),
      description: v.description.trim() || null,
      projectId: this.project()?.id ?? null,
      phaseId: v.phaseId,
      status: v.status,
      priority: v.priority,
      startDate: v.startDate || null,
      dueDate: v.dueDate || null,
      assigneeIds: v.assigneeIds,
    };
    this.state.run(() =>
      this.task
        ? this.api.update(this.task.id, { ...body, version: this.task.version })
        : this.api.create(body),
    );
  }
}
