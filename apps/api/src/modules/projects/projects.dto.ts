import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  PHASE_STATUSES,
  PRIORITIES,
  PROJECT_STATUS_CATEGORIES,
  type PhaseStatus,
  type Priority,
  type ProjectStatusCategory,
} from '@buildflow/contracts';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';

const DATE = { strict: true, strictSeparator: true } as const;

export class SiteAddressDto {
  @IsOptional()
  @IsString()
  @MaxLength(20)
  postalCode!: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  city!: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  street!: string | null;
}

export class SiteContactDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name!: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone!: string | null;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email!: string | null;
}

class ProjectFieldsDto {
  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  description?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => SiteAddressDto)
  siteAddress?: SiteAddressDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => SiteContactDto)
  siteContact?: SiteContactDto;

  @IsOptional()
  @IsUUID()
  managerEmployeeId?: string | null;

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: Priority;

  @IsOptional()
  @IsISO8601(DATE)
  plannedStart?: string | null;

  @IsOptional()
  @IsISO8601(DATE)
  plannedEnd?: string | null;
}

export class CreateProjectDto extends ProjectFieldsDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsUUID()
  customerId!: string;

  @IsOptional()
  @IsUUID()
  statusId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  memberIds?: string[];
}

export class UpdateProjectDto extends ProjectFieldsDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsISO8601(DATE)
  actualStart?: string | null;

  @IsOptional()
  @IsISO8601(DATE)
  actualEnd?: string | null;
}

export class ChangeProjectStatusDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsUUID()
  statusId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string | null;
}

export class AddProjectMemberDto {
  @IsUUID()
  employeeId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  projectRole?: string | null;

  @IsOptional()
  @IsISO8601(DATE)
  assignedFrom?: string | null;

  @IsOptional()
  @IsISO8601(DATE)
  assignedTo?: string | null;
}

export class ProjectQueryDto extends PageQueryDto {
  @ApiPropertyOptional({
    description: 'Project number, name or customer contains (accents ignored).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsUUID()
  statusId?: string;

  @ApiPropertyOptional({
    enum: PROJECT_STATUS_CATEGORIES,
    description: 'Comma-separated categories.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  category?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsUUID()
  managerId?: string;

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: Priority;

  @ApiPropertyOptional({
    description: 'Only projects the user is assigned to, whatever their scope.',
  })
  @IsOptional()
  @IsIn(['true'])
  mine?: 'true';
}

/** Validated list of categories from `?category=active,contracted`. */
export function parseCategories(value: string | undefined): ProjectStatusCategory[] {
  if (!value) return [];
  return value
    .split(',')
    .filter((c): c is ProjectStatusCategory =>
      (PROJECT_STATUS_CATEGORIES as readonly string[]).includes(c),
    );
}

export class CreatePhaseDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string | null;

  @IsOptional()
  @IsIn(PHASE_STATUSES)
  status?: PhaseStatus;

  @IsOptional()
  @IsUUID()
  responsibleEmployeeId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  memberIds?: string[];

  @IsOptional()
  @IsISO8601(DATE)
  plannedStart?: string | null;

  @IsOptional()
  @IsISO8601(DATE)
  plannedEnd?: string | null;

  @IsOptional()
  @IsUUID()
  phaseTemplateId?: string | null;
}

export class UpdatePhaseDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string | null;

  @IsOptional()
  @IsIn(PHASE_STATUSES)
  status?: PhaseStatus;

  @IsOptional()
  @IsUUID()
  responsibleEmployeeId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  memberIds?: string[];

  @IsOptional()
  @IsISO8601(DATE)
  plannedStart?: string | null;

  @IsOptional()
  @IsISO8601(DATE)
  plannedEnd?: string | null;

  @IsOptional()
  @IsISO8601(DATE)
  actualStart?: string | null;

  @IsOptional()
  @IsISO8601(DATE)
  actualEnd?: string | null;
}

export class ReorderPhasesDto {
  @IsArray()
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  ids!: string[];
}
