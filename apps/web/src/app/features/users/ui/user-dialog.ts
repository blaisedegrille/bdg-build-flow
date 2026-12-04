import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import {
  type CreateUserResponse,
  type Employee,
  type RoleDetail,
  type UserDetail,
  hasPermission,
} from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import {
  type Observable,
  debounceTime,
  distinctUntilChanged,
  map,
  of,
  switchMap,
  catchError,
} from 'rxjs';
import { applyFieldErrors, generalErrorMessage, problemOf } from '../../../core/api/problem';
import { selectPermissions, selectUser } from '../../../store/auth/auth.feature';
import { EmployeesApi } from '../../employees/data-access/employees.api';
import { UsersApi } from '../data-access/users.api';

export interface UserDialogData {
  user: UserDetail | null;
  roles: RoleDetail[];
}

export type UserDialogResult =
  | { kind: 'created'; response: CreateUserResponse }
  | { kind: 'updated'; user: UserDetail }
  | { kind: 'password-link'; user: UserDetail };

/** Short Hungarian descriptions of the system roles, shown next to the checkboxes. */
const ROLE_HINTS: Record<string, string> = {
  owner: $localize`Teljes hozzáférés, a cég tulajdonosa`,
  admin: $localize`Felhasználók, törzsadatok és beállítások`,
  project_manager: $localize`Projektek, ajánlatok, feladatok, kalkulációk`,
  worker: $localize`Saját projektek, feladatok és munkalapok`,
  accountant: $localize`Pénzügyek, ajánlatok, számlák`,
  viewer: $localize`Csak megtekintés, pénzügyek nélkül`,
};

@Component({
  selector: 'bf-user-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatCheckboxModule,
    MatSlideToggleModule,
    MatAutocompleteModule,
    MatIconModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './user-dialog.html',
  styles: `
    form {
      display: contents;
    }
    .fields {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 8px;
    }
    fieldset {
      border: 0;
      margin: 8px 0;
      padding: 0;
    }
    legend {
      font: var(--mat-sys-title-small);
      margin-bottom: 4px;
    }
    .role {
      display: flex;
      flex-direction: column;
    }
    .role-hint {
      margin: -8px 0 4px 52px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .alert {
      padding: 12px 16px;
      border-radius: 8px;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .error-text {
      color: var(--mat-sys-error);
      font: var(--mat-sys-body-small);
    }
    .spacer {
      flex: 1;
    }
  `,
})
export class UserDialog {
  protected readonly data = inject<UserDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(UsersApi);
  private readonly employeesApi = inject(EmployeesApi);
  private readonly dialogRef = inject<MatDialogRef<UserDialog, UserDialogResult>>(MatDialogRef);
  private readonly store = inject(Store);

  private readonly grants = this.store.selectSignal(selectPermissions);
  private readonly me = this.store.selectSignal(selectUser);
  protected readonly canPickEmployee = computed(() =>
    hasPermission(this.grants(), 'employees.read'),
  );
  protected readonly actorIsOwner = computed(() => this.me()?.roles.includes('owner') ?? false);
  protected readonly isSelf = computed(() => this.data.user?.id === this.me()?.id);

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly roleHints = ROLE_HINTS;

  protected readonly form = new FormGroup({
    email: new FormControl(this.data.user?.email ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
    fullName: new FormControl(this.data.user?.fullName ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    roleKeys: new FormControl<string[]>(this.data.user?.roles.map((r) => r.key) ?? [], {
      nonNullable: true,
      validators: [Validators.required],
    }),
    employee: new FormControl<Employee | string | null>(null),
    isActive: new FormControl(this.data.user?.isActive ?? true, { nonNullable: true }),
  });

  /** The currently linked employee, loaded for display when editing. */
  private readonly linkedEmployee = rxResource({
    params: () => (this.canPickEmployee() ? this.data.user?.employeeId : undefined) ?? undefined,
    stream: ({ params }) => this.employeesApi.get(params),
  });

  private readonly employeeInput = toSignal(this.form.controls.employee.valueChanges, {
    initialValue: null,
  });

  protected readonly employeeOptions = toSignal(
    toObservable(this.employeeInput).pipe(
      map((value) => (typeof value === 'string' ? value.trim() : '')),
      debounceTime(250),
      distinctUntilChanged(),
      switchMap((search): Observable<Employee[]> =>
        this.canPickEmployee()
          ? this.employeesApi
              .list({
                page: 1,
                pageSize: 10,
                filters: { active: 'true', ...(search ? { search } : {}) },
              })
              .pipe(
                map((r) => r.data),
                catchError(() => of([])),
              )
          : of([]),
      ),
    ),
    { initialValue: [] },
  );

  constructor() {
    if (this.data.user) this.form.controls.email.disable();
    // Show the linked employee's name once loaded.
    toObservable(this.linkedEmployee.value).subscribe((employee) => {
      if (employee && this.form.controls.employee.value === null) {
        this.form.controls.employee.setValue(employee, { emitEvent: false });
      }
    });
  }

  protected employeeName = (value: Employee | string | null): string =>
    typeof value === 'string' ? value : (value?.fullName ?? '');

  protected roleChecked(key: string): boolean {
    return this.form.controls.roleKeys.value.includes(key);
  }

  /** Only owners may grant or take away the owner role (the API enforces this too). */
  protected roleDisabled(role: RoleDetail): boolean {
    if (role.key === 'owner' && !this.actorIsOwner()) return true;
    return role.key === 'owner' && this.isSelf();
  }

  protected toggleRole(key: string, checked: boolean): void {
    const current = this.form.controls.roleKeys.value;
    this.form.controls.roleKeys.setValue(
      checked ? [...current, key] : current.filter((k) => k !== key),
    );
    this.form.controls.roleKeys.markAsTouched();
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const employee = typeof v.employee === 'object' && v.employee ? v.employee : null;
    if (typeof v.employee === 'string' && v.employee.trim() !== '') {
      this.error.set($localize`Válassz munkatársat a listából, vagy hagyd üresen a mezőt.`);
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    const existing = this.data.user;
    const request: Observable<UserDialogResult> = existing
      ? this.api
          .update(existing.id, {
            version: existing.version,
            fullName: v.fullName.trim(),
            roleKeys: v.roleKeys,
            employeeId: employee?.id ?? null,
            isActive: v.isActive,
          })
          .pipe(map((user) => ({ kind: 'updated' as const, user })))
      : this.api
          .create({
            email: v.email.trim(),
            fullName: v.fullName.trim(),
            roleKeys: v.roleKeys,
            employeeId: employee?.id ?? null,
          })
          .pipe(map((response) => ({ kind: 'created' as const, response })));
    request.subscribe({
      next: (result) => this.dialogRef.close(result),
      error: (error: unknown) => this.fail(error),
    });
  }

  protected requestPasswordLink(): void {
    const user = this.data.user;
    if (user) this.dialogRef.close({ kind: 'password-link', user });
  }

  private fail(error: unknown): void {
    this.saving.set(false);
    const problem = problemOf(error);
    const unmatched = applyFieldErrors(this.form, problem);
    if (unmatched.length > 0) this.error.set(unmatched.join(' '));
    else if (!problem?.errors?.length) this.error.set(generalErrorMessage(error));
  }
}
