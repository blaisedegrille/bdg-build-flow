import type { WorkReportStatus } from '@buildflow/contracts';

export const WORK_REPORT_STATUS_LABELS: Record<WorkReportStatus, string> = {
  draft: $localize`Piszkozat`,
  submitted: $localize`Jóváhagyásra vár`,
  approved: $localize`Jóváhagyva`,
  rejected: $localize`Visszaküldve`,
};

export const WORK_REPORT_STATUS_COLORS: Record<WorkReportStatus, string> = {
  draft: '#78909c',
  submitted: '#f9a825',
  approved: '#2e7d32',
  rejected: '#c62828',
};
