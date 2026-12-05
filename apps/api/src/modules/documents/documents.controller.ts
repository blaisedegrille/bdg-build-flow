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
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type {
  DocumentCategory,
  DocumentDetail,
  DocumentSummary,
  ItemResponse,
  ListResponse,
} from '@buildflow/contracts';
import type { Response } from 'express';
import { ValidationProblem } from '../../common/errors/problem.exception.js';
import { attachment } from '../../common/http/content-disposition.js';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import {
  DocumentLinkDto,
  DocumentQueryDto,
  NewVersionDto,
  UpdateDocumentDto,
  UnlinkParamsDto,
  UploadDocumentDto,
} from './documents.dto.js';
import { DOCUMENT_MAX_BYTES, DocumentsService } from './documents.service.js';

const FILE_BODY = {
  schema: {
    type: 'object',
    properties: { file: { type: 'string', format: 'binary' } },
  },
};

const requireFile = (file: Express.Multer.File | undefined): Express.Multer.File => {
  if (!file) {
    throw new ValidationProblem([{ field: 'file', code: 'required', message: 'Choose a file.' }]);
  }
  return file;
};

@ApiTags('documents')
@ApiBearerAuth()
@Controller('documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get('categories')
  @RequirePermissions('documents.read')
  async categories(): Promise<ItemResponse<DocumentCategory[]>> {
    return { data: await this.documents.categories() };
  }

  @Get()
  @RequirePermissions('documents.read')
  list(
    @CurrentAuthUser() user: AuthUser,
    @Query() q: DocumentQueryDto,
  ): Promise<ListResponse<DocumentSummary>> {
    return this.documents.list(user, q);
  }

  @Get(':id')
  @RequirePermissions('documents.read')
  async get(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ItemResponse<DocumentDetail>> {
    return { data: await this.documents.get(user, id) };
  }

  @Post()
  @RequirePermissions('documents.manage')
  @ApiConsumes('multipart/form-data')
  @ApiBody(FILE_BODY)
  // In memory: the type is sniffed before anything is written to disk.
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: DOCUMENT_MAX_BYTES + 1, files: 1 } }),
  )
  async upload(
    @CurrentAuthUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: UploadDocumentDto,
  ): Promise<ItemResponse<DocumentDetail>> {
    return { data: await this.documents.upload(user, requireFile(file), body) };
  }

  @Post(':id/versions')
  @RequirePermissions('documents.manage')
  @ApiConsumes('multipart/form-data')
  @ApiBody(FILE_BODY)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: DOCUMENT_MAX_BYTES + 1, files: 1 } }),
  )
  async newVersion(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: NewVersionDto,
  ): Promise<ItemResponse<DocumentDetail>> {
    return { data: await this.documents.newVersion(user, id, requireFile(file), body.comment) };
  }

  @Patch(':id')
  @RequirePermissions('documents.manage')
  async update(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateDocumentDto,
  ): Promise<ItemResponse<DocumentDetail>> {
    return { data: await this.documents.update(user, id, body) };
  }

  @Post(':id/links')
  @RequirePermissions('documents.manage')
  async link(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: DocumentLinkDto,
  ): Promise<ItemResponse<DocumentDetail>> {
    return { data: await this.documents.link(user, id, body) };
  }

  @Delete(':id/links/:entityType/:entityId')
  @RequirePermissions('documents.manage')
  async unlink(
    @CurrentAuthUser() user: AuthUser,
    @Param() params: UnlinkParamsDto,
  ): Promise<ItemResponse<DocumentDetail>> {
    return { data: await this.documents.unlink(user, params.id, params) };
  }

  @Delete(':id')
  @RequirePermissions('documents.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.documents.remove(user, id);
  }

  /** The current version, or `?versionId=`; always as an attachment. */
  @Get(':id/download')
  @RequirePermissions('documents.read')
  async download(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('versionId', new ParseUUIDPipe({ optional: true })) versionId: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.documents.download(user, id, versionId);
    res.setHeader('Content-Disposition', attachment(file.originalName));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(file.stream, { type: file.mimeType, length: file.sizeBytes });
  }
}
