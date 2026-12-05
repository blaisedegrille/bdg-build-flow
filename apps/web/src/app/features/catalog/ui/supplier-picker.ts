import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type OnInit,
  inject,
  input,
  signal,
} from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { catchError, debounceTime, distinctUntilChanged, map, of } from 'rxjs';
import { CatalogApi } from '../data-access/catalog.api';

export interface SupplierRef {
  id: string;
  name: string;
}

/** Supplier search box bound to a `FormControl<SupplierRef | null>`; typing clears the choice. */
@Component({
  selector: 'bf-supplier-picker',
  imports: [ReactiveFormsModule, MatAutocompleteModule, MatFormFieldModule, MatInputModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-form-field>
      <mat-label>{{ label() }}</mat-label>
      <input
        matInput
        [formControl]="text"
        [matAutocomplete]="auto"
        (input)="typed()"
        (blur)="blurred()"
        i18n-placeholder
        placeholder="Kezdd el gépelni a nevét"
      />
      <mat-autocomplete
        #auto="matAutocomplete"
        [displayWith]="display"
        (optionSelected)="choose($event.option.value)"
      >
        @for (s of options.value() ?? []; track s.id) {
          <mat-option [value]="s">{{ s.name }}</mat-option>
        }
      </mat-autocomplete>
      @if (control().hasError('required') && control().touched) {
        <mat-error i18n>Válassz szállítót a listából.</mat-error>
      } @else if (control().hasError('server')) {
        <mat-error>{{ control().getError('server') }}</mat-error>
      }
    </mat-form-field>
  `,
  styles: `
    :host {
      display: block;
    }
    mat-form-field {
      width: 100%;
    }
  `,
})
export class SupplierPicker implements OnInit {
  readonly control = input.required<FormControl<SupplierRef | null>>();
  readonly label = input($localize`Szállító`);
  private readonly api = inject(CatalogApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly text = new FormControl('', { nonNullable: true });
  private readonly started = signal(false);
  private readonly term = toSignal(
    // Picking an option briefly writes the option object into the text control.
    this.text.valueChanges.pipe(
      map((v: unknown) => (typeof v === 'string' ? v : '')),
      debounceTime(250),
      distinctUntilChanged(),
    ),
    { initialValue: '' },
  );
  protected readonly options = rxResource({
    params: () => (this.started() ? this.term().trim() : ''),
    stream: ({ params }) =>
      params.length < 2 || params === this.control().value?.name
        ? of([])
        : this.api.searchSuppliers(params).pipe(catchError(() => of([]))),
  });

  ngOnInit(): void {
    this.text.setValue(this.control().value?.name ?? '', { emitEvent: false });
    if (this.control().disabled) this.text.disable();
    // Follow values set from outside, e.g. a form filled after loading.
    this.control()
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((m) => {
        if (m) this.text.setValue(m.name, { emitEvent: false });
      });
  }

  protected readonly display = (v: SupplierRef | string | null): string =>
    typeof v === 'string' ? v : (v?.name ?? '');

  protected typed(): void {
    this.started.set(true);
    if (this.control().value) this.control().setValue(null);
    this.control().markAsDirty();
  }

  protected blurred(): void {
    this.control().markAsTouched();
  }

  protected choose(s: SupplierRef): void {
    this.control().setValue({ id: s.id, name: s.name });
    this.text.setValue(s.name, { emitEvent: false });
  }
}
