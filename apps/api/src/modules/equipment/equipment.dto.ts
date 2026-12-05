import {
  EQUIPMENT_CONDITIONS,
  EQUIPMENT_STATUSES,
  MANUAL_EQUIPMENT_STATUSES,
  SERVICE_KINDS,
  SERVICE_STATUSES,
  type AssignEquipmentRequest,
  type ChangeEquipmentStatusRequest,
  type CreateEquipmentRequest,
  type CreateServiceRecordRequest,
  type EquipmentCondition,
  type EquipmentStatus,
  type ManualEquipmentStatus,
  type ReturnEquipmentRequest,
  type SaveEquipmentCategoryRequest,
  type SaveMaintenancePlanRequest,
  type ServiceKind,
  type ServiceStatus,
  type UpdateEquipmentRequest,
  type UpdateServiceRecordRequest,
} from '@buildflow/contracts';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { DECIMAL_LIMITS, IsDecimalString } from '../../common/decimal/is-decimal-string.js';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = (field: string) => ({ message: `${field} must be a date (YYYY-MM-DD)` });

export class SaveEquipmentCategoryDto implements SaveEquipmentCategoryRequest {
  @IsOptional()
  @IsUUID()
  parentId?: string | null;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsUUID()
  defaultRateCardId?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000)
  sortOrder?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class CreateEquipmentDto implements CreateEquipmentRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  @Matches(/^\S(.*\S)?$/, { message: 'internalCode must not start or end with spaces' })
  internalCode!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  manufacturer?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  model?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  serialNumber?: string | null;

  @IsOptional()
  @Matches(DATE, date('purchaseDate'))
  purchaseDate?: string | null;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.money)
  purchasePrice?: string | null;

  @IsOptional()
  @IsIn(EQUIPMENT_CONDITIONS)
  condition?: EquipmentCondition;

  @IsOptional()
  @IsUUID()
  homeWarehouseId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  storageLocation?: string | null;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  internalHourlyRate?: string | null;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  internalDailyRate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notes?: string | null;
}

export class UpdateEquipmentDto extends CreateEquipmentDto implements UpdateEquipmentRequest {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  @Matches(/^\S(.*\S)?$/, { message: 'internalCode must not start or end with spaces' })
  declare internalCode: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  declare name: string;
}

export class ChangeEquipmentStatusDto implements ChangeEquipmentStatusRequest {
  @IsIn(MANUAL_EQUIPMENT_STATUSES)
  status!: ManualEquipmentStatus;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string | null;

  @IsInt()
  @Min(1)
  version!: number;
}

export class AssignEquipmentDto implements AssignEquipmentRequest {
  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  @IsOptional()
  @IsUUID()
  employeeId?: string | null;

  @IsOptional()
  @Matches(DATE, date('expectedReturnAt'))
  expectedReturnAt?: string | null;

  @IsOptional()
  @IsIn(EQUIPMENT_CONDITIONS)
  condition?: EquipmentCondition;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  @IsInt()
  @Min(1)
  version!: number;
}

export class ReturnEquipmentDto implements ReturnEquipmentRequest {
  @IsIn(EQUIPMENT_CONDITIONS)
  condition!: EquipmentCondition;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  @IsInt()
  @Min(1)
  version!: number;
}

export class SaveMaintenancePlanDto implements SaveMaintenancePlanRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  intervalDays?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000)
  intervalHours?: number | null;

  @IsOptional()
  @Matches(DATE, date('lastDoneAt'))
  lastDoneAt?: string | null;

  @IsOptional()
  @Matches(DATE, date('nextDueAt'))
  nextDueAt?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class CreateServiceRecordDto implements CreateServiceRecordRequest {
  @IsIn(SERVICE_KINDS)
  kind!: ServiceKind;

  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  description!: string;

  @IsOptional()
  @IsUUID()
  planId?: string | null;

  @IsOptional()
  @IsIn(['open', 'in_progress', 'done'])
  status?: 'open' | 'in_progress' | 'done';

  @IsOptional()
  @Matches(DATE, date('performedAt'))
  performedAt?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  resolution?: string | null;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.money)
  costNet?: string | null;

  @IsOptional()
  @IsUUID()
  supplierId?: string | null;

  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  performedBy?: string | null;
}

export class UpdateServiceRecordDto implements UpdateServiceRecordRequest {
  @IsOptional()
  @IsIn(SERVICE_STATUSES)
  status?: ServiceStatus;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  description?: string;

  @IsOptional()
  @Matches(DATE, date('performedAt'))
  performedAt?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  resolution?: string | null;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.money)
  costNet?: string | null;

  @IsOptional()
  @IsUUID()
  supplierId?: string | null;

  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  performedBy?: string | null;

  @IsInt()
  @Min(1)
  version!: number;
}

export class EquipmentQueryDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsIn(EQUIPMENT_STATUSES)
  status?: EquipmentStatus;

  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @IsOptional()
  @IsIn(['true'])
  maintenanceDue?: 'true';
}
