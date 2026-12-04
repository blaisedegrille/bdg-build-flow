import { Injectable, NotFoundException } from '@nestjs/common';
import {
  type Branding,
  type CompanyProfile,
  MIN_BRAND_CONTRAST,
  type ThemePreferenceKey,
  contrastRatio,
  readableOn,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { StaleVersionProblem, ValidationProblem } from '../../common/errors/problem.exception.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService, diffChanges } from '../activity-log/activity-log.service.js';
import { FileStorageService } from '../files/file-storage.service.js';
import { IMAGE_TYPES } from '../files/file-type.js';
import type { UpdateCompanyDto } from './company.dto.js';

export const LOGO_MAX_BYTES = 2 * 1024 * 1024;

interface CompanyRow {
  legal_name: string;
  short_name: string | null;
  tax_number: string | null;
  eu_vat_number: string | null;
  registration_number: string | null;
  address_postal_code: string | null;
  address_city: string | null;
  address_street: string | null;
  address_country: string;
  phone: string | null;
  email: string | null;
  website: string | null;
  bank_account: string | null;
  logo_file_id: string | null;
  default_currency: string;
  default_vat_rate_id: string | null;
  default_quotation_terms: string | null;
  default_payment_terms: string | null;
  payment_due_days: number;
  quotation_validity_days: number;
  primary_color: string;
  secondary_color: string | null;
  accent_color: string | null;
  default_theme: ThemePreferenceKey;
  login_tagline: string | null;
  updated_at: Date;
  version: number;
}

function toProfile(r: CompanyRow): CompanyProfile {
  return {
    legalName: r.legal_name,
    shortName: r.short_name,
    taxNumber: r.tax_number,
    euVatNumber: r.eu_vat_number,
    registrationNumber: r.registration_number,
    address: {
      postalCode: r.address_postal_code,
      city: r.address_city,
      street: r.address_street,
      country: r.address_country,
    },
    phone: r.phone,
    email: r.email,
    website: r.website,
    bankAccount: r.bank_account,
    defaultCurrency: r.default_currency,
    defaultVatRateId: r.default_vat_rate_id,
    defaultQuotationTerms: r.default_quotation_terms,
    defaultPaymentTerms: r.default_payment_terms,
    paymentDueDays: r.payment_due_days,
    quotationValidityDays: r.quotation_validity_days,
    primaryColor: r.primary_color,
    secondaryColor: r.secondary_color,
    accentColor: r.accent_color,
    defaultTheme: r.default_theme,
    loginTagline: r.login_tagline,
    hasLogo: r.logo_file_id !== null,
    version: r.version,
    updatedAt: r.updated_at.toISOString(),
  };
}

/** Column for each updatable field. `address` is handled separately. */
const COLUMNS: Record<string, keyof CompanyRow> = {
  legalName: 'legal_name',
  shortName: 'short_name',
  taxNumber: 'tax_number',
  euVatNumber: 'eu_vat_number',
  registrationNumber: 'registration_number',
  phone: 'phone',
  email: 'email',
  website: 'website',
  bankAccount: 'bank_account',
  defaultCurrency: 'default_currency',
  defaultVatRateId: 'default_vat_rate_id',
  defaultQuotationTerms: 'default_quotation_terms',
  defaultPaymentTerms: 'default_payment_terms',
  paymentDueDays: 'payment_due_days',
  quotationValidityDays: 'quotation_validity_days',
  primaryColor: 'primary_color',
  secondaryColor: 'secondary_color',
  accentColor: 'accent_color',
  defaultTheme: 'default_theme',
  loginTagline: 'login_tagline',
};

const blankToNull = (v: unknown): unknown =>
  typeof v === 'string' && v.trim() === '' ? null : typeof v === 'string' ? v.trim() : v;

/** Brand colours sit behind button text: they must stay readable (WCAG AA). */
export function checkBrandContrast(
  fields: Partial<Record<'primaryColor' | 'secondaryColor' | 'accentColor', string | null>>,
): void {
  const errors = Object.entries(fields)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .filter(([, color]) => contrastRatio(color, readableOn(color)) < MIN_BRAND_CONTRAST)
    .map(([field]) => ({
      field,
      code: 'lowContrast',
      message: 'Text on this colour would be hard to read. Choose a darker or lighter shade.',
    }));
  if (errors.length > 0) throw new ValidationProblem(errors);
}

@Injectable()
export class CompanyService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly files: FileStorageService,
    private readonly activity: ActivityLogService,
    private readonly context: RequestContext,
  ) {}

  private async row(lock = false): Promise<CompanyRow> {
    const [row] = await this.txHost.tx.query<CompanyRow[]>(
      `SELECT * FROM company_profile WHERE id = 1${lock ? ' FOR UPDATE' : ''}`,
    );
    if (!row) throw new NotFoundException('Company profile missing.');
    return row;
  }

  async get(): Promise<CompanyProfile> {
    return toProfile(await this.row());
  }

  async branding(): Promise<Branding> {
    const r = await this.row();
    return {
      name: r.short_name ?? r.legal_name,
      primaryColor: r.primary_color,
      secondaryColor: r.secondary_color,
      accentColor: r.accent_color,
      defaultTheme: r.default_theme,
      loginTagline: r.login_tagline,
      logoUrl: r.logo_file_id ? `/api/v1/company/logo?v=${r.logo_file_id}` : null,
    };
  }

  @Transactional()
  async update(dto: UpdateCompanyDto): Promise<CompanyProfile> {
    const current = await this.row(true);
    if (current.version !== dto.version) throw new StaleVersionProblem();
    checkBrandContrast({
      ...(dto.primaryColor !== undefined ? { primaryColor: dto.primaryColor } : {}),
      ...(dto.secondaryColor !== undefined ? { secondaryColor: dto.secondaryColor } : {}),
      ...(dto.accentColor !== undefined ? { accentColor: dto.accentColor } : {}),
    });
    if (dto.defaultVatRateId) {
      const [rate] = await this.txHost.tx.query<unknown[]>(
        'SELECT 1 FROM vat_rates WHERE id = $1 AND is_active',
        [dto.defaultVatRateId],
      );
      if (!rate) {
        throw new ValidationProblem([
          { field: 'defaultVatRateId', code: 'notFound', message: 'Unknown VAT rate.' },
        ]);
      }
    }

    const sets: string[] = [];
    const params: unknown[] = [];
    const set = (column: string, value: unknown): void => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    for (const [field, column] of Object.entries(COLUMNS)) {
      const value = (dto as unknown as Record<string, unknown>)[field];
      if (value !== undefined) set(column, blankToNull(value));
    }
    if (dto.address) {
      set('address_postal_code', blankToNull(dto.address.postalCode));
      set('address_city', blankToNull(dto.address.city));
      set('address_street', blankToNull(dto.address.street));
      set('address_country', dto.address.country);
    }
    if (sets.length === 0) return toProfile(current);
    set('updated_by', this.context.userId);
    await this.txHost.tx.query(
      `UPDATE company_profile SET ${sets.join(', ')}, version = version + 1 WHERE id = 1`,
      params,
    );

    const before = toProfile(current) as unknown as Record<string, unknown>;
    const after = await this.get();
    await this.activity.record({
      action: 'company.updated',
      entityType: 'company',
      summary: 'Cégadatok módosítva',
      changes: diffChanges(
        { ...before, version: undefined, updatedAt: undefined },
        {
          ...(after as unknown as Record<string, unknown>),
          version: undefined,
          updatedAt: undefined,
        },
      ),
    });
    return after;
  }

  @Transactional()
  async setLogo(buffer: Buffer, originalName: string): Promise<CompanyProfile> {
    const current = await this.row(true);
    const stored = await this.files.store(buffer, originalName, {
      allowed: IMAGE_TYPES,
      maxBytes: LOGO_MAX_BYTES,
      field: 'file',
    });
    await this.txHost.tx.query(
      'UPDATE company_profile SET logo_file_id = $1, updated_by = $2, version = version + 1 WHERE id = 1',
      [stored.id, this.context.userId],
    );
    await this.activity.record({
      action: 'company.logo-changed',
      entityType: 'company',
      summary: current.logo_file_id ? 'Logó lecserélve' : 'Logó feltöltve',
    });
    return this.get();
  }

  @Transactional()
  async removeLogo(): Promise<CompanyProfile> {
    const current = await this.row(true);
    if (current.logo_file_id) {
      await this.txHost.tx.query(
        'UPDATE company_profile SET logo_file_id = NULL, updated_by = $1, version = version + 1 WHERE id = 1',
        [this.context.userId],
      );
      await this.activity.record({
        action: 'company.logo-removed',
        entityType: 'company',
        summary: 'Logó eltávolítva',
      });
    }
    return this.get();
  }

  async openLogo(): Promise<Awaited<ReturnType<FileStorageService['open']>>> {
    const r = await this.row();
    if (!r.logo_file_id) throw new NotFoundException('No logo.');
    return this.files.open(r.logo_file_id);
  }
}
