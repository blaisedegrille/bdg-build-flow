import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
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
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { EquipmentApi } from '../data-access/equipment.api';
import { CONDITION_LABELS } from './equipment-labels';

/** Takes an item back and records the condition it came back in. */
@Component({
  selector: 'bf-return-dialog',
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
    <h2 mat-dialog-title i18n>Visszavétel</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <p class="note">{{ data.internalCode }} · {{ data.name }}</p>
        <div class="grid">
          <mat-form-field class="wide">
            <mat-label i18n>Állapot visszavételkor</mat-label>
            <mat-select formControlName="condition">
              @for (c of conditions; track c) {
                <mat-option [value]="c">{{ conditionLabels[c] }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Megjegyzés</mat-label>
            <textarea matInput formControlName="notes" rows="2"></textarea>
          </mat-form-field>
        </div>
        @if (
          form.controls.condition.value === 'poor' || form.controls.condition.value === 'unusable'
        ) {
          <p class="note" i18n>Sérülés esetén a visszavétel után rögzíts kárbejelentést.</p>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Visszavétel</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: DIALOG_STYLES,
})
export class ReturnDialog {
  protected readonly data = inject<EquipmentDetail>(MAT_DIALOG_DATA);
  private readonly api = inject(EquipmentApi);
  protected readonly conditions = EQUIPMENT_CONDITIONS;
  protected readonly conditionLabels = CONDITION_LABELS;
  protected readonly form = new FormGroup({
    condition: new FormControl<EquipmentCondition>(this.data.condition, { nonNullable: true }),
    notes: new FormControl('', { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<EquipmentDetail>(this.form, inject(MatDialogRef));

  protected save(): void {
    const v = this.form.getRawValue();
    this.state.run(() =>
      this.api.returnItem(this.data.id, {
        condition: v.condition,
        notes: v.notes.trim() || null,
        version: this.data.version,
      }),
    );
  }
}
