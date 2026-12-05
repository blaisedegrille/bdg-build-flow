import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  DISCOUNT_TYPES,
  QUOTATION_ITEM_CATEGORIES,
  QUOTATION_KINDS,
  type CreateQuotationRequest,
  type DiscountType,
  type QuotationDecisionRequest,
  type QuotationItemCategory,
  type QuotationItemInput,
  type QuotationKind,
  type UpdateQuotationDraftRequest,
} from '@buildflow/contracts';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { DECIMAL_LIMITS, IsDecimalString } from '../../common/decimal/is-decimal-string.js';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';

const DATE = { strict: true, strictSeparator: true } as const;
export const MAX_QUOTATION_ITEMS = 500;

export class QuotationItemDto implements QuotationItemInput {
  @IsOptional()
  @IsIn(QUOTATION_ITEM_CATEGORIES)
  category?: QuotationItemCategory | null;

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  description!: string;

  @IsDecimalString(DECIMAL_LIMITS.quantity)
  quantity!: string;

  @IsUUID()
  unitId!: string;

  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  unitPrice!: string;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.percent)
  discountPercent?: string;

  @IsUUID()
  vatRateId!: string;
}

export class CreateQuotationDto implements CreateQuotationRequest {
  @IsUUID()
  customerId!: string;

  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  @IsOptional()
  @IsIn(QUOTATION_KINDS)
  kind?: QuotationKind;

  @IsString()
  @MinLength(1)
  @MaxLength(300)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  description?: string | null;

  @IsOptional()
  @IsISO8601(DATE)
  issueDate?: string;

  @IsOptional()
  @IsISO8601(DATE)
  validUntil?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_QUOTATION_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => QuotationItemDto)
  items?: QuotationItemDto[];
}

export class UpdateQuotationDraftDto implements UpdateQuotationDraftRequest {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  description?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  notes?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  paymentTerms?: string | null;

  @IsOptional()
  @IsISO8601(DATE)
  issueDate?: string;

  @IsOptional()
  @IsISO8601(DATE)
  validUntil?: string;

  @IsOptional()
  @IsIn(DISCOUNT_TYPES)
  discountType?: DiscountType;

  @IsOptional()
  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  discountValue?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_QUOTATION_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => QuotationItemDto)
  items?: QuotationItemDto[];

  @IsOptional()
  @IsUUID()
  projectId?: string | null;
}

export class QuotationVersionDto {
  @IsInt()
  @Min(1)
  version!: number;
}

export class QuotationDecisionDto implements QuotationDecisionRequest {
  @IsInt()
  @Min(1)
  version!: number;

  @IsIn(['accepted', 'rejected'])
  decision!: 'accepted' | 'rejected';

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}

export class QuotationQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Comma-separated statuses, or "open" (sent or viewed).' })
  @IsOptional()
  @Matches(/^(open|[a-z_]+(,[a-z_]+)*)$/)
  status?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsIn(QUOTATION_KINDS)
  kind?: QuotationKind;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class RevisionQueryDto {
  @IsOptional()
  @IsUUID()
  revisionId?: string;
}
