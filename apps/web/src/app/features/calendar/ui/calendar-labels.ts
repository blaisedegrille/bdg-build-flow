import type { CalendarEventType, CalendarItem, CalendarItemKind } from '@buildflow/contracts';

export const EVENT_TYPE_LABELS: Record<CalendarEventType, string> = {
  site_visit: $localize`Helyszíni bejárás`,
  meeting: $localize`Megbeszélés`,
  deadline: $localize`Határidő`,
  other: $localize`Egyéb`,
};

export const KIND_LABELS: Record<CalendarItemKind, string> = {
  event: $localize`Események`,
  task: $localize`Feladatok`,
  project: $localize`Projektek`,
  phase: $localize`Munkafázisok`,
  maintenance: $localize`Karbantartás`,
  equipment_return: $localize`Eszköz-visszavétel`,
};

const EVENT_COLORS: Record<CalendarEventType, string> = {
  site_visit: '#2e7d32',
  meeting: '#1565c0',
  deadline: '#c62828',
  other: '#546e7a',
};

const KIND_COLORS: Record<Exclude<CalendarItemKind, 'event'>, string> = {
  task: '#6a1b9a',
  project: '#00838f',
  phase: '#00695c',
  maintenance: '#e65100',
  equipment_return: '#6d4c41',
};

export function itemColor(i: CalendarItem): string {
  return i.kind === 'event' ? EVENT_COLORS[i.eventType ?? 'other'] : KIND_COLORS[i.kind];
}

/** Whether the item is finished (shown faded). */
export function itemDone(i: CalendarItem): boolean {
  return i.status === 'completed';
}
