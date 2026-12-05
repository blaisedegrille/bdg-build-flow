import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { RATE_BASES, type EquipmentRateCard, type RateBasis } from '@buildflow/contracts';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { decimalToInput, parseDecimalInput } from '../../../shared/format/decimal';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { CatalogApi } from '../data-access/catalog.api';
import { RATE_BASIS_LABELS } from './catalog-labels';
import { localToday } from './price-dialog';

const CODE = /^[\p{L}\p{N}][\p{L}\p{N}._\-/]*$/u;

@Component({
  selector: 'bf-rate-card-dialog',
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
      @if (card) {
        <ng-container i18n>Gépdíj szerkesztése</ng-container>
      } @else {
        <ng-container i18n>Új gépdíj</ng-container>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field>
            <mat-label i18n>Kód</mat-label>
            <input matInput formControlName="code" placeholder="KEVERO" />
            @if (form.controls.code.hasError('pattern')) {
              <mat-error i18n>Betű, szám, . _ - /</mat-error>
            } @else if (form.controls.code.hasError('server')) {
              <mat-error>{{ form.controls.code.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Megnevezés</mat-label>
            <input matInput formControlName="name" i18n-placeholder placeholder="pl. Betonkeverő" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Díj (nettó)</mat-label>
            <input matInput formControlName="rate" inputmode="decimal" />
            <span matTextSuffix>Ft</span>
            @if (form.controls.rate.invalid) {
              <mat-error i18n>Szám, legfeljebb 4 tizedes.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Elszámolás</mat-label>
            <mat-select formControlName="rateBasis">
              @for (b of bases; track b) {
                <mat-option [value]="b">/ {{ basisLabels[b] }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Érvényes ettől</mat-label>
            <input matInput type="date" formControlName="validFrom" />
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Megjegyzés</mat-label>
            <input matInput formControlName="notes" />
          </mat-form-field>
          @if (card) {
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
export class RateCardDialog {
  protected readonly card = inject<EquipmentRateCard | null>(MAT_DIALOG_DATA);
  private readonly api = inject(CatalogApi);
  protected readonly bases = RATE_BASES;
  protected readonly basisLabels = RATE_BASIS_LABELS;

  protected readonly form = new FormGroup({
    code: new FormControl(this.card?.code ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(30), Validators.pattern(CODE)],
    }),
    name: new FormControl(this.card?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    rate: new FormControl(decimalToInput(this.card?.rate ?? ''), {
      nonNullable: true,
      validators: [Validators.required, decimalValidator(4)],
    }),
    rateBasis: new FormControl<RateBasis>(this.card?.rateBasis ?? 'day', { nonNullable: true }),
    validFrom: new FormControl(this.card?.validFrom ?? localToday(), { nonNullable: true }),
    notes: new FormControl(this.card?.notes ?? '', { nonNullable: true }),
    isActive: new FormControl(this.card?.isActive ?? true, { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<EquipmentRateCard>(
    this.form,
    inject(MatDialogRef),
  );

  protected save(): void {
    const v = this.form.getRawValue();
    this.state.run(() =>
      this.api.saveRateCard(this.card?.id ?? null, {
        code: v.code.trim(),
        name: v.name.trim(),
        rate: parseDecimalInput(v.rate)!,
        rateBasis: v.rateBasis,
        validFrom: v.validFrom || undefined,
        notes: v.notes.trim() || null,
        isActive: v.isActive,
        ...(this.card ? { version: this.card.version } : {}),
      }),
    );
  }
}
