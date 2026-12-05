import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import {
  EQUIPMENT_CONDITIONS,
  type EquipmentCondition,
  type EquipmentDetail,
} from '@buildflow/contracts';
import { catchError, of } from 'rxjs';
import { EmployeeOptions } from '../../../shared/data/employee-options';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { ProjectPicker, type ProjectRef } from '../../projects/ui/project-picker';
import { EquipmentApi } from '../data-access/equipment.api';
import { CONDITION_LABELS } from './equipment-labels';

export interface AssignDialogData {
  equipment: EquipmentDetail;
  mode: 'assign' | 'transfer';
  project?: ProjectRef;
}

/** Hands an item out to a project and/or an employee, or passes it on (transfer). */
@Component({
  selector: 'bf-assign-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    ProjectPicker,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      @if (data.mode === 'assign') {
        <ng-container i18n>Eszköz kiadása</ng-container>
      } @else {
        <ng-container i18n>Eszköz átadása</ng-container>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <p class="note">
          {{ data.equipment.internalCode }} · {{ data.equipment.name }}.
          <ng-container i18n>Projekthez, dolgozóhoz vagy mindkettőhöz adható ki.</ng-container>
        </p>
        <div class="grid">
          <bf-project-picker class="wide" [control]="project" />
          <mat-form-field class="wide">
            <mat-label i18n>Dolgozó</mat-label>
            <mat-select formControlName="employeeId">
              <mat-option [value]="null" i18n>Nincs</mat-option>
              @for (e of employees.value() ?? []; track e.id) {
                <mat-option [value]="e.id">{{ e.fullName }}</mat-option>
              }
            </mat-select>
            @if (form.controls.employeeId.hasError('server')) {
              <mat-error>{{ form.controls.employeeId.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Várható visszahozatal</mat-label>
            <input matInput type="date" formControlName="expectedReturnAt" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Állapot átadáskor</mat-label>
            <mat-select formControlName="condition">
              @for (c of conditions; track c) {
                <mat-option [value]="c">{{ conditionLabels[c] }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Megjegyzés</mat-label>
            <input matInput formControlName="notes" />
          </mat-form-field>
        </div>
        @if (targetError()) {
          <p class="alert" role="alert">{{ targetError() }}</p>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()">
          @if (data.mode === 'assign') {
            <ng-container i18n>Kiadás</ng-container>
          } @else {
            <ng-container i18n>Átadás</ng-container>
          }
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: DIALOG_STYLES,
})
export class AssignDialog {
  protected readonly data = inject<AssignDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(EquipmentApi);
  private readonly employeeOptions = inject(EmployeeOptions);
  protected readonly conditions = EQUIPMENT_CONDITIONS;
  protected readonly conditionLabels = CONDITION_LABELS;
  protected readonly targetError = signal<string | null>(null);

  protected readonly employees = rxResource({
    stream: () => this.employeeOptions.active().pipe(catchError(() => of([]))),
  });

  protected readonly project = new FormControl<ProjectRef | null>(this.data.project ?? null);
  protected readonly form = new FormGroup({
    projectId: new FormControl<string | null>(null),
    employeeId: new FormControl<string | null>(null),
    expectedReturnAt: new FormControl('', { nonNullable: true }),
    condition: new FormControl<EquipmentCondition>(this.data.equipment.condition, {
      nonNullable: true,
    }),
    notes: new FormControl('', { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<EquipmentDetail>(this.form, inject(MatDialogRef));

  constructor() {
    // Server errors about the project land on the picker.
    this.form.controls.projectId.statusChanges.subscribe(() => {
      const error = this.form.controls.projectId.getError('server') as string | undefined;
      if (error) this.project.setErrors({ server: error });
    });
  }

  protected save(): void {
    const v = this.form.getRawValue();
    const projectId = this.project.value?.id ?? null;
    if (!projectId && !v.employeeId) {
      this.targetError.set($localize`Válassz projektet vagy dolgozót.`);
      return;
    }
    this.targetError.set(null);
    const body = {
      projectId,
      employeeId: v.employeeId,
      expectedReturnAt: v.expectedReturnAt || null,
      condition: v.condition,
      notes: v.notes.trim() || null,
      version: this.data.equipment.version,
    };
    const id = this.data.equipment.id;
    this.state.run(() =>
      this.data.mode === 'assign' ? this.api.assign(id, body) : this.api.transfer(id, body),
    );
  }
}
