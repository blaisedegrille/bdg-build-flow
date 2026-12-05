import {
  WORK_REPORT_STATUSES,
  type RejectWorkReportRequest,
  type ReopenWorkReportRequest,
  type SaveWorkReportRequest,
  type WorkReportEntryInput,
  type WorkReportEquipmentInput,
  type WorkReportMaterialInput,
  type WorkReportStatus,
} from '@buildflow/contracts';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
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
  ValidateNested,
} from 'class-validator';
import { DECIMAL_LIMITS, IsDecimalString } from '../../common/decimal/is-decimal-string.js';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class WorkReportEntryDto implements WorkReportEntryInput {
  @IsUUID()
  employeeId!: string;

  @IsOptional()
  @Matches(TIME, { message: 'startTime must be HH:MM' })
  startTime?: string | null;

  @IsOptional()
  @Matches(TIME, { message: 'endTime must be HH:MM' })
  endTime?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(600)
  breakMinutes?: number;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.hours)
  hours?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;
}

export class WorkReportMaterialDto implements WorkReportMaterialInput {
  @IsOptional()
  @IsUUID()
  materialId?: string | null;

  @IsString()
  @MinLength(1)
  @MaxLength(300)
  description!: string;

  @IsDecimalString(DECIMAL_LIMITS.quantity)
  quantity!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(20)
  unitCode!: string;
}

export class WorkReportEquipmentDto implements WorkReportEquipmentInput {
  @IsUUID()
  equipmentId!: string;

  @IsDecimalString(DECIMAL_LIMITS.hours)
  usageHours!: string;
}

export class SaveWorkReportDto implements SaveWorkReportRequest {
  @IsUUID()
  projectId!: string;

  @IsOptional()
  @IsUUID()
  phaseId?: string | null;

  @Matches(DATE, { message: 'reportDate must be a date (YYYY-MM-DD)' })
  reportDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => WorkReportEntryDto)
  entries!: WorkReportEntryDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => WorkReportMaterialDto)
  materials?: WorkReportMaterialDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => WorkReportEquipmentDto)
  equipment?: WorkReportEquipmentDto[];

  @IsOptional()
  @IsUUID()
  clientRef?: string | null;

  @IsOptional()
  @IsBoolean()
  submit?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class ReasonDto implements RejectWorkReportRequest, ReopenWorkReportRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason!: string;

  @IsInt()
  @Min(1)
  version!: number;
}

export class WorkReportVersionDto {
  @IsInt()
  @Min(1)
  version!: number;
}

export class WorkReportQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(WORK_REPORT_STATUSES)
  status?: WorkReportStatus;

  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @IsOptional()
  @Matches(DATE, { message: 'from must be a date (YYYY-MM-DD)' })
  from?: string;

  @IsOptional()
  @Matches(DATE, { message: 'to must be a date (YYYY-MM-DD)' })
  to?: string;

  @IsOptional()
  @IsIn(['true'])
  mine?: 'true';
}
