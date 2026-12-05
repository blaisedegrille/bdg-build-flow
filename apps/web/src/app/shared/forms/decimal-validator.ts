import type { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { parseDecimalInput } from '../format/decimal';

/** A typed decimal: comma or point, at most `scale` decimals; `positive` refuses zero. */
export function decimalValidator(
  scale: number,
  opts: { positive?: boolean; max100?: boolean } = {},
): ValidatorFn {
  return (control: AbstractControl<string>): ValidationErrors | null => {
    const text = control.value ?? '';
    if (text.trim() === '') return null;
    const value = parseDecimalInput(text, scale);
    if (value === null) return { decimal: true };
    if (opts.positive && /^0+(\.0+)?$/.test(value)) return { positive: true };
    if (opts.max100 && !/^(100(\.0+)?|\d{1,2}(\.\d+)?)$/.test(value)) return { max100: true };
    return null;
  };
}
