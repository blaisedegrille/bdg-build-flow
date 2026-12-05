import {
  ADDITION_BASES,
  ADDITION_KINDS,
  ADDITION_METHODS,
  ESTIMATE_STATUSES,
  PRICING_MODES,
  QUOTATION_DETAIL_LEVELS,
  QUOTATION_KINDS,
  RATE_BASES,
  USAGE_MODES,
  type AdditionBase,
  type AdditionKind,
  type AdditionMethod,
  type CostAdditionInput,
  type CreateCostEstimateRequest,
  type EstimateEquipmentInput,
  type EstimateLaborInput,
  type EstimateMaterialInput,
  type EstimateStatus,
  type GenerateQuotationRequest,
  type MoveRequest,
  type PricingMode,
  type QuotationDetailLevel,
  type QuotationKind,
  type RateBasis,
  type RefreshPricesRequest,
  type SaveAdditionsRequest,
  type SaveItemRequest,
  type SaveSectionRequest,
  type UpdateCostEstimateRequest,
  type UsageMode,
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
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { DECIMAL_LIMITS, IsDecimalString } from '../../common/decimal/is-decimal-string.js';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';

export const MAX_ADDITIONS = 30;

class Versioned {
  @IsInt()
  @Min(1)
  version!: number;
}

export class VersionDto extends Versioned {}

export class CreateCostEstimateDto implements CreateCostEstimateRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  name!: string;

  @IsOptional()
  @IsUUID()
  customerId?: string | null;

  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  @IsOptional()
  @IsUUID()
  vatRateId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notes?: string | null;
}

export class UpdateCostEstimateDto extends Versioned implements UpdateCostEstimateRequest {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  name?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string | null;

  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  @IsOptional()
  @IsUUID()
  vatRateId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notes?: string | null;
}

export class SaveSectionDto extends Versioned implements SaveSectionRequest {
  @IsOptional()
  @IsString()
  @MaxLength(30)
  code?: string | null;

  @IsString()
  @MinLength(1)
  @MaxLength(300)
  name!: string;

  @IsOptional()
  @IsUUID()
  workCategoryId?: string | null;
}

export class MoveDto extends Versioned implements MoveRequest {
  @IsIn(['up', 'down'])
  direction!: 'up' | 'down';
}

export class EstimateMaterialDto implements EstimateMaterialInput {
  @IsOptional()
  @IsUUID()
  materialId?: string | null;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  unitCode?: string;

  @IsDecimalString(DECIMAL_LIMITS.norm)
  normQty!: string;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.percent)
  wastePct?: string;

  @IsOptional()
  @IsUUID()
  supplierId?: string | null;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  unitPrice?: string | null;
}

export class EstimateLaborDto implements EstimateLaborInput {
  @IsOptional()
  @IsUUID()
  laborCategoryId?: string | null;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @IsDecimalString(DECIMAL_LIMITS.norm)
  normHours!: string;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  hourlyRate?: string | null;
}

export class EstimateEquipmentDto implements EstimateEquipmentInput {
  @IsOptional()
  @IsUUID()
  rateCardId?: string | null;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsIn(RATE_BASES)
  rateBasis?: RateBasis;

  @IsOptional()
  @IsIn(USAGE_MODES)
  usageMode?: UsageMode;

  @IsDecimalString(DECIMAL_LIMITS.norm)
  usageQty!: string;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  rate?: string | null;
}

export class SaveItemDto extends Versioned implements SaveItemRequest {
  @IsUUID()
  sectionId!: string;

  @IsOptional()
  @IsUUID()
  templateId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  code?: string | null;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @IsOptional()
  @IsUUID()
  unitId?: string;

  @IsDecimalString(DECIMAL_LIMITS.quantity)
  quantity!: string;

  @IsOptional()
  @IsIn(PRICING_MODES)
  pricingMode?: PricingMode;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notes?: string | null;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  unitLaborCost?: string;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  unitMaterialCost?: string;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  unitMachineCost?: string;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.norm)
  laborHoursPerUnit?: string;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  unitAdditionalCost?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => EstimateMaterialDto)
  materials?: EstimateMaterialDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => EstimateLaborDto)
  labor?: EstimateLaborDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => EstimateEquipmentDto)
  equipment?: EstimateEquipmentDto[];
}

export class CostAdditionDto implements CostAdditionInput {
  @IsIn(ADDITION_KINDS)
  kind!: AdditionKind;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  label?: string | null;

  @IsIn(ADDITION_METHODS)
  method!: AdditionMethod;

  @IsOptional()
  @IsIn(ADDITION_BASES)
  base?: AdditionBase;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.percent)
  percent?: string | null;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.money)
  fixedAmount?: string | null;
}

export class SaveAdditionsDto extends Versioned implements SaveAdditionsRequest {
  @IsArray()
  @ArrayMaxSize(MAX_ADDITIONS)
  @ValidateNested({ each: true })
  @Type(() => CostAdditionDto)
  additions!: CostAdditionDto[];
}

export class RefreshPricesDto extends Versioned implements RefreshPricesRequest {
  @IsBoolean()
  materials!: boolean;

  @IsBoolean()
  labor!: boolean;

  @IsBoolean()
  equipment!: boolean;
}

export class CostEstimateQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(ESTIMATE_STATUSES)
  status?: EstimateStatus;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class EstimateRevisionQueryDto {
  @IsOptional()
  @IsUUID()
  revisionId?: string;
}

export class EstimatePdfQueryDto extends EstimateRevisionQueryDto {
  @IsOptional()
  @IsIn(['internal', 'external'])
  variant?: 'internal' | 'external';
}

export class GenerateQuotationDto implements GenerateQuotationRequest {
  @IsIn(QUOTATION_DETAIL_LEVELS)
  detail!: QuotationDetailLevel;

  @IsOptional()
  @IsIn(QUOTATION_KINDS)
  kind?: QuotationKind;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string | null;

  @IsOptional()
  @IsUUID()
  projectId?: string | null;
}
