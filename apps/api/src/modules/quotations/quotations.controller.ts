import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { ItemResponse, ListResponse, Quotation, QuotationSummary } from '@buildflow/contracts';
import type { Response } from 'express';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import {
  CreateQuotationDto,
  QuotationDecisionDto,
  QuotationQueryDto,
  QuotationVersionDto,
  RevisionQueryDto,
  UpdateQuotationDraftDto,
} from './quotations.dto.js';
import { QuotationsService } from './quotations.service.js';

/** RFC 6266 attachment header with an ASCII fallback and the UTF-8 name. */
function attachment(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

@ApiTags('quotations')
@ApiBearerAuth()
@Controller('quotations')
export class QuotationsController {
  constructor(private readonly quotations: QuotationsService) {}

  @Get()
  @RequirePermissions('quotations.read')
  list(
    @Query() query: QuotationQueryDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ListResponse<QuotationSummary>> {
    return this.quotations.list(user, query);
  }

  @Get(':id')
  @RequirePermissions('quotations.read')
  async get(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: RevisionQueryDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Quotation>> {
    return { data: await this.quotations.get(user, id, query.revisionId) };
  }

  @Post()
  @RequirePermissions('quotations.create')
  async create(
    @Body() body: CreateQuotationDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Quotation>> {
    return { data: await this.quotations.create(user, body) };
  }

  /** Saves the current draft revision. */
  @Patch(':id')
  @RequirePermissions('quotations.update')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateQuotationDraftDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Quotation>> {
    return { data: await this.quotations.updateDraft(user, id, body) };
  }

  @Post(':id/send')
  @RequirePermissions('quotations.send')
  @HttpCode(HttpStatus.OK)
  async send(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: QuotationVersionDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Quotation>> {
    return { data: await this.quotations.send(user, id, body.version) };
  }

  @Post(':id/revise')
  @RequirePermissions('quotations.update')
  @HttpCode(HttpStatus.OK)
  async revise(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: QuotationVersionDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Quotation>> {
    return { data: await this.quotations.revise(user, id, body.version) };
  }

  @Post(':id/decision')
  @RequirePermissions('quotations.approve')
  @HttpCode(HttpStatus.OK)
  async decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: QuotationDecisionDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Quotation>> {
    return { data: await this.quotations.decide(user, id, body) };
  }

  @Post(':id/cancel')
  @RequirePermissions('quotations.update')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: QuotationVersionDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Quotation>> {
    return { data: await this.quotations.cancel(user, id, body.version) };
  }

  @Post(':id/duplicate')
  @RequirePermissions('quotations.create')
  async duplicate(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: RevisionQueryDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Quotation>> {
    return { data: await this.quotations.duplicate(user, id, query.revisionId) };
  }

  @Delete(':id')
  @RequirePermissions('quotations.delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<void> {
    await this.quotations.remove(user, id);
  }

  /** The archived PDF of a sent revision, or a watermarked preview of a draft. */
  @Get(':id/pdf')
  @RequirePermissions('quotations.read')
  async pdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: RevisionQueryDto,
    @CurrentAuthUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const result = await this.quotations.pdfFile(user, id, query.revisionId);
    res.setHeader('Content-Disposition', attachment(result.name));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (result.fileId) {
      const file = await this.quotations.openFile(result.fileId);
      return new StreamableFile(file.stream, { type: 'application/pdf', length: file.sizeBytes });
    }
    return new StreamableFile(result.buffer!, { type: 'application/pdf' });
  }
}
