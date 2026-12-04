import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  type ValidatorFn,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { type CompanyProfile, type ThemePreferenceKey, hasPermission } from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { applyFieldErrors, generalErrorMessage, problemOf } from '../../../core/api/problem';
import { PageHeader } from '../../../shared/ui/page-header';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { selectBranding } from '../../../store/branding/branding.feature';
import { BrandingService } from '../../../core/theming/branding.service';
import { SettingsApi } from '../data-access/settings.api';
import { ColorField } from '../ui/color-field';
import { BrandMark } from '../../../shared/ui/brand-mark';

const HEX = /^#[0-9a-fA-F]{6}$/;
const text = (value = '', ...validators: ValidatorFn[]) =>
  new FormControl(value, { nonNullable: true, validators });

const optional = (v: string): string | null => (v.trim() === '' ? null : v.trim());

@Component({
  selector: 'bf-company-settings-page',
  imports: [
    ReactiveFormsModule,
    PageHeader,
    ColorField,
    BrandMark,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './company-settings-page.html',
  styleUrl: './company-settings-page.scss',
})
export class CompanySettingsPage {
  private readonly api = inject(SettingsApi);
  private readonly snackBar = inject(MatSnackBar);
  private readonly store = inject(Store);
  private readonly brandingService = inject(BrandingService);
  protected readonly branding = this.store.selectSignal(selectBranding);
  private readonly grants = this.store.selectSignal(selectPermissions);
  protected readonly canEdit = computed(() => hasPermission(this.grants(), 'settings.manage'));

  protected readonly company = rxResource({ stream: () => this.api.company() });
  protected readonly vatRates = rxResource({ stream: () => this.api.vatRates() });
  protected readonly saving = signal(false);
  protected readonly uploading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly hasLogo = signal(false);
  private version = 0;

  protected readonly form = new FormGroup({
    legalName: text('', Validators.required, Validators.maxLength(200)),
    shortName: text('', Validators.maxLength(100)),
    taxNumber: text('', Validators.maxLength(30)),
    euVatNumber: text('', Validators.maxLength(20)),
    registrationNumber: text('', Validators.maxLength(30)),
    address: new FormGroup({
      postalCode: text('', Validators.maxLength(20)),
      city: text('', Validators.maxLength(100)),
      street: text('', Validators.maxLength(200)),
      country: text('HU', Validators.required, Validators.pattern(/^[A-Z]{2}$/)),
    }),
    phone: text('', Validators.maxLength(50)),
    email: text('', Validators.email),
    website: text('', Validators.maxLength(200)),
    bankAccount: text('', Validators.maxLength(50)),
    defaultCurrency: text('HUF', Validators.required, Validators.pattern(/^[A-Z]{3}$/)),
    defaultVatRateId: new FormControl<string | null>(null),
    paymentDueDays: new FormControl(8, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0), Validators.max(365)],
    }),
    quotationValidityDays: new FormControl(30, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1), Validators.max(365)],
    }),
    defaultQuotationTerms: text(''),
    defaultPaymentTerms: text(''),
    primaryColor: text('#005cbb', Validators.required, Validators.pattern(HEX)),
    secondaryColor: text('', Validators.pattern(HEX)),
    accentColor: text('', Validators.pattern(HEX)),
    defaultTheme: new FormControl<ThemePreferenceKey>('system', { nonNullable: true }),
    loginTagline: text('', Validators.maxLength(200)),
  });

  constructor() {
    // Fill the form whenever the profile (re)loads.
    effect(() => {
      const profile = this.company.value();
      if (profile) untracked(() => this.fill(profile));
    });
  }

  private fill(p: CompanyProfile): void {
    this.version = p.version;
    this.hasLogo.set(p.hasLogo);
    this.form.reset({
      legalName: p.legalName,
      shortName: p.shortName ?? '',
      taxNumber: p.taxNumber ?? '',
      euVatNumber: p.euVatNumber ?? '',
      registrationNumber: p.registrationNumber ?? '',
      address: {
        postalCode: p.address.postalCode ?? '',
        city: p.address.city ?? '',
        street: p.address.street ?? '',
        country: p.address.country,
      },
      phone: p.phone ?? '',
      email: p.email ?? '',
      website: p.website ?? '',
      bankAccount: p.bankAccount ?? '',
      defaultCurrency: p.defaultCurrency,
      defaultVatRateId: p.defaultVatRateId,
      paymentDueDays: p.paymentDueDays,
      quotationValidityDays: p.quotationValidityDays,
      defaultQuotationTerms: p.defaultQuotationTerms ?? '',
      defaultPaymentTerms: p.defaultPaymentTerms ?? '',
      primaryColor: p.primaryColor,
      secondaryColor: p.secondaryColor ?? '',
      accentColor: p.accentColor ?? '',
      defaultTheme: p.defaultTheme,
      loginTagline: p.loginTagline ?? '',
    });
    if (!this.canEdit()) this.form.disable();
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set($localize`Néhány mező hibás. Javítsd a pirossal jelölt mezőket.`);
      return;
    }
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.error.set(null);
    this.api
      .updateCompany({
        version: this.version,
        legalName: v.legalName.trim(),
        shortName: optional(v.shortName),
        taxNumber: optional(v.taxNumber),
        euVatNumber: optional(v.euVatNumber),
        registrationNumber: optional(v.registrationNumber),
        address: {
          postalCode: optional(v.address.postalCode),
          city: optional(v.address.city),
          street: optional(v.address.street),
          country: v.address.country,
        },
        phone: optional(v.phone),
        email: optional(v.email),
        website: optional(v.website),
        bankAccount: optional(v.bankAccount),
        defaultCurrency: v.defaultCurrency,
        defaultVatRateId: v.defaultVatRateId,
        paymentDueDays: v.paymentDueDays,
        quotationValidityDays: v.quotationValidityDays,
        defaultQuotationTerms: optional(v.defaultQuotationTerms),
        defaultPaymentTerms: optional(v.defaultPaymentTerms),
        primaryColor: v.primaryColor.toLowerCase(),
        secondaryColor: optional(v.secondaryColor)?.toLowerCase() ?? null,
        accentColor: optional(v.accentColor)?.toLowerCase() ?? null,
        defaultTheme: v.defaultTheme,
        loginTagline: optional(v.loginTagline),
      })
      .subscribe({
        next: (profile) => {
          this.saving.set(false);
          this.company.set(profile);
          void this.brandingService.load();
          this.snackBar.open($localize`Cégadatok mentve.`, undefined, { duration: 3000 });
        },
        error: (error: unknown) => this.fail(error),
      });
  }

  protected onLogoSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.uploading.set(true);
    this.api.uploadLogo(file).subscribe({
      next: (profile) => this.afterLogoChange(profile, $localize`Logó feltöltve.`),
      error: (error: unknown) => {
        this.uploading.set(false);
        const problem = problemOf(error);
        this.snackBar.open(
          problem?.errors?.[0]?.code === 'fileType'
            ? $localize`Csak PNG, JPEG vagy WebP kép tölthető fel.`
            : problem?.errors?.[0]?.code === 'tooLarge'
              ? $localize`A kép legfeljebb 2 MB lehet.`
              : generalErrorMessage(error),
          $localize`Bezárás`,
          { duration: 8000 },
        );
      },
    });
  }

  protected removeLogo(): void {
    this.uploading.set(true);
    this.api.removeLogo().subscribe({
      next: (profile) => this.afterLogoChange(profile, $localize`Logó eltávolítva.`),
      error: (error: unknown) => {
        this.uploading.set(false);
        this.snackBar.open(generalErrorMessage(error), $localize`Bezárás`, { duration: 8000 });
      },
    });
  }

  /** Keeps unsaved form edits: only the version and logo state change. */
  private afterLogoChange(profile: CompanyProfile, message: string): void {
    this.uploading.set(false);
    this.version = profile.version;
    this.hasLogo.set(profile.hasLogo);
    void this.brandingService.load();
    this.snackBar.open(message, undefined, { duration: 3000 });
  }

  private fail(error: unknown): void {
    this.saving.set(false);
    const problem = problemOf(error);
    const unmatched = applyFieldErrors(this.form, problem);
    if (unmatched.length > 0) this.error.set(unmatched.join(' '));
    else if (problem?.errors?.length)
      this.error.set($localize`Néhány mező hibás. Javítsd a pirossal jelölt mezőket.`);
    else this.error.set(generalErrorMessage(error));
  }
}
