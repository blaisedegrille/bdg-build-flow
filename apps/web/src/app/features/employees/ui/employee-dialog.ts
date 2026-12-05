import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { Store } from '@ngrx/store';
import { hasPermission, type Employee, type EmploymentType } from '@buildflow/contracts';
import type { Observable } from 'rxjs';
import { applyFieldErrors, generalErrorMessage, problemOf } from '../../../core/api/problem';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { EmployeesApi } from '../data-access/employees.api';
import { CostRates } from './cost-rates';

export interface EmployeeDialogData {
  employee: Employee | null;
}

const optional = (value: string): string | null => (value.trim() === '' ? null : value.trim());

@Component({
  selector: 'bf-employee-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
    CostRates,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      @if (data.employee) {
        <ng-container i18n>Munkatárs szerkesztése</ng-container>
      } @else {
        <ng-container i18n>Új munkatárs</ng-container>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (error()) {
          <p class="alert" role="alert">{{ error() }}</p>
        }
        <div class="grid">
          <mat-form-field class="wide">
            <mat-label i18n>Név</mat-label>
            <input matInput formControlName="fullName" autocomplete="off" />
            @if (form.controls.fullName.hasError('required')) {
              <mat-error i18n>Add meg a nevet.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Szakma</mat-label>
            <input matInput formControlName="trade" i18n-placeholder placeholder="pl. kőműves" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Foglalkoztatás</mat-label>
            <mat-select formControlName="employmentType">
              <mat-option value="employee" i18n>Alkalmazott</mat-option>
              <mat-option value="contractor" i18n>Alvállalkozó / vállalkozó</mat-option>
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Telefon</mat-label>
            <input matInput type="tel" formControlName="phone" autocomplete="off" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>E-mail</mat-label>
            <input matInput type="email" formControlName="email" autocomplete="off" />
            @if (form.controls.email.hasError('email')) {
              <mat-error i18n>Ez nem érvényes e-mail-cím.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Belépés napja</mat-label>
            <input matInput type="date" formControlName="hiredOn" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Kilépés napja</mat-label>
            <input matInput type="date" formControlName="leftOn" />
            @if (form.controls.leftOn.hasError('server')) {
              <mat-error>{{ form.controls.leftOn.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Megjegyzés</mat-label>
            <textarea matInput formControlName="notes" rows="3"></textarea>
          </mat-form-field>
          <mat-slide-toggle formControlName="isActive" class="wide" i18n>Aktív</mat-slide-toggle>
        </div>
        @if (data.employee && canSeeRates()) {
          <bf-cost-rates [employeeId]="data.employee.id" [canManage]="canManageRates()" />
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="saving()" i18n>Mentés</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 4px 16px;
      padding-top: 8px;
    }
    .wide {
      grid-column: 1 / -1;
    }
    .alert {
      padding: 12px 16px;
      border-radius: 8px;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
  `,
})
export class EmployeeDialog {
  protected readonly data = inject<EmployeeDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(EmployeesApi);
  private readonly dialogRef = inject<MatDialogRef<EmployeeDialog, Employee>>(MatDialogRef);

  private readonly grants = inject(Store).selectSignal(selectPermissions);
  protected readonly canSeeRates = computed(() => hasPermission(this.grants(), 'finance.read'));
  protected readonly canManageRates = computed(
    () =>
      hasPermission(this.grants(), 'finance.manage') &&
      hasPermission(this.grants(), 'employees.manage'),
  );
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = new FormGroup({
    fullName: new FormControl(this.data.employee?.fullName ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    trade: new FormControl(this.data.employee?.trade ?? '', { nonNullable: true }),
    employmentType: new FormControl<EmploymentType>(
      this.data.employee?.employmentType ?? 'employee',
      {
        nonNullable: true,
      },
    ),
    phone: new FormControl(this.data.employee?.phone ?? '', { nonNullable: true }),
    email: new FormControl(this.data.employee?.email ?? '', {
      nonNullable: true,
      validators: [Validators.email],
    }),
    hiredOn: new FormControl(this.data.employee?.hiredOn ?? '', { nonNullable: true }),
    leftOn: new FormControl(this.data.employee?.leftOn ?? '', { nonNullable: true }),
    notes: new FormControl(this.data.employee?.notes ?? '', { nonNullable: true }),
    isActive: new FormControl(this.data.employee?.isActive ?? true, { nonNullable: true }),
  });

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const body = {
      fullName: v.fullName.trim(),
      trade: optional(v.trade),
      employmentType: v.employmentType,
      phone: optional(v.phone),
      email: optional(v.email),
      hiredOn: optional(v.hiredOn),
      leftOn: optional(v.leftOn),
      notes: optional(v.notes),
      isActive: v.isActive,
    };
    const existing = this.data.employee;
    const request: Observable<Employee> = existing
      ? this.api.update(existing.id, { ...body, version: existing.version })
      : this.api.create(body);
    this.saving.set(true);
    this.error.set(null);
    request.subscribe({
      next: (employee) => this.dialogRef.close(employee),
      error: (error: unknown) => {
        this.saving.set(false);
        const problem = problemOf(error);
        const unmatched = applyFieldErrors(this.form, problem);
        if (unmatched.length > 0) this.error.set(unmatched.join(' '));
        else if (!problem?.errors?.length) this.error.set(generalErrorMessage(error));
      },
    });
  }
}
