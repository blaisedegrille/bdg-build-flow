import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { MaintenancePlan } from '@buildflow/contracts';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { EquipmentApi } from '../data-access/equipment.api';

export interface PlanDialogData {
  equipmentId: string;
  plan: MaintenancePlan | null;
}

/** A recurring maintenance or inspection; the next due date follows from the interval. */
@Component({
  selector: 'bf-plan-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      @if (data.plan) {
        <ng-container i18n>Karbantartási terv</ng-container>
      } @else {
        <ng-container i18n>Új karbantartási terv</ng-container>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field class="wide">
            <mat-label i18n>Megnevezés</mat-label>
            <input
              matInput
              formControlName="name"
              i18n-placeholder
              placeholder="pl. Éves érintésvédelmi felülvizsgálat"
            />
            @if (form.controls.name.invalid) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Gyakoriság</mat-label>
            <input matInput type="number" min="1" formControlName="intervalDays" />
            <span matTextSuffix i18n>nap</span>
            @if (form.controls.intervalDays.hasError('server')) {
              <mat-error>{{ form.controls.intervalDays.getError('server') }}</mat-error>
            } @else if (form.controls.intervalDays.invalid) {
              <mat-error i18n>1 és 3650 közötti egész szám.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Utoljára elvégezve</mat-label>
            <input matInput type="date" formControlName="lastDoneAt" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Következő esedékesség</mat-label>
            <input matInput type="date" formControlName="nextDueAt" />
            <mat-hint i18n>Üresen hagyva a gyakoriságból számolja.</mat-hint>
          </mat-form-field>
          <mat-checkbox formControlName="isActive" i18n>Aktív</mat-checkbox>
          <mat-form-field class="wide">
            <mat-label i18n>Megjegyzés</mat-label>
            <textarea matInput formControlName="notes" rows="2"></textarea>
          </mat-form-field>
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        @if (data.plan) {
          <button mat-button type="button" class="danger" (click)="remove()" i18n>Törlés</button>
        }
        <span class="spacer"></span>
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Mentés</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: [
    DIALOG_STYLES,
    `
      .spacer {
        flex: 1;
      }
      .danger {
        color: var(--mat-sys-error);
      }
    `,
  ],
})
export class PlanDialog {
  protected readonly data = inject<PlanDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(EquipmentApi);
  private readonly ref = inject<MatDialogRef<PlanDialog, MaintenancePlan[] | true>>(MatDialogRef);

  protected readonly form = new FormGroup({
    name: new FormControl(this.data.plan?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    intervalDays: new FormControl<number | null>(this.data.plan?.intervalDays ?? 365, {
      validators: [Validators.required, Validators.min(1), Validators.max(3650)],
    }),
    lastDoneAt: new FormControl(this.data.plan?.lastDoneAt ?? '', { nonNullable: true }),
    nextDueAt: new FormControl(this.data.plan?.nextDueAt ?? '', { nonNullable: true }),
    isActive: new FormControl(this.data.plan?.isActive ?? true, { nonNullable: true }),
    notes: new FormControl(this.data.plan?.notes ?? '', { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<MaintenancePlan[] | true>(this.form, this.ref);

  protected save(): void {
    const v = this.form.getRawValue();
    const plan = this.data.plan;
    // A changed interval or last date recomputes the due date unless it was edited too;
    // otherwise the due date stays as it was.
    const dueEdited = !plan || v.nextDueAt !== (plan.nextDueAt ?? '');
    const basisChanged =
      !!plan &&
      (v.intervalDays !== plan.intervalDays || (v.lastDoneAt || null) !== plan.lastDoneAt);
    const nextDueAt = dueEdited
      ? v.nextDueAt || null
      : basisChanged
        ? null
        : (plan?.nextDueAt ?? null);
    this.state.run(() =>
      this.api.savePlan(this.data.equipmentId, plan?.id ?? null, {
        name: v.name.trim(),
        intervalDays: v.intervalDays,
        lastDoneAt: v.lastDoneAt || null,
        nextDueAt,
        isActive: v.isActive,
        notes: v.notes.trim() || null,
        ...(plan ? { version: plan.version } : {}),
      }),
    );
  }

  protected remove(): void {
    const plan = this.data.plan;
    if (!plan) return;
    this.api.removePlan(this.data.equipmentId, plan.id).subscribe({
      next: () => this.ref.close(true),
      error: () => this.state.error.set($localize`A terv nem törölhető.`),
    });
  }
}
