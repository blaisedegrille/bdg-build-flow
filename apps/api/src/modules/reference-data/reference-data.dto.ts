import {
  PROJECT_STATUS_CATEGORIES,
  type ProjectStatusCategory,
  UNIT_DIMENSIONS,
  type UnitDimension,
  VAT_KINDS,
  type VatKind,
} from '@buildflow/contracts';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { DECIMAL_LIMITS, IsDecimalString } from '../../common/decimal/is-decimal-string.js';

const HEX = /^#[0-9a-fA-F]{6}$/;

export class CreateUnitDto {
  @Matches(/^[a-z0-9_]{1,16}$/, { message: 'code must be 1–16 lower-case letters, digits or _' })
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(50)
  name!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(10)
  symbol!: string;

  @IsIn(UNIT_DIMENSIONS)
  dimension!: UnitDimension;

  @IsBoolean()
  allowsDecimal!: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateUnitDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(10)
  symbol?: string;

  @IsOptional()
  @IsIn(UNIT_DIMENSIONS)
  dimension?: UnitDimension;

  @IsOptional()
  @IsBoolean()
  allowsDecimal?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateVatRateDto {
  @Matches(/^[A-Z0-9_]{1,10}$/, { message: 'code must be 1–10 upper-case letters, digits or _' })
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  label!: string;

  @IsDecimalString(DECIMAL_LIMITS.percent)
  ratePercent!: string;

  @IsIn(VAT_KINDS)
  kind!: VatKind;

  @IsOptional()
  @IsISO8601({ strict: true })
  validFrom!: string | null;

  @IsOptional()
  @IsISO8601({ strict: true })
  validTo!: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** Rate and kind are fixed once created: issued documents copy them, and history must stay true. */
export class UpdateVatRateDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  label?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  validFrom?: string | null;

  @IsOptional()
  @IsISO8601({ strict: true })
  validTo?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateProjectStatusDto {
  @Matches(/^[a-z][a-z0-9_]{0,39}$/, { message: 'key must be lower-case letters, digits or _' })
  key!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(50)
  name!: string;

  @IsIn(PROJECT_STATUS_CATEGORIES)
  category!: ProjectStatusCategory;

  @Matches(HEX)
  color!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  sortOrder?: number;
}

export class UpdateProjectStatusDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  name?: string;

  @IsOptional()
  @Matches(HEX)
  color?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
