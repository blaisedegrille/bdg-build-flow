import {
  INVOICE_KINDS,
  INVOICE_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  type CancelInvoiceRequest,
  type InvoiceKind,
  type InvoiceStatus,
  type PaymentMethod,
  type PaymentStatus,
  type RecordPaymentRequest,
  type ReversePaymentRequest,
  type SaveInvoiceRequest,
} from '@buildflow/contracts';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { DECIMAL_LIMITS, IsDecimalString } from '../../common/decimal/is-decimal-string.js';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class SaveInvoiceDto implements SaveInvoiceRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  invoiceNumber!: string;

  @IsUUID()
  projectId!: string;

  @IsIn(INVOICE_KINDS)
  kind!: InvoiceKind;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @Matches(DATE, { message: 'issueDate must be a date (YYYY-MM-DD)' })
  issueDate!: string;

  @IsOptional()
  @Matches(DATE, { message: 'fulfilmentDate must be a date (YYYY-MM-DD)' })
  fulfilmentDate?: string | null;

  @Matches(DATE, { message: 'dueDate must be a date (YYYY-MM-DD)' })
  dueDate!: string;

  @IsDecimalString(DECIMAL_LIMITS.money)
  net!: string;

  @IsUUID()
  vatRateId!: string;

  @IsOptional()
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true })
  @MaxLength(1000)
  externalUrl?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class CancelInvoiceDto implements CancelInvoiceRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason!: string;

  @IsInt()
  @Min(1)
  version!: number;
}

export class RecordPaymentDto implements RecordPaymentRequest {
  @IsDecimalString(DECIMAL_LIMITS.money)
  amount!: string;

  @Matches(DATE, { message: 'paidOn must be a date (YYYY-MM-DD)' })
  paidOn!: string;

  @IsIn(PAYMENT_METHODS)
  method!: PaymentMethod;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reference?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class ReversePaymentDto implements ReversePaymentRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason!: string;
}

export class InvoiceQueryDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsIn(INVOICE_STATUSES)
  status?: InvoiceStatus;

  @IsOptional()
  @IsIn(PAYMENT_STATUSES)
  paymentStatus?: PaymentStatus;

  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsIn(['true'])
  overdue?: 'true';
}
