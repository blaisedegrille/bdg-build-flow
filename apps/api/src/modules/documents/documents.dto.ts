import {
  DOCUMENT_ENTITY_TYPES,
  type DocumentEntityType,
  type DocumentLinkRequest,
  type DocumentQuery,
  type UpdateDocumentRequest,
  type UploadDocumentFields,
} from '@buildflow/contracts';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';

export class DocumentQueryDto extends PageQueryDto implements DocumentQuery {
  @IsOptional()
  @IsIn(DOCUMENT_ENTITY_TYPES)
  entityType?: DocumentEntityType;

  @IsOptional()
  @IsUUID()
  entityId?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsIn(['image', 'pdf', 'office'])
  kind?: 'image' | 'pdf' | 'office';
}

/** Multipart text fields; empty strings count as absent. */
export class UploadDocumentDto implements UploadDocumentFields {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsIn(DOCUMENT_ENTITY_TYPES)
  entityType?: DocumentEntityType;

  @IsOptional()
  @IsUUID()
  entityId?: string;
}

export class NewVersionDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string;
}

export class UpdateDocumentDto implements UpdateDocumentRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsUUID()
  categoryId!: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description!: string | null;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

export class DocumentLinkDto implements DocumentLinkRequest {
  @IsIn(DOCUMENT_ENTITY_TYPES)
  entityType!: DocumentEntityType;

  @IsUUID()
  entityId!: string;
}

export class UnlinkParamsDto extends DocumentLinkDto {
  @IsUUID()
  id!: string;
}
