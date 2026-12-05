import {
  PRICE_TYPES,
  type CreateMaterialRequest,
  type PriceType,
  type RecordMaterialPriceRequest,
  type SaveMaterialCategoryRequest,
  type SupplierMaterialInput,
  type UpdateMaterialRequest,
} from '@buildflow/contracts';
import {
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
} from 'class-validator';
import { DECIMAL_LIMITS, IsDecimalString } from '../../common/decimal/is-decimal-string.js';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';

export class SaveMaterialCategoryDto implements SaveMaterialCategoryRequest {
  @IsOptional()
  @IsUUID()
  parentId?: string | null;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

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

export class CreateMaterialDto implements CreateMaterialRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  @Matches(/^\S(.*\S)?$/, { message: 'sku must not start or end with spaces' })
  sku!: string;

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
  categoryId?: string | null;

  @IsUUID()
  unitId!: string;

  @IsOptional()
  @IsBoolean()
  isStockTracked?: boolean;

  @IsOptional()
  @IsUUID()
  defaultSupplierId?: string | null;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.quantity)
  minStockLevel?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notes?: string | null;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  purchasePrice?: string | null;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  sellingPrice?: string | null;
}

export class UpdateMaterialDto extends CreateMaterialDto implements UpdateMaterialRequest {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  @Matches(/^\S(.*\S)?$/, { message: 'sku must not start or end with spaces' })
  declare sku: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  declare name: string;

  @IsOptional()
  @IsUUID()
  declare unitId: string;
}

export class MaterialQueryDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  active?: 'true' | 'false';
}

export class RecordMaterialPriceDto implements RecordMaterialPriceRequest {
  @IsIn(PRICE_TYPES)
  priceType!: PriceType;

  @IsOptional()
  @IsUUID()
  supplierId?: string | null;

  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  unitPrice!: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  validFrom?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class SupplierMaterialDto implements Omit<SupplierMaterialInput, 'supplierId'> {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  supplierSku?: string | null;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.quantity)
  packSize?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  leadTimeDays?: number | null;

  @IsOptional()
  @IsBoolean()
  isPreferred?: boolean;
}
