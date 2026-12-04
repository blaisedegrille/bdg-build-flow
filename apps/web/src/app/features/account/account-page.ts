import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import {
  FormControl,
  FormGroup,
  FormGroupDirective,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Store } from '@ngrx/store';
import { applyFieldErrors, generalErrorMessage, problemOf } from '../../core/api/problem';
import { AuthApi } from '../../core/auth/auth-api';
import { PageHeader } from '../../shared/ui/page-header';
import {
  PASSWORD_MIN_LENGTH,
  matchingPasswords,
  passwordLength,
} from '../../shared/forms/password-validators';
import { AuthActions } from '../../store/auth/auth.actions';
import { selectUser } from '../../store/auth/auth.feature';

@Component({
  selector: 'bf-account-page',
  imports: [
    ReactiveFormsModule,
    PageHeader,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bf-page-header i18n-title title="Fiókom" [subtitle]="user()?.email ?? ''" />
    <div class="grid">
      <mat-card appearance="outlined">
        <mat-card-header>
          <mat-card-title i18n>Jelszó módosítása</mat-card-title>
          <mat-card-subtitle i18n
            >A többi eszközödön ezután újra be kell jelentkezned.</mat-card-subtitle
          >
        </mat-card-header>
        <mat-card-content>
          @if (error()) {
            <p class="alert" role="alert">{{ error() }}</p>
          }
          <form
            [formGroup]="form"
            (ngSubmit)="changePassword(formDirective)"
            #formDirective="ngForm"
            novalidate
          >
            <input type="email" [value]="user()?.email ?? ''" autocomplete="username" hidden />
            <mat-form-field appearance="outline">
              <mat-label i18n>Jelenlegi jelszó</mat-label>
              <input
                matInput
                type="password"
                formControlName="currentPassword"
                autocomplete="current-password"
              />
              @if (form.controls.currentPassword.hasError('required')) {
                <mat-error i18n>Add meg a jelenlegi jelszavad.</mat-error>
              } @else if (form.controls.currentPassword.hasError('server')) {
                <mat-error>{{ form.controls.currentPassword.getError('server') }}</mat-error>
              }
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label i18n>Új jelszó</mat-label>
              <input
                matInput
                type="password"
                formControlName="newPassword"
                autocomplete="new-password"
              />
              <mat-hint i18n>Legalább {{ minLength }} karakter.</mat-hint>
              @if (form.controls.newPassword.hasError('passwordTooShort')) {
                <mat-error i18n>Legalább {{ minLength }} karakter legyen.</mat-error>
              } @else if (form.controls.newPassword.hasError('server')) {
                <mat-error>{{ form.controls.newPassword.getError('server') }}</mat-error>
              } @else if (form.controls.newPassword.hasError('required')) {
                <mat-error i18n>Add meg az új jelszót.</mat-error>
              }
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label i18n>Új jelszó még egyszer</mat-label>
              <input
                matInput
                type="password"
                formControlName="confirm"
                autocomplete="new-password"
              />
              @if (form.controls.confirm.hasError('mismatch')) {
                <mat-error i18n>A két jelszó nem egyezik.</mat-error>
              }
            </mat-form-field>
            <div>
              <button mat-flat-button type="submit" [disabled]="pending()" i18n>
                Jelszó módosítása
              </button>
            </div>
          </form>
        </mat-card-content>
      </mat-card>

      <mat-card appearance="outlined">
        <mat-card-header>
          <mat-card-title i18n>Bejelentkezések</mat-card-title>
          <mat-card-subtitle i18n
            >Ha elhagytad egy eszközödet, itt mindenhonnan kijelentkezhetsz.</mat-card-subtitle
          >
        </mat-card-header>
        <mat-card-actions>
          <button mat-stroked-button (click)="logoutEverywhere()">
            <mat-icon svgIcon="devices" />
            <ng-container i18n>Kijelentkezés minden eszközről</ng-container>
          </button>
        </mat-card-actions>
      </mat-card>
    </div>
  `,
  styles: `
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
      gap: 16px;
      align-items: start;
    }
    form {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 16px;
    }
    .alert {
      margin: 16px 0 0;
      padding: 12px 16px;
      border-radius: 8px;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    mat-card-actions {
      padding: 16px;
    }
  `,
})
export class AccountPage {
  private readonly store = inject(Store);
  private readonly api = inject(AuthApi);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly user = this.store.selectSignal(selectUser);
  protected readonly minLength = PASSWORD_MIN_LENGTH;
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = new FormGroup(
    {
      currentPassword: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required],
      }),
      newPassword: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, passwordLength],
      }),
      confirm: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    },
    { validators: matchingPasswords('newPassword', 'confirm') },
  );

  protected changePassword(formDirective: FormGroupDirective): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { currentPassword, newPassword } = this.form.getRawValue();
    this.pending.set(true);
    this.error.set(null);
    this.api.changePassword({ currentPassword, newPassword }).subscribe({
      next: () => {
        this.pending.set(false);
        formDirective.resetForm();
        this.snackBar.open($localize`A jelszavad megváltozott.`, undefined, { duration: 5000 });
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

  protected logoutEverywhere(): void {
    this.store.dispatch(AuthActions.logoutEverywhere());
  }
}
