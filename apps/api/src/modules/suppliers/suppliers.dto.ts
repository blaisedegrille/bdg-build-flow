import {
  SUPPLIER_KINDS,
  type CreateSupplierRequest,
  type SupplierKind,
  type UpdateSupplierRequest,
} from '@buildflow/contracts';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';
import { AddressDto } from '../company/company.dto.js';

export class CreateSupplierDto implements CreateSupplierRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsIn(SUPPLIER_KINDS)
  kind!: SupplierKind;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  taxNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  contactName?: string | null;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  website?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => AddressDto)
  address?: AddressDto;

  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  notes?: string | null;
}

export class UpdateSupplierDto extends CreateSupplierDto implements UpdateSupplierRequest {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  declare name: string;

  @IsOptional()
  @IsIn(SUPPLIER_KINDS)
  declare kind: SupplierKind;
}

export class SupplierQueryDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsIn(SUPPLIER_KINDS)
  kind?: SupplierKind;

  @IsOptional()
  @IsIn(['true', 'false'])
  active?: 'true' | 'false';
}
