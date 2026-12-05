import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { applyFieldErrors, generalErrorMessage, problemOf } from '../../../core/api/problem';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { MoneyPipe, parseDecimalInput } from '../../../shared/format/decimal';
import { EmployeesApi } from '../data-access/employees.api';

/**
 * An employee's hourly cost (önköltség) over time, used to cost approved work reports.
 * Rates only go forward: a new one starts after the latest and ends it.
 */
@Component({
  selector: 'bf-cost-rates',
  imports: [
    DatePipe,
    MoneyPipe,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3 i18n>Óradíj (önköltség)</h3>
    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }
    @for (r of rates.value() ?? []; track r.id) {
      <div class="rate" [class.current]="!r.validTo">
        <strong>{{ r.hourlyCost | bfMoney }}/<ng-container i18n>óra</ng-container></strong>
        <span class="secondary">
          {{ r.validFrom | date: 'yyyy. MM. dd.' }} –
          {{ r.validTo ? (lastDay(r.validTo) | date: 'yyyy. MM. dd.') : current }}
        </span>
      </div>
    } @empty {
      <p class="secondary" i18n>
        Nincs megadva. Enélkül a munkalapok jóváhagyása nem tudja kiszámolni a bérköltséget.
      </p>
    }
    @if (canManage()) {
      <!-- Not a <form>: this sits inside the employee dialog's form. -->
      <div class="add" [formGroup]="form">
        <mat-form-field subscriptSizing="dynamic">
          <mat-label i18n>Új óradíj (Ft)</mat-label>
          <input
            matInput
            inputmode="decimal"
            formControlName="hourlyCost"
            (keydown.enter)="add($event)"
          />
          @if (form.controls.hourlyCost.hasError('server')) {
            <mat-error>{{ form.controls.hourlyCost.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label i18n>Érvényes ettől</mat-label>
          <input matInput type="date" formControlName="validFrom" (keydown.enter)="add($event)" />
          @if (form.controls.validFrom.hasError('server')) {
            <mat-error>{{ form.controls.validFrom.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <button mat-stroked-button type="button" (click)="add()" [disabled]="busy()" i18n>
          Hozzáadás
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      margin-top: 16px;
      padding-top: 12px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    h3 {
      margin: 0 0 8px;
      font: var(--mat-sys-title-small);
    }
    .rate {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 4px 0;
      opacity: 0.7;
    }
    .rate.current {
      opacity: 1;
    }
    .add {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
      margin-top: 8px;
      mat-form-field {
        flex: 1 1 160px;
      }
    }
    .secondary {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
  `,
})
export class CostRates {
  private readonly api = inject(EmployeesApi);
  readonly employeeId = input.required<string>();
  readonly canManage = input(false);

  protected readonly current = $localize`jelenleg`;
  protected readonly rates = rxResource({
    params: () => this.employeeId(),
    stream: ({ params }) => this.api.costRates(params),
  });
  protected readonly busy = signal(false);
  private readonly actionError = signal<string | null>(null);
  protected readonly error = computed(() => {
    const e = this.rates.error();
    return this.actionError() ?? (e ? generalErrorMessage(e) : null);
  });
  protected readonly form = new FormGroup({
    hourlyCost: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, decimalValidator(4, { positive: true })],
    }),
    validFrom: new FormControl(new Date().toLocaleDateString('sv-SE'), {
      nonNullable: true,
      validators: Validators.required,
    }),
  });

  /** `validTo` is exclusive: show the last day the rate applied. */
  protected lastDay(validTo: string): string {
    const d = new Date(`${validTo}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  }

  protected add(event?: Event): void {
    event?.preventDefault();
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    this.busy.set(true);
    this.actionError.set(null);
    this.api
      .addCostRate(this.employeeId(), {
        hourlyCost: parseDecimalInput(v.hourlyCost, 4) ?? v.hourlyCost,
        validFrom: v.validFrom,
      })
      .subscribe({
        next: (rates) => {
          this.busy.set(false);
          this.rates.set(rates);
          this.form.controls.hourlyCost.reset('');
        },
        error: (e: unknown) => {
          this.busy.set(false);
          const problem = problemOf(e);
          const unmatched = applyFieldErrors(this.form, problem);
          if (unmatched.length > 0) this.actionError.set(unmatched.join(' '));
          else if (!problem?.errors?.length)
            this.actionError.set(problem?.detail ?? generalErrorMessage(e));
        },
      });
  }
}
