import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  PRIORITIES,
  TASK_STATUSES,
  type CreateTaskRequest,
  type Priority,
  type TaskStatus,
  type UpdateTaskRequest,
} from '@buildflow/contracts';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';

const DATE = { strict: true, strictSeparator: true } as const;

export class CreateTaskDto implements CreateTaskRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  description?: string | null;

  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  @IsOptional()
  @IsUUID()
  phaseId?: string | null;

  @IsOptional()
  @IsIn(TASK_STATUSES)
  status?: TaskStatus;

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: Priority;

  @IsOptional()
  @IsISO8601(DATE)
  startDate?: string | null;

  @IsOptional()
  @IsISO8601(DATE)
  dueDate?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  assigneeIds?: string[];
}

export class UpdateTaskDto implements UpdateTaskRequest {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  description?: string | null;

  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  @IsOptional()
  @IsUUID()
  phaseId?: string | null;

  @IsOptional()
  @IsIn(TASK_STATUSES)
  status?: TaskStatus;

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: Priority;

  @IsOptional()
  @IsISO8601(DATE)
  startDate?: string | null;

  @IsOptional()
  @IsISO8601(DATE)
  dueDate?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  assigneeIds?: string[];
}

export class TaskQueryDto extends PageQueryDto {
  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsUUID()
  phaseId?: string;

  @ApiPropertyOptional({ description: 'Comma-separated statuses, or "open".' })
  @IsOptional()
  @Matches(/^(open|[a-z_]+(,[a-z_]+)*)$/)
  status?: string;

  @ApiPropertyOptional({ description: '"me" or an employee id.' })
  @IsOptional()
  @Matches(/^(me|[0-9a-fA-F-]{36})$/)
  assignee?: string;

  @ApiPropertyOptional({ enum: ['overdue', 'today', 'week'] })
  @IsOptional()
  @IsIn(['overdue', 'today', 'week'])
  due?: 'overdue' | 'today' | 'week';

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: Priority;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

/** Statuses from `?status=todo,review` or `?status=open`; unknown values are dropped. */
export function parseStatuses(value: string | undefined): TaskStatus[] {
  if (!value) return [];
  if (value === 'open') return ['todo', 'in_progress', 'review'];
  return value
    .split(',')
    .filter((s): s is TaskStatus => (TASK_STATUSES as readonly string[]).includes(s));
}
