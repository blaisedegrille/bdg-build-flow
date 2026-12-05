import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { ItemResponse, ListResponse, Notification, UnreadCount } from '@buildflow/contracts';
import { AuthenticatedOnly, CurrentAuthUser } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { NotificationQueryDto } from './notifications.dto.js';
import { NotificationsService } from './notifications.service.js';

/** The signed-in user's own inbox: every user has one, so no permission is needed. */
@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @AuthenticatedOnly()
  list(
    @CurrentAuthUser() user: AuthUser,
    @Query() q: NotificationQueryDto,
  ): Promise<ListResponse<Notification>> {
    return this.notifications.list(user, q);
  }

  @Get('unread-count')
  @AuthenticatedOnly()
  async unreadCount(@CurrentAuthUser() user: AuthUser): Promise<ItemResponse<UnreadCount>> {
    return { data: { unread: await this.notifications.unreadCount(user) } };
  }

  @Post('read-all')
  @AuthenticatedOnly()
  @HttpCode(HttpStatus.NO_CONTENT)
  async readAll(@CurrentAuthUser() user: AuthUser): Promise<void> {
    await this.notifications.markAllRead(user);
  }

  @Post(':id/read')
  @AuthenticatedOnly()
  @HttpCode(HttpStatus.NO_CONTENT)
  async read(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.notifications.markRead(user, id);
  }
}
