import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Store } from '@ngrx/store';
import { BrandMark } from '../../shared/ui/brand-mark';
import { AuthActions } from '../../store/auth/auth.actions';
import { selectBranding } from '../../store/branding/branding.feature';
import { selectLoginError, selectLoginPending } from '../../store/auth/auth.feature';

@Component({
  selector: 'bf-login-page',
  imports: [
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    BrandMark,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './auth-layout.scss',
  template: `
    <section class="card" aria-labelledby="login-title">
      <bf-brand-mark class="brand" [size]="40" />
      <h1 id="login-title" i18n>Bejelentkezés</h1>
      <p class="lead">
        @if (branding().loginTagline; as tagline) {
          {{ tagline }}
        } @else {
          <ng-container i18n>Jelentkezz be a céges fiókoddal.</ng-container>
        }
      </p>

      @if (error()) {
        <p class="alert" role="alert">{{ error() }}</p>
      }

      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <mat-form-field appearance="outline">
          <mat-label i18n>E-mail-cím</mat-label>
          <input
            matInput
            type="email"
            formControlName="email"
            autocomplete="username"
            inputmode="email"
          />
          @if (form.controls.email.hasError('required')) {
            <mat-error i18n>Add meg az e-mail-címed.</mat-error>
          } @else if (form.controls.email.hasError('email')) {
            <mat-error i18n>Ez nem érvényes e-mail-cím.</mat-error>
          }
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label i18n>Jelszó</mat-label>
          <input
            matInput
            [type]="showPassword() ? 'text' : 'password'"
            formControlName="password"
            autocomplete="current-password"
          />
          <button
            mat-icon-button
            matSuffix
            type="button"
            (click)="showPassword.set(!showPassword())"
            [attr.aria-label]="showPassword() ? hideLabel : showLabel"
            [attr.aria-pressed]="showPassword()"
          >
            <mat-icon [svgIcon]="showPassword() ? 'visibility_off' : 'visibility'" />
          </button>
          @if (form.controls.password.hasError('required')) {
            <mat-error i18n>Add meg a jelszavad.</mat-error>
          }
        </mat-form-field>

        <button mat-flat-button class="submit" type="submit" [disabled]="pending()">
          @if (pending()) {
            <mat-spinner diameter="20" i18n-aria-label aria-label="Bejelentkezés folyamatban" />
          } @else {
            <ng-container i18n>Bejelentkezés</ng-container>
          }
        </button>
      </form>
      <p class="lead footer-link" i18n>
        Elfelejtetted a jelszavad? Kérj új jelszó-linket a cég adminisztrátorától.
      </p>
    </section>
  `,
})
export class LoginPage {
  private readonly store = inject(Store);
  /** Where to go after signing in (query parameter). */
  readonly returnUrl = input<string | null>(null);

  protected readonly pending = this.store.selectSignal(selectLoginPending);
  protected readonly error = this.store.selectSignal(selectLoginError);
  protected readonly branding = this.store.selectSignal(selectBranding);
  protected readonly showPassword = signal(false);
  protected readonly showLabel = $localize`Jelszó megjelenítése`;
  protected readonly hideLabel = $localize`Jelszó elrejtése`;

  protected readonly form = new FormGroup({
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.store.dispatch(
      AuthActions.login({ credentials: this.form.getRawValue(), returnUrl: this.returnUrl() }),
    );
  }
}
