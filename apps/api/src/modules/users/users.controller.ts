import {
  Body,
  Controller,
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
  CreateUserResponse,
  ItemResponse,
  ListResponse,
  PasswordLink,
  PermissionInfo,
  RoleDetail,
  UserDetail,
  UserSummary,
} from '@buildflow/contracts';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { CreateUserDto, UpdateUserDto } from './users.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('users')
@ApiBearerAuth()
@Controller()
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('users')
  @RequirePermissions('users.read')
  list(@Query() query: PageQueryDto): Promise<ListResponse<UserSummary>> {
    return this.users.list(query);
  }

  @Get('users/:id')
  @RequirePermissions('users.read')
  async get(@Param('id', ParseUUIDPipe) id: string): Promise<ItemResponse<UserDetail>> {
    return { data: await this.users.get(id) };
  }

  /** Creates the user and returns an invite link for setting their password. */
  @Post('users')
  @RequirePermissions('users.manage')
  async create(
    @Body() body: CreateUserDto,
    @CurrentAuthUser() actor: AuthUser,
  ): Promise<ItemResponse<CreateUserResponse>> {
    return { data: await this.users.create(body, actor) };
  }

  @Patch('users/:id')
  @RequirePermissions('users.manage')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateUserDto,
    @CurrentAuthUser() actor: AuthUser,
  ): Promise<ItemResponse<UserDetail>> {
    return { data: await this.users.update(id, body, actor) };
  }

  @Post('users/:id/password-link')
  @RequirePermissions('users.manage')
  @HttpCode(HttpStatus.CREATED)
  async passwordLink(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentAuthUser() actor: AuthUser,
  ): Promise<ItemResponse<PasswordLink>> {
    return { data: await this.users.createPasswordResetLink(id, actor) };
  }

  @Get('roles')
  @RequirePermissions('users.read')
  async roles(): Promise<ListResponse<RoleDetail>> {
    const data = await this.users.listRoles();
    return { data, meta: { page: 1, pageSize: data.length, total: data.length } };
  }

  @Get('permissions')
  @RequirePermissions('users.read')
  async permissions(): Promise<ListResponse<PermissionInfo>> {
    const data = await this.users.listPermissions();
    return { data, meta: { page: 1, pageSize: data.length, total: data.length } };
  }
}
