import type { ReportColumnType, ReportGroup } from '@buildflow/contracts';
import { formatDecimal, formatMoney } from '../../../shared/format/decimal';

/** A report value as shown on screen (exports keep exact numbers). */
export function formatReportValue(type: ReportColumnType, value: string | null): string {
  if (value === null || value === '') return '–';
  switch (type) {
    case 'money':
      return formatMoney(value);
    case 'count':
      return formatDecimal(value, 0);
    case 'hours':
      return formatDecimal(value, 2, true);
    case 'quantity':
      return formatDecimal(value, 4, true);
    case 'percent':
      return `${formatDecimal(value, 1)}\u00a0%`;
    case 'date':
      return `${value.replace(/-/g, '. ')}.`;
    case 'month': {
      const [y, m] = value.split('-').map(Number);
      return new Date(y!, (m ?? 1) - 1, 1).toLocaleDateString('hu-HU', {
        year: 'numeric',
        month: 'long',
      });
    }
    default:
      return value;
  }
}

export const isNumeric = (type: ReportColumnType): boolean =>
  ['money', 'count', 'hours', 'quantity', 'percent'].includes(type);

export const REPORT_GROUP_LABELS: Record<ReportGroup, string> = {
  projects: $localize`Projektek`,
  finance: $localize`Pénzügy`,
  resources: $localize`Erőforrások`,
  sales: $localize`Értékesítés`,
};

export const REPORT_GROUP_ORDER: ReportGroup[] = ['projects', 'finance', 'resources', 'sales'];
