import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { EquipmentDetail, ManualEquipmentStatus } from '@buildflow/contracts';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { EquipmentApi } from '../data-access/equipment.api';

export interface StatusDialogData {
  equipment: EquipmentDetail;
  status: ManualEquipmentStatus;
}

const TITLES: Record<ManualEquipmentStatus, string> = {
  retired: $localize`Selejtezés`,
  lost: $localize`Elveszettnek jelölés`,
  available: $localize`Visszaállítás használatba`,
};

/** Retires an item, marks it lost, or brings it back, with a reason for the history. */
@Component({
  selector: 'bf-equipment-status-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ title }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <p class="note">{{ data.equipment.internalCode }} · {{ data.equipment.name }}</p>
        @if (data.status === 'lost' && data.equipment.currentAssignment) {
          <p class="note" i18n>A nyitott kiadás lezárul.</p>
        }
        <mat-form-field class="reason">
          <mat-label i18n>Indoklás</mat-label>
          <input matInput formControlName="reason" />
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()">{{ title }}</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: [
    DIALOG_STYLES,
    `
      .reason {
        width: 100%;
      }
    `,
  ],
})
export class EquipmentStatusDialog {
  protected readonly data = inject<StatusDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(EquipmentApi);
  protected readonly title = TITLES[this.data.status];
  protected readonly form = new FormGroup({
    reason: new FormControl('', { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<EquipmentDetail>(this.form, inject(MatDialogRef));

  protected save(): void {
    this.state.run(() =>
      this.api.changeStatus(this.data.equipment.id, {
        status: this.data.status,
        reason: this.form.controls.reason.value.trim() || null,
        version: this.data.equipment.version,
      }),
    );
  }
}
