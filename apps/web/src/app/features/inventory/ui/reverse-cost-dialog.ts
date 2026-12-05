import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { CostEntry } from '@buildflow/contracts';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { MoneyPipe } from '../../../shared/format/decimal';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { InventoryApi } from '../data-access/inventory.api';

export interface ReverseCostData {
  projectId: string;
  entry: CostEntry;
}

/** Reverses a manual cost entry with an opposite entry; the original stays in the ledger. */
@Component({
  selector: 'bf-reverse-cost-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MoneyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title i18n>Költségtétel sztornózása</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <p class="note">{{ data.entry.description }} · {{ data.entry.amountNet | bfMoney }}</p>
        <mat-form-field class="reason">
          <mat-label i18n>A sztornó oka</mat-label>
          <input matInput formControlName="reason" />
          @if (form.controls.reason.invalid) {
            <mat-error i18n>Kötelező.</mat-error>
          }
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Sztornó</button>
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
export class ReverseCostDialog {
  protected readonly data = inject<ReverseCostData>(MAT_DIALOG_DATA);
  private readonly api = inject(InventoryApi);
  protected readonly form = new FormGroup({
    reason: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(500)],
    }),
  });
  protected readonly state = new DialogSaveState<CostEntry>(this.form, inject(MatDialogRef));

  protected save(): void {
    this.state.run(() =>
      this.api.reverseCost(
        this.data.projectId,
        this.data.entry.id,
        this.form.controls.reason.value.trim(),
      ),
    );
  }
}
