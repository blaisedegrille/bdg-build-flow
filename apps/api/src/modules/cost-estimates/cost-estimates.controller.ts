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
  Put,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type {
  CostEstimate,
  CostEstimateSummary,
  ItemResponse,
  Quotation,
  ListResponse,
} from '@buildflow/contracts';
import type { Response } from 'express';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { CostEstimateExportsService } from './cost-estimate-exports.service.js';
import {
  CostEstimateQueryDto,
  CreateCostEstimateDto,
  EstimatePdfQueryDto,
  EstimateRevisionQueryDto,
  MoveDto,
  RefreshPricesDto,
  SaveAdditionsDto,
  SaveItemDto,
  SaveSectionDto,
  UpdateCostEstimateDto,
  VersionDto,
  GenerateQuotationDto,
} from './cost-estimates.dto.js';
import { CostEstimatesService } from './cost-estimates.service.js';
import { EstimateQuotationService } from './estimate-quotation.service.js';

/** RFC 6266 attachment header with an ASCII fallback and the UTF-8 name. */
function attachment(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

type Result = Promise<ItemResponse<CostEstimate>>;

/**
 * Cost estimates. Every change targets the current draft revision and carries its
 * `version`; each answer is the whole recalculated estimate.
 */
@ApiTags('cost-estimates')
@ApiBearerAuth()
@Controller('cost-estimates')
export class CostEstimatesController {
  constructor(
    private readonly estimates: CostEstimatesService,
    private readonly exports: CostEstimateExportsService,
    private readonly generation: EstimateQuotationService,
  ) {}

  @Get()
  @RequirePermissions('cost-estimation.read')
  list(
    @Query() query: CostEstimateQueryDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ListResponse<CostEstimateSummary>> {
    return this.estimates.list(user, query);
  }

  @Get(':id')
  @RequirePermissions('cost-estimation.read')
  async get(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: EstimateRevisionQueryDto,
    @CurrentAuthUser() user: AuthUser,
  ): Result {
    return { data: await this.estimates.get(user, id, query.revisionId) };
  }

  @Post()
  @RequirePermissions('cost-estimation.create')
  async create(@Body() body: CreateCostEstimateDto, @CurrentAuthUser() user: AuthUser): Result {
    return { data: await this.estimates.create(user, body) };
  }

  @Patch(':id')
  @RequirePermissions('cost-estimation.update')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCostEstimateDto,
    @CurrentAuthUser() user: AuthUser,
  ): Result {
    return { data: await this.estimates.update(user, id, body) };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('cost-estimation.update')
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<void> {
    await this.estimates.remove(user, id);
  }

  // Sections ------------------------------------------------------------------------------

  @Post(':id/sections')
  @RequirePermissions('cost-estimation.update')
  async addSection(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveSectionDto,
    @CurrentAuthUser() user: AuthUser,
  ): Result {
    return { data: await this.estimates.addSection(user, id, body) };
  }

  @Patch(':id/sections/:sectionId')
  @RequirePermissions('cost-estimation.update')
  async updateSection(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Body() body: SaveSectionDto,
    @CurrentAuthUser() user: AuthUser,
  ): Result {
    return { data: await this.estimates.updateSection(user, id, sectionId, body) };
  }

  /** DELETE with the version in the query: `?version=7`. */
  @Delete(':id/sections/:sectionId')
  @RequirePermissions('cost-estimation.update')
  async removeSection(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Query() query: VersionDto,
    @CurrentAuthUser() user: AuthUser,
  ): Result {
    return { data: await this.estimates.removeSection(user, id, sectionId, query.version) };
  }

  @Post(':id/sections/:sectionId/move')
  @RequirePermissions('cost-estimation.update')
  async moveSection(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Body() body: MoveDto,
    @CurrentAuthUser() user: AuthUser,
  ): Result {
    return { data: await this.estimates.moveSection(user, id, sectionId, body) };
  }

  // Items ---------------------------------------------------------------------------------

  @Post(':id/items')
  @RequirePermissions('cost-estimation.update')
  async addItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveItemDto,
    @CurrentAuthUser() user: AuthUser,
  ): Result {
    return { data: await this.estimates.addItem(user, id, body) };
  }

  @Patch(':id/items/:itemId')
  @RequirePermissions('cost-estimation.update')
  async updateItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() body: SaveItemDto,
    @CurrentAuthUser() user: AuthUser,
  ): Result {
    return { data: await this.estimates.updateItem(user, id, itemId, body) };
  }

  @Delete(':id/items/:itemId')
  @RequirePermissions('cost-estimation.update')
  async removeItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Query() query: VersionDto,
    @CurrentAuthUser() user: AuthUser,
  ): Result {
    return { data: await this.estimates.removeItem(user, id, itemId, query.version) };
  }

  @Post(':id/items/:itemId/move')
  @RequirePermissions('cost-estimation.update')
  async moveItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() body: MoveDto,
    @CurrentAuthUser() user: AuthUser,
  ): Result {
    return { data: await this.estimates.moveItem(user, id, itemId, body) };
  }

  // Additions, prices, lifecycle ----------------------------------------------------------

  @Put(':id/additions')
  @RequirePermissions('cost-estimation.update', 'cost-estimation.view-internal')
  async saveAdditions(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveAdditionsDto,
    @CurrentAuthUser() user: AuthUser,
  ): Result {
    return { data: await this.estimates.saveAdditions(user, id, body) };
  }

  @Post(':id/refresh-prices')
  @RequirePermissions('cost-estimation.update', 'cost-estimation.view-internal')
  async refreshPrices(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RefreshPricesDto,
    @CurrentAuthUser() user: AuthUser,
  ): Result {
    return { data: await this.estimates.refreshPrices(user, id, body) };
  }

  @Post(':id/finalize')
  @RequirePermissions('cost-estimation.finalize')
  async finalize(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
    @CurrentAuthUser() user: AuthUser,
  ): Result {
    return { data: await this.estimates.finalize(user, id, body.version) };
  }

  @Post(':id/revise')
  @RequirePermissions('cost-estimation.update')
  async revise(@Param('id', ParseUUIDPipe) id: string, @CurrentAuthUser() user: AuthUser): Result {
    return { data: await this.estimates.revise(user, id) };
  }

  @Post(':id/archive')
  @RequirePermissions('cost-estimation.finalize')
  async archive(@Param('id', ParseUUIDPipe) id: string, @CurrentAuthUser() user: AuthUser): Result {
    return { data: await this.estimates.archive(user, id) };
  }

  @Post(':id/duplicate')
  @RequirePermissions('cost-estimation.create')
  async duplicate(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: EstimateRevisionQueryDto,
    @CurrentAuthUser() user: AuthUser,
  ): Result {
    return { data: await this.estimates.duplicate(user, id, query.revisionId) };
  }

  /** W2: a draft quotation from the shown (finalized) revision. */
  @Post(':id/quotation')
  @RequirePermissions('cost-estimation.read', 'quotations.create')
  async generateQuotation(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: GenerateQuotationDto,
    @Query() query: EstimateRevisionQueryDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Quotation>> {
    return { data: await this.generation.generate(user, id, body, query.revisionId) };
  }

  // Exports -------------------------------------------------------------------------------

  @Get(':id/pdf')
  @RequirePermissions('cost-estimation.read')
  async pdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: EstimatePdfQueryDto,
    @CurrentAuthUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.exports.pdfFile(
      user,
      id,
      query.variant ?? 'external',
      query.revisionId,
    );
    res.setHeader('Content-Disposition', attachment(file.name));
    return new StreamableFile(file.buffer, { type: 'application/pdf' });
  }

  @Get(':id/xlsx')
  @RequirePermissions('cost-estimation.read')
  async xlsx(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: EstimateRevisionQueryDto,
    @CurrentAuthUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.exports.xlsxFile(user, id, query.revisionId);
    res.setHeader('Content-Disposition', attachment(file.name));
    return new StreamableFile(file.buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  }
}
