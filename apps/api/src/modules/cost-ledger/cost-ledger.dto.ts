import {
  COST_CATEGORIES,
  type CostCategory,
  type ManualCostRequest,
  type ReverseCostRequest,
} from '@buildflow/contracts';
import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { DECIMAL_LIMITS, IsDecimalString } from '../../common/decimal/is-decimal-string.js';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';

export class CostEntryQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(COST_CATEGORIES)
  category?: CostCategory;

  @IsOptional()
  @IsUUID()
  phaseId?: string;
}

export class ManualCostDto implements ManualCostRequest {
  @IsDateString({ strict: true })
  costDate!: string;

  @IsIn(COST_CATEGORIES)
  category!: CostCategory;

  @IsDecimalString({ ...DECIMAL_LIMITS.money, allowNegative: true })
  amountNet!: string;

  @IsOptional()
  @IsUUID()
  phaseId?: string | null;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  description!: string;
}

export class ReverseCostDto implements ReverseCostRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}
