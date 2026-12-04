/// <reference types="multer" />
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Put,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Branding, CompanyProfile, ItemResponse } from '@buildflow/contracts';
import type { Response } from 'express';
import { ValidationProblem } from '../../common/errors/problem.exception.js';
import { Public, RequirePermissions } from '../access-control/access.decorators.js';
import { UpdateCompanyDto } from './company.dto.js';
import { CompanyService, LOGO_MAX_BYTES } from './company.service.js';

@ApiTags('company')
@Controller('company')
export class CompanyController {
  constructor(private readonly company: CompanyService) {}

  @Get()
  @ApiBearerAuth()
  @RequirePermissions('settings.read')
  async get(): Promise<ItemResponse<CompanyProfile>> {
    return { data: await this.company.get() };
  }

  @Patch()
  @ApiBearerAuth()
  @RequirePermissions('settings.manage')
  async update(@Body() body: UpdateCompanyDto): Promise<ItemResponse<CompanyProfile>> {
    return { data: await this.company.update(body) };
  }

  /** Name, colours and logo for the login page and app frame. Public: shown before sign-in. */
  @Get('branding')
  @Public()
  @SkipThrottle()
  async branding(@Res({ passthrough: true }) res: Response): Promise<ItemResponse<Branding>> {
    res.setHeader('Cache-Control', 'no-cache');
    return { data: await this.company.branding() };
  }

  @Get('logo')
  @Public()
  @SkipThrottle()
  async logo(@Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const file = await this.company.openLogo();
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    return new StreamableFile(file.stream, { type: file.mimeType, length: file.sizeBytes });
  }

  @Put('logo')
  @ApiBearerAuth()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } },
  })
  @RequirePermissions('settings.manage')
  @UseInterceptors(
    // No `dest` or `storage`: multer keeps the upload in memory, checked before any disk write.
    FileInterceptor('file', { limits: { fileSize: LOGO_MAX_BYTES + 1, files: 1 } }),
  )
  async uploadLogo(
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<ItemResponse<CompanyProfile>> {
    if (!file)
      throw new ValidationProblem([
        { field: 'file', code: 'required', message: 'Choose an image.' },
      ]);
    return { data: await this.company.setLogo(file.buffer, file.originalname) };
  }

  @Delete('logo')
  @ApiBearerAuth()
  @RequirePermissions('settings.manage')
  @HttpCode(HttpStatus.OK)
  async removeLogo(): Promise<ItemResponse<CompanyProfile>> {
    return { data: await this.company.removeLogo() };
  }
}
