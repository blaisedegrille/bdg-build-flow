import type { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

/** Mirrors the API's length rule for instant feedback; the API checks the rest. */
export const PASSWORD_MIN_LENGTH = 12;

export function passwordLength(control: AbstractControl<string>): ValidationErrors | null {
  const length = [...(control.value ?? '')].length;
  return length > 0 && length < PASSWORD_MIN_LENGTH ? { passwordTooShort: true } : null;
}

/** Group validator: `confirm` must equal `password`. Sets the error on the confirm control. */
export function matchingPasswords(password: string, confirm: string): ValidatorFn {
  return (group) => {
    const confirmControl = group.get(confirm);
    if (!confirmControl) return null;
    const mismatch =
      confirmControl.value !== '' && group.get(password)?.value !== confirmControl.value;
    const rest = { ...confirmControl.errors };
    delete rest['mismatch'];
    if (mismatch) rest['mismatch'] = true;
    confirmControl.setErrors(Object.keys(rest).length > 0 ? rest : null);
    return null;
  };
}
