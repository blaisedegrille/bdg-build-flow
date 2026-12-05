import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type {
  Expense,
  ExpenseCalculation,
  ExpenseSummary,
  ItemResponse,
  ListResponse,
} from '@buildflow/contracts';
import { RequirePermissions } from '../access-control/access.decorators.js';
import {
  CalculateExpenseDto,
  ExpenseQueryDto,
  ExpenseVersionDto,
  SaveExpenseDto,
  VoidExpenseDto,
} from './expenses.dto.js';
import { RecordPaymentDto } from '../invoices/invoices.dto.js';
import { PaymentsService } from '../invoices/payments.service.js';
import { ExpensesService } from './expenses.service.js';

@ApiTags('expenses')
@ApiBearerAuth()
@Controller('expenses')
export class ExpensesController {
  constructor(
    private readonly expenses: ExpensesService,
    private readonly payments: PaymentsService,
  ) {}

  @Get()
  @RequirePermissions('finance.read')
  list(@Query() q: ExpenseQueryDto): Promise<ListResponse<ExpenseSummary>> {
    return this.expenses.list(q);
  }

  @Post('calculate')
  @RequirePermissions('finance.manage')
  @HttpCode(HttpStatus.OK)
  async calculate(@Body() body: CalculateExpenseDto): Promise<ItemResponse<ExpenseCalculation>> {
    return { data: await this.expenses.calculate(body) };
  }

  @Get(':id')
  @RequirePermissions('finance.read')
  async get(@Param('id', ParseUUIDPipe) id: string): Promise<ItemResponse<Expense>> {
    return { data: await this.expenses.get(id) };
  }

  @Post()
  @RequirePermissions('finance.manage')
  async create(@Body() body: SaveExpenseDto): Promise<ItemResponse<Expense>> {
    return { data: await this.expenses.create(body) };
  }

  @Put(':id')
  @RequirePermissions('finance.manage')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveExpenseDto,
  ): Promise<ItemResponse<Expense>> {
    return { data: await this.expenses.update(id, body) };
  }

  @Delete(':id')
  @RequirePermissions('finance.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.expenses.remove(id);
  }

  @Post(':id/post')
  @RequirePermissions('finance.manage')
  async post(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ExpenseVersionDto,
  ): Promise<ItemResponse<Expense>> {
    return { data: await this.expenses.post(id, body.version) };
  }

  @Post(':id/void')
  @RequirePermissions('finance.manage')
  async void(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: VoidExpenseDto,
  ): Promise<ItemResponse<Expense>> {
    return { data: await this.expenses.void(id, body) };
  }

  @Post(':id/payments')
  @RequirePermissions('finance.manage')
  async pay(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RecordPaymentDto,
  ): Promise<ItemResponse<Expense>> {
    await this.payments.recordForExpense(id, body);
    return { data: await this.expenses.get(id) };
  }
}
