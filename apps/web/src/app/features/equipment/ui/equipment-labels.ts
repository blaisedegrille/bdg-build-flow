import type {
  EquipmentCondition,
  EquipmentStatus,
  ServiceKind,
  ServiceStatus,
} from '@buildflow/contracts';

export const EQUIPMENT_STATUS_LABELS: Record<EquipmentStatus, string> = {
  available: $localize`Elérhető`,
  assigned: $localize`Kiadva`,
  in_maintenance: $localize`Karbantartás alatt`,
  in_repair: $localize`Javítás alatt`,
  retired: $localize`Selejtezve`,
  lost: $localize`Elveszett`,
};

export const EQUIPMENT_STATUS_COLORS: Record<EquipmentStatus, string> = {
  available: '#43a047',
  assigned: '#1e88e5',
  in_maintenance: '#fb8c00',
  in_repair: '#e53935',
  retired: '#757575',
  lost: '#6d4c41',
};

export const CONDITION_LABELS: Record<EquipmentCondition, string> = {
  new: $localize`Új`,
  good: $localize`Jó`,
  fair: $localize`Használt, működik`,
  poor: $localize`Rossz`,
  unusable: $localize`Használhatatlan`,
};

export const SERVICE_KIND_LABELS: Record<ServiceKind, string> = {
  maintenance: $localize`Karbantartás`,
  repair: $localize`Javítás`,
  inspection: $localize`Felülvizsgálat`,
  damage_report: $localize`Kárbejelentés`,
};

export const SERVICE_STATUS_LABELS: Record<ServiceStatus, string> = {
  open: $localize`Nyitott`,
  in_progress: $localize`Folyamatban`,
  done: $localize`Kész`,
  cancelled: $localize`Elvetve`,
};

export const SERVICE_STATUS_COLORS: Record<ServiceStatus, string> = {
  open: '#fb8c00',
  in_progress: '#1e88e5',
  done: '#43a047',
  cancelled: '#757575',
};
