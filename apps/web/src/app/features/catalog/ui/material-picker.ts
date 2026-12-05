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

export interface MaterialRef {
  id: string;
  sku: string;
  name: string;
  unitCode: string;
}

/** Material search box (name or SKU) bound to a `FormControl<MaterialRef | null>`. */
@Component({
  selector: 'bf-material-picker',
  imports: [ReactiveFormsModule, MatAutocompleteModule, MatFormFieldModule, MatInputModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-form-field subscriptSizing="dynamic">
      <mat-label i18n>Anyag</mat-label>
      <input
        matInput
        [formControl]="text"
        [matAutocomplete]="auto"
        (input)="typed()"
        (blur)="control().markAsTouched()"
        i18n-placeholder
        placeholder="Név vagy cikkszám"
      />
      <mat-autocomplete
        #auto="matAutocomplete"
        [displayWith]="display"
        (optionSelected)="choose($event.option.value)"
      >
        @for (m of options.value() ?? []; track m.id) {
          <mat-option [value]="m">
            {{ m.name }} <span class="secondary">· {{ m.sku }} · {{ m.unitCode }}</span>
          </mat-option>
        }
      </mat-autocomplete>
      @if (control().invalid && control().touched) {
        <mat-error i18n>Válassz anyagot a listából.</mat-error>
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
    .secondary {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class MaterialPicker implements OnInit {
  readonly control = input.required<FormControl<MaterialRef | null>>();
  private readonly api = inject(CatalogApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly text = new FormControl('', { nonNullable: true });
  private readonly started = signal(false);
  private readonly term = toSignal(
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
      params.length < 2 ? of([]) : this.api.searchMaterials(params).pipe(catchError(() => of([]))),
  });

  ngOnInit(): void {
    const v = this.control().value;
    this.text.setValue(v ? `${v.name}` : '', { emitEvent: false });
    if (this.control().disabled) this.text.disable();
    // Follow values set from outside, e.g. a form filled after loading.
    this.control()
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((m) => {
        if (m) this.text.setValue(m.name, { emitEvent: false });
      });
  }

  protected readonly display = (v: MaterialRef | string | null): string =>
    typeof v === 'string' ? v : (v?.name ?? '');

  protected typed(): void {
    this.started.set(true);
    if (this.control().value) this.control().setValue(null);
    this.control().markAsDirty();
  }

  protected choose(m: MaterialRef): void {
    this.control().setValue({ id: m.id, sku: m.sku, name: m.name, unitCode: m.unitCode });
    this.text.setValue(m.name, { emitEvent: false });
  }
}
