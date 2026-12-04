import type { ThemePreferenceKey } from './colors.js';

export interface Address {
  postalCode: string | null;
  city: string | null;
  street: string | null;
  country: string;
}

/** Company profile: single row, edited in Settings → Company. */
export interface CompanyProfile {
  legalName: string;
  shortName: string | null;
  taxNumber: string | null;
  euVatNumber: string | null;
  registrationNumber: string | null;
  address: Address;
  phone: string | null;
  email: string | null;
  website: string | null;
  bankAccount: string | null;
  defaultCurrency: string;
  defaultVatRateId: string | null;
  defaultQuotationTerms: string | null;
  defaultPaymentTerms: string | null;
  paymentDueDays: number;
  quotationValidityDays: number;
  primaryColor: string;
  secondaryColor: string | null;
  accentColor: string | null;
  defaultTheme: ThemePreferenceKey;
  loginTagline: string | null;
  hasLogo: boolean;
  version: number;
  updatedAt: string;
}

export type UpdateCompanyRequest = Partial<
  Omit<CompanyProfile, 'hasLogo' | 'version' | 'updatedAt'>
> & {
  version: number;
};

/** Public subset for the login page and the app frame. Needs no sign-in. */
export interface Branding {
  name: string;
  primaryColor: string;
  secondaryColor: string | null;
  accentColor: string | null;
  defaultTheme: ThemePreferenceKey;
  loginTagline: string | null;
  /** URL of the logo image, or null. Changes when the logo changes (cache busting). */
  logoUrl: string | null;
}
