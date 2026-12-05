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
import type { CalendarEvent, CalendarItem, ItemResponse } from '@buildflow/contracts';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { CalendarQueryDto, SaveCalendarEventDto } from './calendar.dto.js';
import { CalendarService } from './calendar.service.js';

@ApiTags('calendar')
@ApiBearerAuth()
@Controller('calendar')
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  /** Everything dated in the range that the user may see. */
  @Get()
  @RequirePermissions('calendar.read')
  async items(
    @CurrentAuthUser() user: AuthUser,
    @Query() q: CalendarQueryDto,
  ): Promise<ItemResponse<CalendarItem[]>> {
    return { data: await this.calendar.items(user, q) };
  }

  @Get('events/:id')
  @RequirePermissions('calendar.read')
  async get(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ItemResponse<CalendarEvent>> {
    return { data: await this.calendar.getEvent(user, id) };
  }

  @Post('events')
  @RequirePermissions('calendar.manage')
  async create(
    @CurrentAuthUser() user: AuthUser,
    @Body() body: SaveCalendarEventDto,
  ): Promise<ItemResponse<CalendarEvent>> {
    return { data: await this.calendar.createEvent(user, body) };
  }

  @Put('events/:id')
  @RequirePermissions('calendar.manage')
  async update(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveCalendarEventDto,
  ): Promise<ItemResponse<CalendarEvent>> {
    return { data: await this.calendar.updateEvent(user, id, body) };
  }

  @Delete('events/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('calendar.manage')
  async remove(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.calendar.removeEvent(user, id);
  }
}
