import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type { PersonRef, ProjectMember } from '@buildflow/contracts';
import { catchError, of } from 'rxjs';
import { EmployeeOptions } from '../../../shared/data/employee-options';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { ProjectsApi } from '../data-access/projects.api';

export interface MemberDialogData {
  projectId: string;
  existing: string[];
}

@Component({
  selector: 'bf-member-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title i18n>Projekttag hozzáadása</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field class="wide">
            <mat-label i18n>Munkatárs</mat-label>
            <mat-select formControlName="employeeId">
              @for (e of options(); track e.id) {
                <mat-option [value]="e.id">{{ e.fullName }}</mat-option>
              } @empty {
                <mat-option disabled i18n>Nincs több aktív munkatárs.</mat-option>
              }
            </mat-select>
            @if (form.controls.employeeId.hasError('server')) {
              <mat-error>{{ form.controls.employeeId.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Szerep a projekten</mat-label>
            <input
              matInput
              formControlName="projectRole"
              i18n-placeholder
              placeholder="pl. burkoló, művezető"
            />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Ettől</mat-label>
            <input matInput type="date" formControlName="assignedFrom" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Eddig</mat-label>
            <input matInput type="date" formControlName="assignedTo" />
            @if (form.controls.assignedTo.hasError('server')) {
              <mat-error>{{ form.controls.assignedTo.getError('server') }}</mat-error>
            }
          </mat-form-field>
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving() || form.invalid" i18n>
          Hozzáadás
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styleUrl: '../../customers/ui/customer-dialog.scss',
})
export class MemberDialog {
  protected readonly data = inject<MemberDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(ProjectsApi);
  private readonly employees = toSignal(
    inject(EmployeeOptions)
      .active()
      .pipe(catchError(() => of([] as PersonRef[]))),
    { initialValue: [] as PersonRef[] },
  );
  protected readonly options = computed(() =>
    this.employees().filter((e) => !this.data.existing.includes(e.id)),
  );
  protected readonly form = new FormGroup({
    employeeId: new FormControl<string | null>(null, Validators.required),
    projectRole: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(100)],
    }),
    assignedFrom: new FormControl('', { nonNullable: true }),
    assignedTo: new FormControl('', { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<ProjectMember[]>(this.form, inject(MatDialogRef));

  protected save(): void {
    const v = this.form.getRawValue();
    if (!v.employeeId) return;
    this.state.run(() =>
      this.api.addMember(this.data.projectId, {
        employeeId: v.employeeId!,
        projectRole: v.projectRole.trim() || null,
        assignedFrom: v.assignedFrom || null,
        assignedTo: v.assignedTo || null,
      }),
    );
  }
}
