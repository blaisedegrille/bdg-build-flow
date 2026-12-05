import {
  ADJUSTMENT_REASONS,
  ADJUSTMENT_TYPES,
  MOVEMENT_TYPES,
  RESERVATION_STATUSES,
  type AdjustmentReason,
  type AdjustmentRequest,
  type AdjustmentType,
  type CreateReservationRequest,
  type IssueRequest,
  type MovementType,
  type ReceiptRequest,
  type ReservationStatus,
  type ReturnRequest,
  type SaveWarehouseRequest,
  type TransferRequest,
  type UpdateWarehouseRequest,
} from '@buildflow/contracts';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { DECIMAL_LIMITS, IsDecimalString } from '../../common/decimal/is-decimal-string.js';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';

const MAX_LINES = 200;

export class SaveWarehouseDto implements SaveWarehouseRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string | null;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class UpdateWarehouseDto implements UpdateWarehouseRequest {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  code?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string | null;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class StockQueryDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsUUID()
  materialId?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  belowMinimum?: 'true' | 'false';

  @IsOptional()
  @IsIn(['true', 'false'])
  includeEmpty?: 'true' | 'false';
}

export class MovementQueryDto extends PageQueryDto {
  @IsOptional()
  @IsUUID()
  materialId?: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsIn(MOVEMENT_TYPES)
  type?: MovementType;
}

class MovementCommonDto {
  @IsOptional()
  @IsISO8601({ strict: true })
  occurredAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  documentRef?: string | null;
}

class ReceiptLineDto {
  @IsUUID()
  materialId!: string;

  @IsDecimalString(DECIMAL_LIMITS.quantity)
  quantity!: string;

  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  unitCost!: string;
}

export class ReceiptDto extends MovementCommonDto implements ReceiptRequest {
  @IsUUID()
  warehouseId!: string;

  @IsOptional()
  @IsUUID()
  supplierId?: string | null;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => ReceiptLineDto)
  lines!: ReceiptLineDto[];

  @IsOptional()
  @IsBoolean()
  updatePrices?: boolean;
}

class IssueLineDto {
  @IsUUID()
  materialId!: string;

  @IsDecimalString(DECIMAL_LIMITS.quantity)
  quantity!: string;

  @IsOptional()
  @IsUUID()
  reservationId?: string | null;
}

export class IssueDto extends MovementCommonDto implements IssueRequest {
  @IsUUID()
  warehouseId!: string;

  @IsUUID()
  projectId!: string;

  @IsOptional()
  @IsUUID()
  phaseId?: string | null;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => IssueLineDto)
  lines!: IssueLineDto[];
}

class QuantityLineDto {
  @IsUUID()
  materialId!: string;

  @IsDecimalString(DECIMAL_LIMITS.quantity)
  quantity!: string;
}

export class ReturnDto extends MovementCommonDto implements ReturnRequest {
  @IsUUID()
  warehouseId!: string;

  @IsUUID()
  projectId!: string;

  @IsOptional()
  @IsUUID()
  phaseId?: string | null;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => QuantityLineDto)
  lines!: QuantityLineDto[];
}

export class TransferDto extends MovementCommonDto implements TransferRequest {
  @IsUUID()
  fromWarehouseId!: string;

  @IsUUID()
  toWarehouseId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => QuantityLineDto)
  lines!: QuantityLineDto[];
}

class AdjustmentLineDto {
  @IsUUID()
  materialId!: string;

  @IsDecimalString(DECIMAL_LIMITS.quantity)
  quantity!: string;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  unitCost?: string | null;
}

export class AdjustmentDto extends MovementCommonDto implements AdjustmentRequest {
  @IsUUID()
  warehouseId!: string;

  @IsIn(ADJUSTMENT_TYPES)
  type!: AdjustmentType;

  @IsIn(ADJUSTMENT_REASONS)
  reasonCode!: AdjustmentReason;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => AdjustmentLineDto)
  lines!: AdjustmentLineDto[];
}

export class ReservationQueryDto extends PageQueryDto {
  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsUUID()
  materialId?: string;

  @IsOptional()
  @IsIn(RESERVATION_STATUSES)
  status?: ReservationStatus;
}

export class CreateReservationDto implements CreateReservationRequest {
  @IsUUID()
  projectId!: string;

  @IsOptional()
  @IsUUID()
  phaseId?: string | null;

  @IsUUID()
  materialId!: string;

  @IsUUID()
  warehouseId!: string;

  @IsDecimalString(DECIMAL_LIMITS.quantity)
  quantity!: string;

  @IsOptional()
  @IsUUID()
  requirementId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class VersionDto {
  @IsInt()
  @Min(1)
  version!: number;
}
