import { signal } from '@angular/core';
import type { FormGroup } from '@angular/forms';
import type { MatDialogRef } from '@angular/material/dialog';
import type { Observable } from 'rxjs';
import { applyFieldErrors, generalErrorMessage, problemOf } from '../../../core/api/problem';

/** Save flow shared by the reference-data dialogs: validate, send, map field errors. */
export class DialogSaveState<T> {
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  constructor(
    private readonly form: FormGroup,
    private readonly ref: MatDialogRef<unknown, T>,
  ) {}

  run(request: () => Observable<T>): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    request().subscribe({
      next: (result) => this.ref.close(result),
      error: (error: unknown) => {
        this.saving.set(false);
        const problem = problemOf(error);
        const unmatched = applyFieldErrors(this.form, problem);
        if (unmatched.length > 0) this.error.set(unmatched.join(' '));
        else if (!problem?.errors?.length)
          this.error.set(problem?.detail ?? generalErrorMessage(error));
      },
    });
  }
}
