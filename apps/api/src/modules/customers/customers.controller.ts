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
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  type Customer,
  type CustomerSummary,
  type ItemResponse,
  type ListResponse,
  type Note,
  hasPermission,
} from '@buildflow/contracts';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { CreateNoteDto, NotesService, UpdateNoteDto } from '../notes/notes.service.js';
import { CreateCustomerDto, CustomerQueryDto, UpdateCustomerDto } from './customers.dto.js';
import { CustomersService } from './customers.service.js';

@ApiTags('customers')
@ApiBearerAuth()
@Controller('customers')
export class CustomersController {
  constructor(
    private readonly customers: CustomersService,
    private readonly notes: NotesService,
  ) {}

  @Get()
  @RequirePermissions('customers.read')
  list(@Query() query: CustomerQueryDto): Promise<ListResponse<CustomerSummary>> {
    return this.customers.list(query);
  }

  @Get(':id')
  @RequirePermissions('customers.read')
  async get(@Param('id', ParseUUIDPipe) id: string): Promise<ItemResponse<Customer>> {
    return { data: await this.customers.get(id) };
  }

  @Post()
  @RequirePermissions('customers.create')
  async create(@Body() body: CreateCustomerDto): Promise<ItemResponse<Customer>> {
    return { data: await this.customers.create(body) };
  }

  @Patch(':id')
  @RequirePermissions('customers.update')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCustomerDto,
  ): Promise<ItemResponse<Customer>> {
    return { data: await this.customers.update(id, body) };
  }

  @Delete(':id')
  @RequirePermissions('customers.delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.customers.remove(id);
  }

  @Get(':id/notes')
  @RequirePermissions('customers.read')
  async listNotes(@Param('id', ParseUUIDPipe) id: string): Promise<ListResponse<Note>> {
    await this.customers.assertExists(id);
    const data = await this.notes.list('customer', id);
    return { data, meta: { page: 1, pageSize: data.length, total: data.length } };
  }

  @Post(':id/notes')
  @RequirePermissions('customers.read')
  async createNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateNoteDto,
  ): Promise<ItemResponse<Note>> {
    await this.customers.assertExists(id);
    return { data: await this.notes.create('customer', id, body) };
  }

  @Patch(':id/notes/:noteId')
  @RequirePermissions('customers.read')
  async updateNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
    @Body() body: UpdateNoteDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Note>> {
    const canModerate = hasPermission(user.permissions, 'customers.update', 'all');
    return { data: await this.notes.update('customer', id, noteId, body, canModerate) };
  }

  @Delete(':id/notes/:noteId')
  @RequirePermissions('customers.read')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<void> {
    const canModerate = hasPermission(user.permissions, 'customers.update', 'all');
    await this.notes.remove('customer', id, noteId, canModerate);
  }
}
