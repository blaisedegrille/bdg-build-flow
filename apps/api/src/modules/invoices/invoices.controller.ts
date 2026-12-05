import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Invoice, InvoiceSummary, ItemResponse, ListResponse } from '@buildflow/contracts';
import { RequirePermissions } from '../access-control/access.decorators.js';
import {
  CancelInvoiceDto,
  InvoiceQueryDto,
  RecordPaymentDto,
  ReversePaymentDto,
  SaveInvoiceDto,
} from './invoices.dto.js';
import { InvoicesService } from './invoices.service.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('invoices')
@ApiBearerAuth()
@Controller('invoices')
export class InvoicesController {
  constructor(
    private readonly invoices: InvoicesService,
    private readonly payments: PaymentsService,
  ) {}

  @Get()
  @RequirePermissions('finance.read')
  list(@Query() q: InvoiceQueryDto): Promise<ListResponse<InvoiceSummary>> {
    return this.invoices.list(q);
  }

  @Get(':id')
  @RequirePermissions('finance.read')
  async get(@Param('id', ParseUUIDPipe) id: string): Promise<ItemResponse<Invoice>> {
    return { data: await this.invoices.get(id) };
  }

  @Post()
  @RequirePermissions('finance.manage')
  async create(@Body() body: SaveInvoiceDto): Promise<ItemResponse<Invoice>> {
    return { data: await this.invoices.create(body) };
  }

  @Put(':id')
  @RequirePermissions('finance.manage')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveInvoiceDto,
  ): Promise<ItemResponse<Invoice>> {
    return { data: await this.invoices.update(id, body) };
  }

  @Post(':id/cancel')
  @RequirePermissions('finance.manage')
  async cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CancelInvoiceDto,
  ): Promise<ItemResponse<Invoice>> {
    return { data: await this.invoices.cancel(id, body) };
  }

  @Post(':id/payments')
  @RequirePermissions('finance.manage')
  async pay(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RecordPaymentDto,
  ): Promise<ItemResponse<Invoice>> {
    await this.payments.recordForInvoice(id, body);
    return { data: await this.invoices.get(id) };
  }
}

/** Payment corrections, for invoices and expenses alike. */
@ApiTags('payments')
@ApiBearerAuth()
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post(':id/reverse')
  @RequirePermissions('finance.manage')
  async reverse(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReversePaymentDto,
  ): Promise<ItemResponse<{ kind: 'invoice' | 'expense'; id: string }>> {
    return { data: await this.payments.reverse(id, body.reason) };
  }
}
