import { ApiPropertyOptional } from '@nestjs/swagger';
import { REPORT_EXPORT_FORMATS, type ReportExportFormat } from '@buildflow/contracts';
import { IsIn, IsOptional, IsUUID, Matches } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class ReportQueryDto {
  @ApiPropertyOptional({ description: 'First day (default: 1 January of this year).' })
  @IsOptional()
  @Matches(DATE, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ description: 'Last day, inclusive (default: today).' })
  @IsOptional()
  @Matches(DATE, { message: 'to must be YYYY-MM-DD' })
  to?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  projectId?: string;
}

export class ReportExportQueryDto extends ReportQueryDto {
  @ApiPropertyOptional({ enum: REPORT_EXPORT_FORMATS, default: 'xlsx' })
  @IsOptional()
  @IsIn(REPORT_EXPORT_FORMATS)
  format: ReportExportFormat = 'xlsx';
}
