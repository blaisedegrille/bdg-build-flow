import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import type { ActivityLogEntry } from '@buildflow/contracts';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { PageHeader } from '../../../shared/ui/page-header';
import { ActivityLogApi } from '../data-access/activity-log.api';

export const ENTITY_TYPE_LABELS: Record<string, string> = {
  user: $localize`Felhasználók`,
  employee: $localize`Munkatársak`,
  company: $localize`Cégadatok`,
  unit: $localize`Mértékegységek`,
  vat_rate: $localize`ÁFA-kulcsok`,
  project_status: $localize`Projektstátuszok`,
};

/** Readable names of logged fields; unknown fields show their key. */
export const FIELD_LABELS: Record<string, string> = {
  fullName: $localize`Név`,
  email: $localize`E-mail`,
  isActive: $localize`Aktív`,
  roles: $localize`Szerepkörök`,
  employeeId: $localize`Munkatárs`,
  phone: $localize`Telefon`,
  trade: $localize`Szakma`,
  employmentType: $localize`Foglalkoztatás`,
  hiredOn: $localize`Belépés`,
  leftOn: $localize`Kilépés`,
  notes: $localize`Megjegyzés`,
  legalName: $localize`Cégnév`,
  shortName: $localize`Rövid név`,
  taxNumber: $localize`Adószám`,
  euVatNumber: $localize`Közösségi adószám`,
  registrationNumber: $localize`Cégjegyzékszám`,
  address: $localize`Székhely`,
  website: $localize`Weboldal`,
  bankAccount: $localize`Bankszámlaszám`,
  defaultCurrency: $localize`Pénznem`,
  defaultVatRateId: $localize`Alapértelmezett ÁFA-kulcs`,
  defaultQuotationTerms: $localize`Ajánlati feltételek`,
  defaultPaymentTerms: $localize`Fizetési feltételek`,
  paymentDueDays: $localize`Fizetési határidő`,
  quotationValidityDays: $localize`Ajánlat érvényessége`,
  primaryColor: $localize`Elsődleges szín`,
  secondaryColor: $localize`Másodlagos szín`,
  accentColor: $localize`Kiemelő szín`,
  defaultTheme: $localize`Alapértelmezett téma`,
  loginTagline: $localize`Belépő oldal szövege`,
  hasLogo: $localize`Logó`,
  name: $localize`Megnevezés`,
  label: $localize`Megnevezés`,
  symbol: $localize`Jel`,
  dimension: $localize`Típus`,
  allowsDecimal: $localize`Tört mennyiség`,
  validFrom: $localize`Érvényes ettől`,
  validTo: $localize`Érvényes eddig`,
  color: $localize`Szín`,
  sortOrder: $localize`Sorrend`,
};

const MAX_VALUE_LENGTH = 80;

/** Short, readable form of a logged value. */
export function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '–';
  if (typeof value === 'boolean') return value ? $localize`igen` : $localize`nem`;
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH - 1)}…` : text;
}

@Component({
  selector: 'bf-activity-log-page',
  imports: [
    DatePipe,
    PageHeader,
    MatFormFieldModule,
    MatSelectModule,
    MatPaginatorModule,
    MatProgressBarModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './activity-log-page.html',
  styleUrls: ['../../../shared/ui/list-page.scss', './activity-log-page.scss'],
})
export class ActivityLogPage {
  private readonly api = inject(ActivityLogApi);
  protected readonly list = injectUrlListState(['entityType']);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly entityTypes = Object.entries(ENTITY_TYPE_LABELS);
  protected readonly formatValue = formatValue;
  protected readonly systemLabel = $localize`Rendszer`;

  protected readonly entries = rxResource({
    params: () => this.list.query(),
    stream: ({ params }) => this.api.list(params),
  });
  protected readonly rows = computed(() => this.entries.value()?.data ?? []);
  protected readonly total = computed(() => this.entries.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const error = this.entries.error();
    return error ? generalErrorMessage(error) : null;
  });

  protected changes(entry: ActivityLogEntry): { field: string; from: unknown; to: unknown }[] {
    return Object.entries(entry.changes ?? {}).map(([field, c]) => ({
      field: FIELD_LABELS[field] ?? field,
      ...c,
    }));
  }

  protected onEntityType(value: string | null): void {
    this.list.update({ filters: { entityType: value ?? '' } });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }
}
