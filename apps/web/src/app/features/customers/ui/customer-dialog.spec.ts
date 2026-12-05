import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { FormArray, FormControl, FormGroup } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import type { Customer } from '@buildflow/contracts';
import { provideIcons } from '../../../core/ui/icons';
import { CustomerDialog } from './customer-dialog';

const existing: Customer = {
  id: 'c1',
  type: 'company',
  name: 'Példa Kft.',
  taxNumber: null,
  euVatNumber: null,
  registrationNumber: null,
  email: null,
  phone: null,
  billingAddress: { postalCode: null, city: null, street: null, country: 'HU' },
  notes: null,
  isActive: true,
  contacts: [
    { id: 'k1', name: 'Első', role: null, email: null, phone: null, isPrimary: false },
    { id: 'k2', name: 'Második', role: null, email: null, phone: null, isPrimary: true },
  ],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  version: 3,
};

describe('CustomerDialog', () => {
  function render(data: Customer | null) {
    const close = vi.fn();
    TestBed.configureTestingModule({
      imports: [CustomerDialog],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideIcons(),
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close, disableClose: false } },
      ],
    });
    const fixture = TestBed.createComponent(CustomerDialog);
    fixture.detectChanges();
    return { fixture, http: TestBed.inject(HttpTestingController), close };
  }

  // Protected members are reached through a narrow view of the component.
  interface View {
    form: FormGroup & {
      controls: { contacts: FormArray<FormGroup>; primaryIndex: FormControl<number> };
    };
    addContact(): void;
    removeContact(index: number): void;
    save(): void;
  }
  const view = (c: CustomerDialog): View => c as unknown as View;

  it('sends trimmed values, nulls for blanks and one primary contact', () => {
    const { fixture, http } = render(null);
    const c = view(fixture.componentInstance);
    c.form.patchValue({ name: '  Kovács János ', phone: ' ' });
    c.addContact();
    c.addContact();
    c.form.controls.contacts.at(0).patchValue({ name: 'Anna' });
    c.form.controls.contacts.at(1).patchValue({ name: 'Béla', email: 'bela@pelda.hu' });
    c.form.controls.primaryIndex.setValue(1);
    c.save();

    const req = http.expectOne('/api/v1/customers');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toMatchObject({
      type: 'individual',
      name: 'Kovács János',
      phone: null,
      contacts: [
        { name: 'Anna', isPrimary: false },
        { name: 'Béla', email: 'bela@pelda.hu', isPrimary: true },
      ],
    });
    expect(req.request.body.contacts[0]).not.toHaveProperty('id');
  });

  it('keeps the primary contact when an earlier contact is removed', () => {
    const { fixture, http } = render(existing);
    const c = view(fixture.componentInstance);
    expect(c.form.controls.primaryIndex.value).toBe(1);
    c.removeContact(0);
    expect(c.form.controls.primaryIndex.value).toBe(0);
    c.save();

    const req = http.expectOne('/api/v1/customers/c1');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toMatchObject({
      version: 3,
      contacts: [{ id: 'k2', name: 'Második', isPrimary: true }],
    });
  });
});
