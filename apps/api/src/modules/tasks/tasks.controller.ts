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
import type {
  ItemResponse,
  ListResponse,
  Task,
  TaskChecklistItem,
  TaskComment,
} from '@buildflow/contracts';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { TaskDetailsService } from './task-details.service.js';
import {
  ChecklistItemDto,
  CreateTaskDto,
  MoveTaskDto,
  TaskCommentDto,
  TaskQueryDto,
  UpdateChecklistItemDto,
  UpdateTaskDto,
} from './tasks.dto.js';
import { TasksService } from './tasks.service.js';

@ApiTags('tasks')
@ApiBearerAuth()
@Controller('tasks')
export class TasksController {
  constructor(
    private readonly tasks: TasksService,
    private readonly details: TaskDetailsService,
  ) {}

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

  /** Board: move to a status column between two cards. */
  @Post(':id/move')
  @RequirePermissions('tasks.manage')
  async move(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: MoveTaskDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Task>> {
    return { data: await this.tasks.move(user, id, body) };
  }

  @Get(':id/checklist')
  @RequirePermissions('tasks.read')
  async checklist(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<TaskChecklistItem[]>> {
    return { data: await this.details.checklist(user, id) };
  }

  @Post(':id/checklist')
  @RequirePermissions('tasks.manage')
  async addItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ChecklistItemDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<TaskChecklistItem[]>> {
    return { data: await this.details.addItem(user, id, body) };
  }

  @Patch(':id/checklist/:itemId')
  @RequirePermissions('tasks.manage')
  async updateItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() body: UpdateChecklistItemDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<TaskChecklistItem[]>> {
    return { data: await this.details.updateItem(user, id, itemId, body) };
  }

  @Delete(':id/checklist/:itemId')
  @RequirePermissions('tasks.manage')
  async removeItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<TaskChecklistItem[]>> {
    return { data: await this.details.removeItem(user, id, itemId) };
  }

  @Get(':id/comments')
  @RequirePermissions('tasks.read')
  async comments(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<TaskComment[]>> {
    return { data: await this.details.comments(user, id) };
  }

  /** Anyone who sees the task may comment on it. */
  @Post(':id/comments')
  @RequirePermissions('tasks.read')
  async addComment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: TaskCommentDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<TaskComment[]>> {
    return { data: await this.details.addComment(user, id, body) };
  }

  @Patch(':id/comments/:commentId')
  @RequirePermissions('tasks.read')
  async editComment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @Body() body: TaskCommentDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<TaskComment[]>> {
    return { data: await this.details.editComment(user, id, commentId, body) };
  }

  @Delete(':id/comments/:commentId')
  @RequirePermissions('tasks.read')
  async deleteComment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<TaskComment[]>> {
    return { data: await this.details.deleteComment(user, id, commentId) };
  }
}
