import {
  CALENDAR_EVENT_TYPES,
  type CalendarEventType,
  type CalendarQuery,
  type SaveCalendarEventRequest,
} from '@buildflow/contracts';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class CalendarQueryDto implements CalendarQuery {
  @Matches(DATE, { message: 'from must be YYYY-MM-DD' })
  from!: string;

  @Matches(DATE, { message: 'to must be YYYY-MM-DD' })
  to!: string;

  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @Matches(/^(me|[0-9a-f-]{36})$/i, { message: 'employeeId must be an id or "me"' })
  employeeId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  kinds?: string;
}

export class SaveCalendarEventDto implements SaveCalendarEventRequest {
  @IsIn(CALENDAR_EVENT_TYPES)
  type!: CalendarEventType;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string | null;

  @IsString()
  @MaxLength(40)
  start!: string;

  @IsString()
  @MaxLength(40)
  end!: string;

  @IsBoolean()
  allDay!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  location?: string | null;

  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  @IsOptional()
  @IsUUID()
  customerId?: string | null;

  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  attendeeIds!: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version?: number;
}
