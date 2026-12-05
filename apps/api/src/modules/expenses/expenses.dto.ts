import {
  COST_CATEGORIES,
  EXPENSE_ALLOCATIONS,
  EXPENSE_STATUSES,
  PAYMENT_STATUSES,
  type CalculateExpenseRequest,
  type CostCategory,
  type ExpenseAllocation,
  type ExpenseLineInput,
  type ExpenseStatus,
  type PaymentStatus,
  type SaveExpenseRequest,
  type VoidExpenseRequest,
} from '@buildflow/contracts';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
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

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class ExpenseLineDto implements ExpenseLineInput {
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  description!: string;

  @IsOptional()
  @IsUUID()
  materialId?: string | null;

  @IsDecimalString(DECIMAL_LIMITS.quantity)
  quantity!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(20)
  unitCode!: string;

  @IsDecimalString(DECIMAL_LIMITS.unitPrice)
  unitPriceNet!: string;

  @IsUUID()
  vatRateId!: string;

  @IsIn(EXPENSE_ALLOCATIONS)
  allocation!: ExpenseAllocation;

  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  @IsOptional()
  @IsUUID()
  phaseId?: string | null;

  @IsOptional()
  @IsUUID()
  warehouseId?: string | null;

  @IsOptional()
  @IsIn(COST_CATEGORIES)
  costCategory?: CostCategory;
}

export class SaveExpenseDto implements SaveExpenseRequest {
  @IsOptional()
  @IsUUID()
  supplierId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  vendorName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  documentNumber?: string | null;

  @Matches(DATE, { message: 'documentDate must be a date (YYYY-MM-DD)' })
  documentDate!: string;

  @IsOptional()
  @Matches(DATE, { message: 'fulfilmentDate must be a date (YYYY-MM-DD)' })
  fulfilmentDate?: string | null;

  @IsOptional()
  @Matches(DATE, { message: 'dueDate must be a date (YYYY-MM-DD)' })
  dueDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notes?: string | null;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ExpenseLineDto)
  lines!: ExpenseLineDto[];

  @IsOptional()
  @IsBoolean()
  post?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class VoidExpenseDto implements VoidExpenseRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason!: string;

  @IsInt()
  @Min(1)
  version!: number;
}

export class ExpenseVersionDto {
  @IsInt()
  @Min(1)
  version!: number;
}

export class ExpenseQueryDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsIn(EXPENSE_STATUSES)
  status?: ExpenseStatus;

  @IsOptional()
  @IsIn(PAYMENT_STATUSES)
  paymentStatus?: PaymentStatus;

  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @Matches(DATE, { message: 'from must be a date (YYYY-MM-DD)' })
  from?: string;

  @IsOptional()
  @Matches(DATE, { message: 'to must be a date (YYYY-MM-DD)' })
  to?: string;
}

class CalculateLineDto {
  @IsString()
  @MaxLength(40)
  quantity!: string;

  @IsString()
  @MaxLength(40)
  unitPriceNet!: string;

  @IsString()
  @MaxLength(40)
  vatRateId!: string;
}

export class CalculateExpenseDto implements CalculateExpenseRequest {
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => CalculateLineDto)
  lines!: CalculateLineDto[];
}
