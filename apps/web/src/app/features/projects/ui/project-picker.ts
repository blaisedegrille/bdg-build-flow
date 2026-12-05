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
import { ProjectsApi } from '../data-access/projects.api';

export interface ProjectRef {
  id: string;
  projectNo: string;
  name: string;
}

const label = (p: ProjectRef): string => `${p.projectNo} · ${p.name}`;

/** Project search box (number or name) bound to a `FormControl<ProjectRef | null>`. */
@Component({
  selector: 'bf-project-picker',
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
        (blur)="control().markAsTouched()"
        i18n-placeholder
        placeholder="Szám vagy név"
      />
      <mat-autocomplete
        #auto="matAutocomplete"
        [displayWith]="display"
        (optionSelected)="choose($event.option.value)"
      >
        @for (p of options.value() ?? []; track p.id) {
          <mat-option [value]="p">{{ p.projectNo }} · {{ p.name }}</mat-option>
        }
      </mat-autocomplete>
      @if (control().hasError('required') && control().touched) {
        <mat-error i18n>Válassz projektet a listából.</mat-error>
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
export class ProjectPicker implements OnInit {
  readonly control = input.required<FormControl<ProjectRef | null>>();
  readonly label = input($localize`Projekt`);
  private readonly api = inject(ProjectsApi);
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
      params.length < 2
        ? of([])
        : this.api
            .list({ page: 1, pageSize: 20, sort: '-updatedAt', filters: { search: params } })
            .pipe(
              map((r) => r.data),
              catchError(() => of([])),
            ),
  });

  ngOnInit(): void {
    const v = this.control().value;
    this.text.setValue(v ? label(v) : '', { emitEvent: false });
    if (this.control().disabled) this.text.disable();
    // Follow values set from outside, e.g. a form filled after loading.
    this.control()
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((p) => {
        if (p) this.text.setValue(label(p), { emitEvent: false });
      });
  }

  protected readonly display = (v: ProjectRef | string | null): string =>
    typeof v === 'string' ? v : v ? label(v) : '';

  protected typed(): void {
    this.started.set(true);
    if (this.control().value) this.control().setValue(null);
    this.control().markAsDirty();
  }

  protected choose(p: ProjectRef): void {
    const ref = { id: p.id, projectNo: p.projectNo, name: p.name };
    this.control().setValue(ref);
    this.text.setValue(label(ref), { emitEvent: false });
  }
}
