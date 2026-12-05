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
import type { ItemResponse, ListResponse, Task } from '@buildflow/contracts';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { CreateTaskDto, TaskQueryDto, UpdateTaskDto } from './tasks.dto.js';
import { TasksService } from './tasks.service.js';

@ApiTags('tasks')
@ApiBearerAuth()
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  @RequirePermissions('tasks.read')
  list(
    @Query() query: TaskQueryDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ListResponse<Task>> {
    return this.tasks.list(user, query);
  }

  @Get(':id')
  @RequirePermissions('tasks.read')
  async get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Task>> {
    return { data: await this.tasks.get(user, id) };
  }

  @Post()
  @RequirePermissions('tasks.manage')
  async create(
    @Body() body: CreateTaskDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Task>> {
    return { data: await this.tasks.create(user, body) };
  }

  @Patch(':id')
  @RequirePermissions('tasks.manage')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateTaskDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Task>> {
    return { data: await this.tasks.update(user, id, body) };
  }

  @Delete(':id')
  @RequirePermissions('tasks.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<void> {
    await this.tasks.remove(user, id);
  }
}
