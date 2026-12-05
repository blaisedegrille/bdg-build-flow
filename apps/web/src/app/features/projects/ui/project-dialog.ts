import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  type ValidatorFn,
  Validators,
} from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { PRIORITIES, type Priority, type Project } from '@buildflow/contracts';
import { catchError, debounceTime, distinctUntilChanged, of } from 'rxjs';
import { EmployeeOptions } from '../../../shared/data/employee-options';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { PRIORITY_LABELS } from '../../../shared/ui/labels';
import { CustomersApi } from '../../customers/data-access/customers.api';
import { ProjectsApi } from '../data-access/projects.api';

export interface ProjectDialogData {
  project: Project | null;
  /** Preselected customer, e.g. when opened from the customer page. */
  customer?: { id: string; name: string };
}

const optional = (v: string): string | null => (v.trim() === '' ? null : v.trim());
const text = (value: string | null | undefined, ...validators: ValidatorFn[]) =>
  new FormControl(value ?? '', { nonNullable: true, validators });

@Component({
  selector: 'bf-project-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatAutocompleteModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './project-dialog.html',
  styleUrl: '../../customers/ui/customer-dialog.scss',
})
export class ProjectDialog {
  protected readonly data = inject<ProjectDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(ProjectsApi);
  private readonly customersApi = inject(CustomersApi);
  protected readonly project = this.data.project;
  protected readonly priorities = PRIORITIES;
  protected readonly priorityLabels = PRIORITY_LABELS;

  protected readonly customer = signal<{ id: string; name: string } | null>(
    this.project?.customer ?? this.data.customer ?? null,
  );
  protected readonly customerSearch = new FormControl(this.customer()?.name ?? '', {
    nonNullable: true,
  });
  private readonly term = toSignal(
    this.customerSearch.valueChanges.pipe(debounceTime(250), distinctUntilChanged()),
    { initialValue: '' },
  );
  protected readonly customerOptions = rxResource({
    params: () => this.term(),
    stream: ({ params }) =>
      params.trim().length < 2 || params === this.customer()?.name
        ? of([])
        : this.customersApi.search(params.trim()).pipe(catchError(() => of([]))),
  });

  private readonly employees = toSignal(
    inject(EmployeeOptions)
      .active()
      .pipe(catchError(() => of([]))),
    { initialValue: [] },
  );
  /** Active employees, plus the current manager if they left (so the value still shows). */
  protected readonly managerOptions = computed(() => {
    const list = this.employees();
    const current = this.project?.manager;
    return current && !list.some((e) => e.id === current.id) ? [current, ...list] : list;
  });

  protected readonly form = new FormGroup({
    name: text(this.project?.name, Validators.required, Validators.maxLength(200)),
    description: text(this.project?.description, Validators.maxLength(10_000)),
    managerEmployeeId: new FormControl<string | null>(this.project?.manager?.id ?? null),
    priority: new FormControl<Priority>(this.project?.priority ?? 'normal', { nonNullable: true }),
    plannedStart: text(this.project?.plannedStart),
    plannedEnd: text(this.project?.plannedEnd),
    actualStart: text(this.project?.actualStart),
    actualEnd: text(this.project?.actualEnd),
    memberIds: new FormControl<string[]>([], { nonNullable: true }),
    siteAddress: new FormGroup({
      postalCode: text(this.project?.siteAddress.postalCode, Validators.maxLength(20)),
      city: text(this.project?.siteAddress.city, Validators.maxLength(100)),
      street: text(this.project?.siteAddress.street, Validators.maxLength(200)),
    }),
    siteContact: new FormGroup({
      name: text(this.project?.siteContact.name, Validators.maxLength(200)),
      phone: text(this.project?.siteContact.phone, Validators.maxLength(50)),
      email: text(this.project?.siteContact.email, Validators.email),
    }),
  });
  protected readonly state = new DialogSaveState<Project>(this.form, inject(MatDialogRef));
  protected readonly customerError = signal<string | null>(null);

  protected chooseCustomer(option: { id: string; name: string }): void {
    this.customer.set({ id: option.id, name: option.name });
    this.customerSearch.setValue(option.name, { emitEvent: false });
    this.customerError.set(null);
  }

  protected readonly displayCustomer = (c: { name: string } | string | null): string =>
    typeof c === 'string' ? c : (c?.name ?? '');

  protected customerInput(): void {
    // Typing again un-chooses the customer until an option is picked.
    if (this.customer() && this.customerSearch.value !== this.customer()?.name)
      this.customer.set(null);
  }

  protected save(): void {
    const customer = this.customer();
    if (!customer) {
      this.customerError.set($localize`Válassz ügyfelet a listából.`);
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const common = {
      name: v.name.trim(),
      customerId: customer.id,
      description: optional(v.description),
      managerEmployeeId: v.managerEmployeeId,
      priority: v.priority,
      plannedStart: v.plannedStart || null,
      plannedEnd: v.plannedEnd || null,
      siteAddress: {
        postalCode: optional(v.siteAddress.postalCode),
        city: optional(v.siteAddress.city),
        street: optional(v.siteAddress.street),
      },
      siteContact: {
        name: optional(v.siteContact.name),
        phone: optional(v.siteContact.phone),
        email: optional(v.siteContact.email),
      },
    };
    this.state.run(() =>
      this.project
        ? this.api.update(this.project.id, {
            ...common,
            version: this.project.version,
            actualStart: v.actualStart || null,
            actualEnd: v.actualEnd || null,
          })
        : this.api.create({ ...common, memberIds: v.memberIds }),
    );
  }
}
