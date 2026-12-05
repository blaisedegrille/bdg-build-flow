import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import {
  SERVICE_KINDS,
  type EquipmentDetail,
  type ServiceKind,
  type ServiceRecord,
} from '@buildflow/contracts';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { parseDecimalInput } from '../../../shared/format/decimal';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { SupplierPicker, type SupplierRef } from '../../catalog/ui/supplier-picker';
import { ProjectPicker, type ProjectRef } from '../../projects/ui/project-picker';
import { EquipmentApi } from '../data-access/equipment.api';
import { SERVICE_KIND_LABELS } from './equipment-labels';

export interface ServiceRecordDialogData {
  equipment: EquipmentDetail;
  /** Given: finish this record. Absent: record a new one. */
  record?: ServiceRecord;
  kind?: ServiceKind;
  planId?: string;
}

/**
 * Records a damage report, repair, maintenance or inspection, or finishes an open one.
 * A finished record charged to a project posts its cost to the project.
 */
@Component({
  selector: 'bf-service-record-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    ProjectPicker,
    SupplierPicker,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      @if (data.record) {
        <ng-container i18n>Szervizmunka lezárása</ng-container>
      } @else {
        <ng-container i18n>Szervizesemény rögzítése</ng-container>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <p class="note">{{ data.equipment.internalCode }} · {{ data.equipment.name }}</p>
        <div class="grid">
          @if (!data.record) {
            <mat-form-field>
              <mat-label i18n>Fajta</mat-label>
              <mat-select formControlName="kind">
                @for (k of kinds; track k) {
                  <mat-option [value]="k">{{ kindLabels[k] }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field>
              <mat-label i18n>Állapot</mat-label>
              <mat-select formControlName="status">
                <mat-option value="open" i18n>Nyitott (bejelentés)</mat-option>
                <mat-option value="in_progress" i18n>Folyamatban</mat-option>
                <mat-option value="done" i18n>Kész (elvégzett munka)</mat-option>
              </mat-select>
            </mat-form-field>
            @if (data.equipment.maintenancePlans.length > 0) {
              <mat-form-field class="wide">
                <mat-label i18n>Karbantartási terv</mat-label>
                <mat-select formControlName="planId">
                  <mat-option [value]="null" i18n>Nincs</mat-option>
                  @for (p of data.equipment.maintenancePlans; track p.id) {
                    <mat-option [value]="p.id">{{ p.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            }
            <mat-form-field class="wide">
              <mat-label i18n>Leírás</mat-label>
              <textarea
                matInput
                formControlName="description"
                rows="2"
                i18n-placeholder
                placeholder="Mi történt, mi a teendő?"
              ></textarea>
              @if (form.controls.description.invalid) {
                <mat-error i18n>Kötelező.</mat-error>
              }
            </mat-form-field>
          } @else {
            <p class="note wide">
              {{ kindLabels[data.record.kind] }}: {{ data.record.description }}
            </p>
          }

          @if (done()) {
            <mat-form-field>
              <mat-label i18n>Elvégezve</mat-label>
              <input matInput type="date" formControlName="performedAt" />
              @if (form.controls.performedAt.invalid) {
                <mat-error i18n>Kötelező.</mat-error>
              }
            </mat-form-field>
            <mat-form-field>
              <mat-label i18n>Költség (nettó)</mat-label>
              <input matInput formControlName="costNet" inputmode="decimal" />
              <span matTextSuffix>Ft</span>
              @if (form.controls.costNet.invalid) {
                <mat-error i18n>Összeg, legfeljebb 2 tizedesjeggyel.</mat-error>
              }
            </mat-form-field>
            <bf-project-picker
              class="wide"
              [control]="project"
              i18n-label
              label="Terhelt projekt (nem kötelező)"
            />
            <bf-supplier-picker [control]="supplier" i18n-label label="Szerviz (szállító)" />
            <mat-form-field>
              <mat-label i18n>Elvégezte</mat-label>
              <input matInput formControlName="performedBy" />
            </mat-form-field>
            <mat-form-field class="wide">
              <mat-label i18n>Elvégzett munka</mat-label>
              <textarea matInput formControlName="resolution" rows="2"></textarea>
            </mat-form-field>
            @if (project.value && costNet()) {
              <p class="note wide" i18n>
                A költség a projekt tényköltségei közé kerül (Gép kategória).
              </p>
            }
          }
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Rögzítés</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: DIALOG_STYLES,
})
export class ServiceRecordDialog {
  protected readonly data = inject<ServiceRecordDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(EquipmentApi);
  protected readonly kinds = SERVICE_KINDS;
  protected readonly kindLabels = SERVICE_KIND_LABELS;

  protected readonly form = new FormGroup({
    kind: new FormControl<ServiceKind>(this.data.kind ?? 'damage_report', { nonNullable: true }),
    status: new FormControl<'open' | 'in_progress' | 'done'>(
      this.data.record ? 'done' : this.data.planId ? 'done' : 'open',
      { nonNullable: true },
    ),
    planId: new FormControl<string | null>(this.data.planId ?? null),
    description: new FormControl(this.data.record?.description ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(5000)],
    }),
    performedAt: new FormControl(new Date().toLocaleDateString('sv-SE'), {
      nonNullable: true,
      validators: [Validators.required],
    }),
    costNet: new FormControl('', { nonNullable: true, validators: [decimalValidator(2)] }),
    performedBy: new FormControl('', { nonNullable: true }),
    resolution: new FormControl('', { nonNullable: true }),
    projectId: new FormControl<string | null>(null),
    supplierId: new FormControl<string | null>(null),
  });
  protected readonly project = new FormControl<ProjectRef | null>(
    this.data.record?.project ?? this.data.equipment.currentAssignment?.project ?? null,
  );
  protected readonly supplier = new FormControl<SupplierRef | null>(
    this.data.record?.supplier ?? null,
  );
  protected readonly state = new DialogSaveState<ServiceRecord>(this.form, inject(MatDialogRef));

  private readonly status = toSignal(this.form.controls.status.valueChanges, {
    initialValue: this.form.controls.status.value,
  });
  protected readonly done = computed(() => !!this.data.record || this.status() === 'done');
  protected readonly costNet = toSignal(this.form.controls.costNet.valueChanges, {
    initialValue: '',
  });

  protected save(): void {
    const v = this.form.getRawValue();
    const done = this.done();
    // Fields of finished work only count when the record is done.
    const work = done
      ? {
          performedAt: v.performedAt || null,
          costNet: v.costNet.trim() ? (parseDecimalInput(v.costNet, 2) ?? v.costNet) : null,
          projectId: this.project.value?.id ?? null,
          supplierId: this.supplier.value?.id ?? null,
          performedBy: v.performedBy.trim() || null,
          resolution: v.resolution.trim() || null,
        }
      : {};
    const id = this.data.equipment.id;
    const record = this.data.record;
    this.state.run(() =>
      record
        ? this.api.updateRecord(id, record.id, {
            ...work,
            status: 'done',
            version: record.version,
          })
        : this.api.createRecord(id, {
            ...work,
            kind: v.kind,
            status: v.status,
            planId: v.planId,
            description: v.description.trim(),
          }),
    );
  }
}
