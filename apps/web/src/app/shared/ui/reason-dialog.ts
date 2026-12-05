import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { DIALOG_STYLES } from './dialog-styles';

export interface ReasonData {
  title: string;
  message: string;
  label: string;
  confirm: string;
}

/** Asks for a reason (rejecting, reopening, voiding); closes with the trimmed text. */
@Component({
  selector: 'bf-reason-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <form [formGroup]="form" (ngSubmit)="done()" novalidate>
      <mat-dialog-content>
        <p class="note">{{ data.message }}</p>
        <mat-form-field class="reason">
          <mat-label>{{ data.label }}</mat-label>
          <textarea matInput rows="3" [formControl]="reason" cdkFocusInitial></textarea>
          @if (reason.invalid) {
            <mat-error i18n>Kötelező.</mat-error>
          }
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit">{{ data.confirm }}</button>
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
export class ReasonDialog {
  protected readonly data = inject<ReasonData>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<ReasonDialog, string>>(MatDialogRef);
  protected readonly reason = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(1000)],
  });
  /** A form directive makes `ngSubmit` fire (and stops the browser's own submit). */
  protected readonly form = new FormGroup({ reason: this.reason });

  protected done(): void {
    if (this.reason.invalid || !this.reason.value.trim()) {
      this.reason.markAsTouched();
      return;
    }
    this.ref.close(this.reason.value.trim());
  }
}
