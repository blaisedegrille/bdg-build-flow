/**
 * Equipment rules (W11), pure so they can be tested without a database.
 */
import type { EquipmentStatus, ServiceKind, ServiceStatus } from '@buildflow/contracts';

export interface StatusInputs {
  current: EquipmentStatus;
  hasOpenAssignment: boolean;
  /** Kinds of the service records currently in progress. */
  inProgress: ServiceKind[];
}

/**
 * The status that follows from assignments and service work. Retired and lost items keep
 * their status; an assigned item stays assigned while it is out; otherwise work in
 * progress decides (repair before maintenance), and the rest is available.
 */
export function deriveStatus(s: StatusInputs): EquipmentStatus {
  if (s.current === 'retired' || s.current === 'lost') return s.current;
  if (s.hasOpenAssignment) return 'assigned';
  if (s.inProgress.includes('repair')) return 'in_repair';
  if (s.inProgress.includes('maintenance')) return 'in_maintenance';
  return 'available';
}

const TRANSITIONS: Record<ServiceStatus, readonly ServiceStatus[]> = {
  open: ['in_progress', 'done', 'cancelled'],
  in_progress: ['done', 'cancelled'],
  done: [],
  cancelled: [],
};

/** Done and cancelled records are final: a done record may already have posted its cost. */
export function canMoveService(from: ServiceStatus, to: ServiceStatus): boolean {
  return from === to ? from !== 'done' && from !== 'cancelled' : TRANSITIONS[from].includes(to);
}

/** `YYYY-MM-DD` plus whole days (calendar arithmetic, no time zones involved). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * The next due date of a plan: an explicit date wins; otherwise the last service (or
 * today) plus the interval in days; hour-based plans without a day interval have none.
 */
export function nextDue(
  explicit: string | null | undefined,
  lastDoneAt: string | null,
  intervalDays: number | null,
  today: string,
): string | null {
  if (explicit) return explicit;
  if (!intervalDays) return null;
  return addDays(lastDoneAt ?? today, intervalDays);
}
