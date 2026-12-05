import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import {
  FormArray,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  type ValidatorFn,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import type { Customer, CustomerContact, CustomerType } from '@buildflow/contracts';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { CustomersApi } from '../data-access/customers.api';

const optional = (v: string): string | null => (v.trim() === '' ? null : v.trim());
const text = (value: string | null | undefined, ...validators: ValidatorFn[]) =>
  new FormControl(value ?? '', { nonNullable: true, validators });

function contactGroup(c?: Partial<CustomerContact>) {
  return new FormGroup({
    id: new FormControl<string | null>(c?.id ?? null),
    name: text(c?.name, Validators.required, Validators.maxLength(200)),
    role: text(c?.role, Validators.maxLength(100)),
    email: text(c?.email, Validators.email),
    phone: text(c?.phone, Validators.maxLength(50)),
  });
}

@Component({
  selector: 'bf-customer-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatInputModule,
    MatIconModule,
    MatRadioModule,
    MatSlideToggleModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './customer-dialog.html',
  styleUrl: './customer-dialog.scss',
})
export class CustomerDialog {
  protected readonly customer = inject<Customer | null>(MAT_DIALOG_DATA);
  private readonly api = inject(CustomersApi);

  protected readonly form = new FormGroup({
    type: new FormControl<CustomerType>(this.customer?.type ?? 'individual', { nonNullable: true }),
    name: text(this.customer?.name, Validators.required, Validators.maxLength(200)),
    taxNumber: text(this.customer?.taxNumber, Validators.maxLength(30)),
    euVatNumber: text(this.customer?.euVatNumber, Validators.maxLength(20)),
    registrationNumber: text(this.customer?.registrationNumber, Validators.maxLength(30)),
    email: text(this.customer?.email, Validators.email),
    phone: text(this.customer?.phone, Validators.maxLength(50)),
    billingAddress: new FormGroup({
      postalCode: text(this.customer?.billingAddress.postalCode, Validators.maxLength(20)),
      city: text(this.customer?.billingAddress.city, Validators.maxLength(100)),
      street: text(this.customer?.billingAddress.street, Validators.maxLength(200)),
      country: text(
        this.customer?.billingAddress.country ?? 'HU',
        Validators.required,
        Validators.pattern(/^[A-Z]{2}$/),
      ),
    }),
    notes: text(this.customer?.notes, Validators.maxLength(10_000)),
    isActive: new FormControl(this.customer?.isActive ?? true, { nonNullable: true }),
    contacts: new FormArray((this.customer?.contacts ?? []).map((c) => contactGroup(c))),
    primaryIndex: new FormControl(
      Math.max(0, this.customer?.contacts.findIndex((c) => c.isPrimary) ?? 0),
      { nonNullable: true },
    ),
  });
  protected readonly state = new DialogSaveState<Customer>(this.form, inject(MatDialogRef));

  protected get contacts(): FormArray<ReturnType<typeof contactGroup>> {
    return this.form.controls.contacts;
  }

  protected addContact(): void {
    this.contacts.push(contactGroup());
  }

  protected removeContact(index: number): void {
    this.contacts.removeAt(index);
    const primary = this.form.controls.primaryIndex;
    if (primary.value >= index && primary.value > 0) primary.setValue(primary.value - 1);
  }

  protected save(): void {
    const v = this.form.getRawValue();
    const body = {
      type: v.type,
      name: v.name.trim(),
      taxNumber: optional(v.taxNumber),
      euVatNumber: optional(v.euVatNumber),
      registrationNumber: optional(v.registrationNumber),
      email: optional(v.email),
      phone: optional(v.phone),
      billingAddress: {
        postalCode: optional(v.billingAddress.postalCode),
        city: optional(v.billingAddress.city),
        street: optional(v.billingAddress.street),
        country: v.billingAddress.country,
      },
      notes: optional(v.notes),
      contacts: v.contacts.map((c, i) => ({
        ...(c.id ? { id: c.id } : {}),
        name: c.name.trim(),
        role: optional(c.role),
        email: optional(c.email),
        phone: optional(c.phone),
        isPrimary: i === v.primaryIndex,
      })),
    };
    this.state.run(() =>
      this.customer
        ? this.api.update(this.customer.id, {
            ...body,
            version: this.customer.version,
            isActive: v.isActive,
          })
        : this.api.create(body),
    );
  }
}
