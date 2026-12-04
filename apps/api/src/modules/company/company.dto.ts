import type { UpdateCompanyRequest } from '@buildflow/contracts';
import { Type } from 'class-transformer';
import {
  IsEmail,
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

const HEX = /^#[0-9a-fA-F]{6}$/;

export class AddressDto {
  @IsOptional()
  @IsString()
  @MaxLength(20)
  postalCode!: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  city!: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  street!: string | null;

  @IsString()
  @Matches(/^[A-Z]{2}$/)
  country!: string;
}

export class UpdateCompanyDto implements UpdateCompanyRequest {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  legalName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  shortName?: string | null;

  /** Hungarian tax number: 12345678-1-12. Other formats allowed for foreign companies. */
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
  @ValidateNested()
  @Type(() => AddressDto)
  address?: AddressDto;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string | null;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  website?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  bankAccount?: string | null;

  @IsOptional()
  @Matches(/^[A-Z]{3}$/)
  defaultCurrency?: string;

  @IsOptional()
  @IsUUID()
  defaultVatRateId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  defaultQuotationTerms?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  defaultPaymentTerms?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  paymentDueDays?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  quotationValidityDays?: number;

  @IsOptional()
  @Matches(HEX)
  primaryColor?: string;

  @IsOptional()
  @Matches(HEX)
  secondaryColor?: string | null;

  @IsOptional()
  @Matches(HEX)
  accentColor?: string | null;

  @IsOptional()
  @IsIn(['light', 'dark', 'system'])
  defaultTheme?: 'light' | 'dark' | 'system';

  @IsOptional()
  @IsString()
  @MaxLength(200)
  loginTagline?: string | null;
}
