import type { DocumentEntityType } from '@buildflow/contracts';

/** Icon for a file's type. */
export function fileIcon(mimeType: string): string {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType === 'application/pdf') return 'picture_as_pdf';
  if (mimeType.includes('spreadsheet')) return 'table';
  return 'description';
}

/** `1,2 MB` style sizes. */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} kB`;
  return `${(kb / 1024).toLocaleString('hu-HU', { maximumFractionDigits: 1 })} MB`;
}

export const ENTITY_LABELS: Record<DocumentEntityType, string> = {
  project: $localize`Projekt`,
  customer: $localize`Ügyfél`,
  quotation: $localize`Ajánlat`,
  cost_estimate: $localize`Költségvetés`,
  supplier: $localize`Szállító`,
  equipment: $localize`Eszköz`,
  work_report: $localize`Munkalap`,
  task: $localize`Feladat`,
  expense: $localize`Kiadás`,
  invoice: $localize`Számla`,
};

/** App route of a linked entity, where there is one. */
export function entityRoute(type: DocumentEntityType, id: string): string[] | null {
  const routes: Partial<Record<DocumentEntityType, string>> = {
    project: '/projects',
    customer: '/customers',
    quotation: '/quotations',
    cost_estimate: '/estimates',
    equipment: '/equipment',
    work_report: '/work-reports',
    expense: '/expenses',
    invoice: '/invoices',
  };
  const base = routes[type];
  return base ? [base, id] : null;
}

/** Accepted by the server (checked again by content there). */
export const ACCEPT =
  'image/png,image/jpeg,image/webp,application/pdf,.docx,.xlsx,' +
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document,' +
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
