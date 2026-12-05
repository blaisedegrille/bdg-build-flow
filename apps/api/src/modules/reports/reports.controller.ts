import { Controller, Get, Param, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { ItemResponse, ReportInfo, ReportResult } from '@buildflow/contracts';
import type { Response } from 'express';
import { attachment } from '../../common/http/content-disposition.js';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { reportCsv, reportXlsx } from './report-export.js';
import { ReportExportQueryDto, ReportQueryDto } from './reports.dto.js';
import { EXPORT_ROWS, ReportsService } from './reports.service.js';
import { HeavyEndpoint } from '../../common/http/throttle.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** The reports this user may run. */
  @Get()
  @RequirePermissions('reports.read')
  list(@CurrentAuthUser() user: AuthUser): ItemResponse<ReportInfo[]> {
    return { data: this.reports.available(user) };
  }

  @Get(':key')
  @RequirePermissions('reports.read')
  async run(
    @CurrentAuthUser() user: AuthUser,
    @Param('key') key: string,
    @Query() q: ReportQueryDto,
  ): Promise<ItemResponse<ReportResult>> {
    return { data: await this.reports.run(user, key, q) };
  }

  @Get(':key/export')
  @HeavyEndpoint()
  @RequirePermissions('reports.read')
  async export(
    @CurrentAuthUser() user: AuthUser,
    @Param('key') key: string,
    @Query() q: ReportExportQueryDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const result = await this.reports.run(user, key, q, EXPORT_ROWS);
    const period = result.from && result.to ? `_${result.from}_${result.to}` : '';
    const csv = q.format === 'csv';
    const body = csv ? reportCsv(result) : reportXlsx(result);
    res.setHeader(
      'Content-Disposition',
      attachment(`${result.info.key}${period}.${csv ? 'csv' : 'xlsx'}`),
    );
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(body, {
      type: csv ? 'text/csv; charset=utf-8' : XLSX,
      length: body.length,
    });
  }
}
