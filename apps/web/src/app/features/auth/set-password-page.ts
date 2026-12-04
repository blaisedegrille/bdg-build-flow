import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import { applyFieldErrors, generalErrorMessage, problemOf } from '../../core/api/problem';
import { AuthApi } from '../../core/auth/auth-api';
import {
  PASSWORD_MIN_LENGTH,
  matchingPasswords,
  passwordLength,
} from '../../shared/forms/password-validators';

/** Opened from an invite or reset link: `/auth/set-password?token=…`. */
@Component({
  selector: 'bf-set-password-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatProgressSpinnerModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './auth-layout.scss',
  template: `
    <section class="card" aria-labelledby="set-password-title">
      <div class="brand">
        <span class="mark" aria-hidden="true">B</span>
        <span class="name">BuildFlow</span>
      </div>
      <h1 id="set-password-title" i18n>Jelszó beállítása</h1>
      <p class="lead" i18n>
        Legalább {{ minLength }} karakter. Egy könnyen megjegyezhető mondat is jó.
      </p>

      @if (!token()) {
        <p class="alert" role="alert" i18n>
          A link hiányos. Nyisd meg újra a kapott linket, vagy kérj újat.
        </p>
      } @else {
        @if (error()) {
          <p class="alert" role="alert">{{ error() }}</p>
        }
        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <mat-form-field appearance="outline">
            <mat-label i18n>Új jelszó</mat-label>
            <input
              matInput
              type="password"
              formControlName="newPassword"
              autocomplete="new-password"
            />
            @if (form.controls.newPassword.hasError('required')) {
              <mat-error i18n>Add meg az új jelszót.</mat-error>
            } @else if (form.controls.newPassword.hasError('passwordTooShort')) {
              <mat-error i18n>Legalább {{ minLength }} karakter legyen.</mat-error>
            } @else if (form.controls.newPassword.hasError('server')) {
              <mat-error>{{ form.controls.newPassword.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label i18n>Új jelszó még egyszer</mat-label>
            <input matInput type="password" formControlName="confirm" autocomplete="new-password" />
            @if (form.controls.confirm.hasError('mismatch')) {
              <mat-error i18n>A két jelszó nem egyezik.</mat-error>
            }
          </mat-form-field>
          <button mat-flat-button class="submit" type="submit" [disabled]="pending()">
            @if (pending()) {
              <mat-spinner diameter="20" i18n-aria-label aria-label="Mentés folyamatban" />
            } @else {
              <ng-container i18n>Jelszó mentése</ng-container>
            }
          </button>
        </form>
      }
      <p class="footer-link"><a routerLink="/login" i18n>Vissza a bejelentkezéshez</a></p>
    </section>
  `,
})
export class SetPasswordPage {
  private readonly api = inject(AuthApi);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);

  readonly token = input<string | null>(null);
  protected readonly minLength = PASSWORD_MIN_LENGTH;
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = new FormGroup(
    {
      newPassword: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, passwordLength],
      }),
      confirm: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    },
    { validators: matchingPasswords('newPassword', 'confirm') },
  );

  protected submit(): void {
    const token = this.token();
    if (!token || this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.pending.set(true);
    this.error.set(null);
    this.api.resetPassword({ token, newPassword: this.form.controls.newPassword.value }).subscribe({
      next: () => {
        this.snackBar.open($localize`A jelszó elmentve. Most már bejelentkezhetsz.`, undefined, {
          duration: 6000,
        });
        void this.router.navigate(['/login']);
      },
      error: (error: unknown) => {
        this.pending.set(false);
        const problem = problemOf(error);
        const unmatched = applyFieldErrors(this.form, problem);
        if (unmatched.length > 0) this.error.set(unmatched.join(' '));
        else if (!problem?.errors?.length) this.error.set(generalErrorMessage(error));
      },
    });
  }
}
