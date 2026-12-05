import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import {
  PHASE_STATUSES,
  type PersonRef,
  type PhaseStatus,
  type PhaseTemplate,
  type ProjectPhase,
} from '@buildflow/contracts';
import { catchError, of, startWith } from 'rxjs';
import { EmployeeOptions } from '../../../shared/data/employee-options';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { PHASE_STATUS_LABELS } from '../../../shared/ui/labels';
import { ProjectsApi } from '../data-access/projects.api';

export interface PhaseDialogData {
  projectId: string;
  phase: ProjectPhase | null;
}

@Component({
  selector: 'bf-phase-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatAutocompleteModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './phase-dialog.html',
  styleUrl: '../../customers/ui/customer-dialog.scss',
})
export class PhaseDialog {
  protected readonly data = inject<PhaseDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(ProjectsApi);
  protected readonly phase = this.data.phase;
  protected readonly statuses = PHASE_STATUSES;
  protected readonly statusLabels = PHASE_STATUS_LABELS;

  protected readonly templates = rxResource({
    stream: () => (this.phase ? of([] as PhaseTemplate[]) : this.api.phaseTemplates()),
  });
  private readonly employees = toSignal(
    inject(EmployeeOptions)
      .active()
      .pipe(catchError(() => of([] as PersonRef[]))),
    { initialValue: [] as PersonRef[] },
  );
  protected readonly people = computed(() => {
    const list = this.employees();
    const existing = [
      ...(this.phase?.responsible ? [this.phase.responsible] : []),
      ...(this.phase?.members ?? []),
    ].filter(
      (p, i, all) => all.findIndex((x) => x.id === p.id) === i && !list.some((e) => e.id === p.id),
    );
    return [...existing, ...list];
  });

  protected readonly form = new FormGroup({
    name: new FormControl(this.phase?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    description: new FormControl(this.phase?.description ?? '', { nonNullable: true }),
    status: new FormControl<PhaseStatus>(this.phase?.status ?? 'not_started', {
      nonNullable: true,
    }),
    responsibleEmployeeId: new FormControl<string | null>(this.phase?.responsible?.id ?? null),
    memberIds: new FormControl<string[]>(this.phase?.members.map((m) => m.id) ?? [], {
      nonNullable: true,
    }),
    plannedStart: new FormControl(this.phase?.plannedStart ?? '', { nonNullable: true }),
    plannedEnd: new FormControl(this.phase?.plannedEnd ?? '', { nonNullable: true }),
    actualStart: new FormControl(this.phase?.actualStart ?? '', { nonNullable: true }),
    actualEnd: new FormControl(this.phase?.actualEnd ?? '', { nonNullable: true }),
  });
  private readonly nameValue = toSignal(
    this.form.controls.name.valueChanges.pipe(startWith(this.form.controls.name.value)),
    { initialValue: '' },
  );
  /** Templates matching what is typed, for quick naming. */
  protected readonly templateOptions = computed(() => {
    const term = this.nameValue().trim().toLocaleLowerCase('hu');
    return (this.templates.value() ?? []).filter((t) =>
      t.name.toLocaleLowerCase('hu').includes(term),
    );
  });
  protected readonly state = new DialogSaveState<ProjectPhase>(this.form, inject(MatDialogRef));

  protected save(): void {
    const v = this.form.getRawValue();
    const template = (this.templates.value() ?? []).find((t) => t.name === v.name.trim());
    const body = {
      name: v.name.trim(),
      description: v.description.trim() || null,
      status: v.status,
      responsibleEmployeeId: v.responsibleEmployeeId,
      memberIds: v.memberIds,
      plannedStart: v.plannedStart || null,
      plannedEnd: v.plannedEnd || null,
    };
    this.state.run(() =>
      this.phase
        ? this.api.updatePhase(this.data.projectId, this.phase.id, {
            ...body,
            version: this.phase.version,
            actualStart: v.actualStart || null,
            actualEnd: v.actualEnd || null,
          })
        : this.api.createPhase(this.data.projectId, {
            ...body,
            phaseTemplateId: template?.id ?? null,
          }),
    );
  }
}
