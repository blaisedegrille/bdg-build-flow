import {
  RATE_BASES,
  USAGE_MODES,
  type AddLaborRateRequest,
  type RateBasis,
  type SaveEquipmentRateCardRequest,
  type SaveLaborCategoryRequest,
  type SaveWorkCategoryRequest,
  type SaveWorkItemTemplateRequest,
  type UsageMode,
} from '@buildflow/contracts';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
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

const CODE = /^[\p{L}\p{N}][\p{L}\p{N}._\-/]*$/u;

export class SaveLaborCategoryDto implements SaveLaborCategoryRequest {
  @IsString()
  @MaxLength(30)
  @Matches(CODE, { message: 'code may contain letters, digits, ".", "_", "-" and "/"' })
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class AddLaborRateDto implements AddLaborRateRequest {
  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  hourlyRate!: string;

  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'validFrom must be a date (YYYY-MM-DD)' })
  validFrom!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class SaveEquipmentRateCardDto implements SaveEquipmentRateCardRequest {
  @IsString()
  @MaxLength(30)
  @Matches(CODE, { message: 'code may contain letters, digits, ".", "_", "-" and "/"' })
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsIn(RATE_BASES)
  rateBasis!: RateBasis;

  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  rate!: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'validFrom must be a date (YYYY-MM-DD)' })
  validFrom?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class SaveWorkCategoryDto implements SaveWorkCategoryRequest {
  @IsOptional()
  @IsUUID()
  parentId?: string | null;

  @IsString()
  @MaxLength(30)
  @Matches(CODE, { message: 'code may contain letters, digits, ".", "_", "-" and "/"' })
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000)
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class TemplateMaterialDto {
  @IsUUID()
  materialId!: string;

  @IsDecimalString(DECIMAL_LIMITS.norm)
  normQty!: string;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.percent)
  wastePct?: string;
}

export class TemplateLaborDto {
  @IsUUID()
  laborCategoryId!: string;

  @IsDecimalString(DECIMAL_LIMITS.norm)
  normHours!: string;
}

export class TemplateEquipmentDto {
  @IsUUID()
  rateCardId!: string;

  @IsOptional()
  @IsIn(USAGE_MODES)
  usageMode?: UsageMode;

  @IsDecimalString(DECIMAL_LIMITS.norm)
  usageNorm!: string;
}

export class SaveWorkItemTemplateDto implements SaveWorkItemTemplateRequest {
  @IsString()
  @MaxLength(30)
  @Matches(CODE, { message: 'code may contain letters, digits, ".", "_", "-" and "/"' })
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(300)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @IsOptional()
  @IsUUID()
  workCategoryId?: string | null;

  @IsUUID()
  unitId!: string;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  additionalUnitCost?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notes?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => TemplateMaterialDto)
  materials!: TemplateMaterialDto[];

  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => TemplateLaborDto)
  labor!: TemplateLaborDto[];

  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => TemplateEquipmentDto)
  equipment!: TemplateEquipmentDto[];

  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class TemplateQueryDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsUUID()
  workCategoryId?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  active?: 'true' | 'false';
}
