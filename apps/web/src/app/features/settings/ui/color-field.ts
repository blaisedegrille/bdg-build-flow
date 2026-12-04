import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { type FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { HEX_COLOR, MIN_BRAND_CONTRAST, contrastRatio, readableOn } from '@buildflow/contracts';
import { startWith, switchMap } from 'rxjs';

/** Brand colour picker with a live preview and the WCAG contrast check the API also applies. */
@Component({
  selector: 'bf-color-field',
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="row">
      <input
        type="color"
        class="swatch"
        [class.unset]="!valid()"
        [value]="valid() ? value() : '#ffffff'"
        (input)="control().setValue($any($event.target).value); control().markAsDirty()"
        [attr.aria-label]="label()"
      />
      <mat-form-field class="hex">
        <mat-label>{{ label() }}</mat-label>
        <input
          matInput
          [formControl]="control()"
          placeholder="#005cbb"
          autocomplete="off"
          spellcheck="false"
        />
        @if (control().hasError('pattern')) {
          <mat-error i18n>#rrggbb formában add meg.</mat-error>
        } @else if (control().hasError('server')) {
          <mat-error>{{ control().getError('server') }}</mat-error>
        }
      </mat-form-field>
      @if (valid()) {
        <span class="preview" [style.background]="value()" [style.color]="textColor()" i18n
          >Gomb</span
        >
        @if (ratio() < minContrast) {
          <span class="warn" role="status" i18n
            >Nehezen olvasható ({{ ratio().toFixed(1) }}:1)</span
          >
        }
      }
    </div>
  `,
  styles: `
    .row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px 12px;
    }
    .swatch {
      width: 48px;
      height: 48px;
      padding: 0;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
      background: none;
      cursor: pointer;
    }
    /* No colour chosen: a hatched swatch instead of a misleading white or black. */
    .swatch.unset {
      border-style: dashed;
      background: repeating-linear-gradient(
        45deg,
        transparent 0 6px,
        var(--mat-sys-outline-variant) 6px 7px
      );
    }
    .swatch.unset::-webkit-color-swatch {
      opacity: 0;
    }
    .swatch.unset::-moz-color-swatch {
      opacity: 0;
    }
    .hex {
      width: 180px;
    }
    .preview {
      padding: 8px 20px;
      border-radius: 20px;
      font: var(--mat-sys-label-large);
    }
    .warn {
      color: var(--mat-sys-error);
      font: var(--mat-sys-body-small);
    }
  `,
})
export class ColorField {
  readonly control = input.required<FormControl<string>>();
  readonly label = input.required<string>();
  protected readonly minContrast = MIN_BRAND_CONTRAST;

  private readonly raw = toSignal(
    toObservable(this.control).pipe(switchMap((c) => c.valueChanges.pipe(startWith(c.value)))),
    { initialValue: '' },
  );
  protected readonly value = computed(() => (this.raw() ?? '').trim());
  protected readonly valid = computed(() => HEX_COLOR.test(this.value()));
  protected readonly textColor = computed(() =>
    this.valid() ? readableOn(this.value()) : '#000000',
  );
  protected readonly ratio = computed(() =>
    this.valid() ? contrastRatio(this.value(), this.textColor()) : 21,
  );
}
