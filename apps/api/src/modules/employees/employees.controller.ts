import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Employee, ItemResponse, ListResponse } from '@buildflow/contracts';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { CreateEmployeeDto, EmployeeQueryDto, UpdateEmployeeDto } from './employees.dto.js';
import { EmployeesService } from './employees.service.js';

@ApiTags('employees')
@ApiBearerAuth()
@Controller('employees')
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @Get()
  @RequirePermissions('employees.read')
  list(@Query() query: EmployeeQueryDto): Promise<ListResponse<Employee>> {
    return this.employees.list(query);
  }

  @Get(':id')
  @RequirePermissions('employees.read')
  async get(@Param('id', ParseUUIDPipe) id: string): Promise<ItemResponse<Employee>> {
    return { data: await this.employees.get(id) };
  }

  @Post()
  @RequirePermissions('employees.manage')
  async create(
    @Body() body: CreateEmployeeDto,
    @CurrentAuthUser() actor: AuthUser,
  ): Promise<ItemResponse<Employee>> {
    return { data: await this.employees.create(body, actor) };
  }

  @Patch(':id')
  @RequirePermissions('employees.manage')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateEmployeeDto,
    @CurrentAuthUser() actor: AuthUser,
  ): Promise<ItemResponse<Employee>> {
    return { data: await this.employees.update(id, body, actor) };
  }
}
