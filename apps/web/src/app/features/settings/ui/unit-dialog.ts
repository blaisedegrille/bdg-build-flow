import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { UNIT_DIMENSIONS, type Unit, type UnitDimension } from '@buildflow/contracts';
import { SettingsApi } from '../data-access/settings.api';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { DIMENSION_LABELS } from './reference-labels';

@Component({
  selector: 'bf-unit-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      @if (unit) {
        <ng-container i18n>Mértékegység szerkesztése</ng-container>
      } @else {
        <ng-container i18n>Új mértékegység</ng-container>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field>
            <mat-label i18n>Megnevezés</mat-label>
            <input
              matInput
              formControlName="name"
              i18n-placeholder
              placeholder="pl. négyzetméter"
            />
            @if (form.controls.name.hasError('required')) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Jel</mat-label>
            <input matInput formControlName="symbol" i18n-placeholder placeholder="pl. m²" />
            @if (form.controls.symbol.hasError('required')) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Kód</mat-label>
            <input matInput formControlName="code" placeholder="m2" />
            <mat-hint i18n>Kisbetű, szám, _ ; később nem módosítható.</mat-hint>
            @if (form.controls.code.hasError('pattern')) {
              <mat-error i18n>Csak kisbetű, szám és _ (max. 16).</mat-error>
            } @else if (form.controls.code.hasError('server')) {
              <mat-error>{{ form.controls.code.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Mennyiség típusa</mat-label>
            <mat-select formControlName="dimension">
              @for (d of dimensions; track d) {
                <mat-option [value]="d">{{ dimensionLabels[d] }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-slide-toggle formControlName="allowsDecimal" class="wide" i18n
            >Tört mennyiség megengedett (pl. 2,5 m²)</mat-slide-toggle
          >
          @if (unit) {
            <mat-slide-toggle formControlName="isActive" class="wide" i18n>Aktív</mat-slide-toggle>
          }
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
export class UnitDialog {
  protected readonly unit = inject<Unit | null>(MAT_DIALOG_DATA);
  private readonly api = inject(SettingsApi);
  protected readonly dimensions = UNIT_DIMENSIONS;
  protected readonly dimensionLabels = DIMENSION_LABELS;

  protected readonly form = new FormGroup({
    code: new FormControl(
      { value: this.unit?.code ?? '', disabled: !!this.unit },
      {
        nonNullable: true,
        validators: [Validators.required, Validators.pattern(/^[a-z0-9_]{1,16}$/)],
      },
    ),
    name: new FormControl(this.unit?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(50)],
    }),
    symbol: new FormControl(this.unit?.symbol ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(10)],
    }),
    dimension: new FormControl<UnitDimension>(this.unit?.dimension ?? 'count', {
      nonNullable: true,
    }),
    allowsDecimal: new FormControl(this.unit?.allowsDecimal ?? true, { nonNullable: true }),
    isActive: new FormControl(this.unit?.isActive ?? true, { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<Unit>(this.form, inject(MatDialogRef));

  protected save(): void {
    const v = this.form.getRawValue();
    this.state.run(() =>
      this.unit
        ? this.api.updateUnit(this.unit.id, {
            version: this.unit.version,
            name: v.name,
            symbol: v.symbol,
            dimension: v.dimension,
            allowsDecimal: v.allowsDecimal,
            isActive: v.isActive,
          })
        : this.api.createUnit({
            code: v.code,
            name: v.name,
            symbol: v.symbol,
            dimension: v.dimension,
            allowsDecimal: v.allowsDecimal,
          }),
    );
  }
}
