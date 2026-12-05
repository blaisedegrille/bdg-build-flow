import { TextFieldModule } from '@angular/cdk/text-field';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type { CostEstimate } from '@buildflow/contracts';
import { catchError, of } from 'rxjs';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { SettingsApi } from '../../settings/data-access/settings.api';
import { EstimatesApi } from '../data-access/estimates.api';

/** Name, VAT rate and notes of the draft. */
@Component({
  selector: 'bf-estimate-settings-dialog',
  imports: [
    ReactiveFormsModule,
    TextFieldModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title i18n>Költségvetés adatai</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field class="wide">
            <mat-label i18n>Megnevezés</mat-label>
            <input matInput formControlName="name" />
            @if (form.controls.name.hasError('required')) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>ÁFA-kulcs</mat-label>
            <mat-select formControlName="vatRateId">
              @for (v of vatRates(); track v.id) {
                <mat-option [value]="v.id">{{ v.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Megjegyzés (a dokumentumra kerül)</mat-label>
            <textarea
              matInput
              formControlName="notes"
              cdkTextareaAutosize
              cdkAutosizeMinRows="2"
              cdkAutosizeMaxRows="8"
            ></textarea>
          </mat-form-field>
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Mentés</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: DIALOG_STYLES,
})
export class EstimateSettingsDialog {
  private readonly estimate = inject<CostEstimate>(MAT_DIALOG_DATA);
  private readonly api = inject(EstimatesApi);
  protected readonly vatRates = toSignal(
    inject(SettingsApi)
      .vatRates()
      .pipe(catchError(() => of([]))),
    { initialValue: [] },
  );
  protected readonly form = new FormGroup({
    name: new FormControl(this.estimate.name, {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(300)],
    }),
    vatRateId: new FormControl<string | null>(this.estimate.revision.vatRateId),
    notes: new FormControl(this.estimate.revision.notes ?? '', { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<CostEstimate>(this.form, inject(MatDialogRef));

  protected save(): void {
    const v = this.form.getRawValue();
    this.state.run(() =>
      this.api.update(this.estimate.id, {
        version: this.estimate.revision.version,
        name: v.name.trim(),
        ...(v.vatRateId ? { vatRateId: v.vatRateId } : {}),
        notes: v.notes.trim() || null,
      }),
    );
  }
}
