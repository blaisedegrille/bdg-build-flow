import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { CostEntry, ItemResponse, ListResponse } from '@buildflow/contracts';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { CostEntryQueryDto, ManualCostDto, ReverseCostDto } from './cost-ledger.dto.js';
import { CostLedgerService } from './cost-ledger.service.js';

@ApiTags('projects')
@ApiBearerAuth()
@Controller()
export class CostLedgerController {
  constructor(private readonly ledger: CostLedgerService) {}

  @Get('projects/:id/cost-entries')
  @RequirePermissions('finance.read')
  async list(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: CostEntryQueryDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ListResponse<CostEntry>> {
    return this.ledger.list(user, id, query);
  }

  @Post('projects/:id/cost-entries')
  @RequirePermissions('finance.manage')
  async manual(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ManualCostDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<CostEntry>> {
    return { data: await this.ledger.manual(user, id, body) };
  }

  @Post('projects/:id/cost-entries/:entryId/reverse')
  @RequirePermissions('finance.manage')
  async reverse(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() body: ReverseCostDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<CostEntry>> {
    return { data: await this.ledger.reverse(user, id, entryId, body.reason) };
  }
}
