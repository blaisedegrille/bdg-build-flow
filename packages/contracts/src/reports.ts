/** Reports (Phase 6c): read-only, computed in the database, exportable. */
export const REPORT_KEYS = [
  'project-profitability',
  'project-schedule',
  'monthly-finance',
  'receivables',
  'labour-hours',
  'material-consumption',
  'inventory-value',
  'low-stock',
  'equipment-utilization',
  'quotation-performance',
  'pending-quotations',
] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

export type ReportFilter = 'period' | 'project';
export type ReportGroup = 'projects' | 'finance' | 'resources' | 'sales';

/** How a value is shown: all values travel as strings (decimals exact), or null. */
export type ReportColumnType =
  'text' | 'date' | 'month' | 'count' | 'quantity' | 'hours' | 'money' | 'percent';

export interface ReportColumn {
  key: string;
  label: string;
  type: ReportColumnType;
  /** Summed in the totals row. */
  total?: boolean;
}

export interface ReportInfo {
  key: ReportKey;
  group: ReportGroup;
  title: string;
  description: string;
  filters: ReportFilter[];
}

export type ReportRow = Record<string, string | null>;

export interface ReportResult {
  info: ReportInfo;
  columns: ReportColumn[];
  rows: ReportRow[];
  /** Sums of the `total` columns; null when no column is summed. */
  totals: ReportRow | null;
  /** The period used (defaults filled in), for period reports. */
  from: string | null;
  to: string | null;
  /** More rows matched than a report returns. */
  truncated: boolean;
  generatedAt: string;
}

export interface ReportQuery {
  from?: string;
  to?: string;
  projectId?: string;
}

export const REPORT_EXPORT_FORMATS = ['xlsx', 'csv'] as const;
export type ReportExportFormat = (typeof REPORT_EXPORT_FORMATS)[number];
