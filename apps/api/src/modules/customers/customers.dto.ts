import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  CUSTOMER_TYPES,
  type CreateCustomerRequest,
  type CustomerContactInput,
  type CustomerType,
  type UpdateCustomerRequest,
} from '@buildflow/contracts';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsBoolean,
  IsEmail,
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
import { AddressDto } from '../company/company.dto.js';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';

export class CustomerContactDto implements CustomerContactInput {
  @IsOptional()
  @IsUUID()
  id?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  role!: string | null;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email!: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone!: string | null;

  @IsBoolean()
  isPrimary!: boolean;
}

export class CreateCustomerDto implements CreateCustomerRequest {
  @IsIn(CUSTOMER_TYPES)
  type!: CustomerType;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  taxNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  euVatNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  registrationNumber?: string | null;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => AddressDto)
  billingAddress?: AddressDto;

  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  notes?: string | null;

  @IsOptional()
  @ValidateNested({ each: true })
  @ArrayMaxSize(50)
  @Type(() => CustomerContactDto)
  contacts?: CustomerContactDto[];
}

export class UpdateCustomerDto extends CreateCustomerDto implements UpdateCustomerRequest {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  // Everything is optional on update.
  @IsOptional()
  @IsIn(CUSTOMER_TYPES)
  declare type: CustomerType;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  declare name: string;
}

export class CustomerQueryDto extends PageQueryDto {
  @ApiPropertyOptional({
    description: 'Name, tax number, e-mail or phone contains (accents ignored).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: CUSTOMER_TYPES })
  @IsOptional()
  @IsIn(CUSTOMER_TYPES)
  type?: CustomerType;

  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'])
  active?: 'true' | 'false';
}
