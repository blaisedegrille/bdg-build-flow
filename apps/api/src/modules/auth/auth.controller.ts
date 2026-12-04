import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle, seconds } from '@nestjs/throttler';
import type { AuthSession, CurrentUser, ItemResponse } from '@buildflow/contracts';
import type { Request, Response } from 'express';
import { AppConfig } from '../../config/app-config.js';
import { AuthenticatedOnly, CurrentAuthUser, Public } from '../access-control/access.decorators.js';
import { type AuthUser, toCurrentUser } from '../access-control/auth-user.js';
import { type AuthResult, AuthService } from './auth.service.js';
import { clientInfo } from './client-info.js';
import { ChangePasswordDto, LoginDto, ResetPasswordDto } from './dto/auth.dto.js';
import {
  REFRESH_COOKIE,
  assertCsrfHeader,
  clearRefreshCookie,
  readCookie,
  setRefreshCookie,
} from './refresh-cookie.js';

const STRICT_LIMIT = { default: { limit: 10, ttl: seconds(60) } };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: AppConfig,
  ) {}

  @Post('login')
  @Public()
  @Throttle(STRICT_LIMIT)
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ItemResponse<AuthSession>> {
    return this.respond(res, await this.auth.login(body.email, body.password, clientInfo(req)));
  }

  /** Exchanges the refresh cookie for a new access token (and a new refresh cookie). */
  @Post('refresh')
  @Public()
  @Throttle({ default: { limit: 60, ttl: seconds(60) } })
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ItemResponse<AuthSession>> {
    assertCsrfHeader(req);
    try {
      return this.respond(
        res,
        await this.auth.refresh(readCookie(req, REFRESH_COOKIE), clientInfo(req)),
      );
    } catch (error) {
      clearRefreshCookie(res, this.config.env.COOKIE_SECURE);
      throw error;
    }
  }

  /** Ends this browser's session. Works with only the cookie, even if the access token expired. */
  @Post('logout')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    assertCsrfHeader(req);
    await this.auth.logout(readCookie(req, REFRESH_COOKIE));
    clearRefreshCookie(res, this.config.env.COOKIE_SECURE);
  }

  /** Ends every session of the user, on all devices. */
  @Post('logout-all')
  @AuthenticatedOnly()
  @ApiBearerAuth()
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAll(
    @CurrentAuthUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logoutEverywhere(user);
    clearRefreshCookie(res, this.config.env.COOKIE_SECURE);
  }

  @Get('me')
  @AuthenticatedOnly()
  @ApiBearerAuth()
  me(@CurrentAuthUser() user: AuthUser): ItemResponse<CurrentUser> {
    return { data: toCurrentUser(user) };
  }

  @Post('password/change')
  @AuthenticatedOnly()
  @ApiBearerAuth()
  @Throttle(STRICT_LIMIT)
  @HttpCode(HttpStatus.NO_CONTENT)
  async changePassword(
    @CurrentAuthUser() user: AuthUser,
    @Body() body: ChangePasswordDto,
  ): Promise<void> {
    await this.auth.changePassword(user, body.currentPassword, body.newPassword);
  }

  /** Sets a password using an invite or reset link. */
  @Post('password/reset')
  @Public()
  @Throttle(STRICT_LIMIT)
  @HttpCode(HttpStatus.NO_CONTENT)
  async resetPassword(@Body() body: ResetPasswordDto): Promise<void> {
    await this.auth.resetPassword(body.token, body.newPassword);
  }

  private respond(res: Response, result: AuthResult): ItemResponse<AuthSession> {
    setRefreshCookie(
      res,
      result.refreshToken,
      result.refreshExpiresAt,
      this.config.env.COOKIE_SECURE,
    );
    res.setHeader('Cache-Control', 'no-store');
    return { data: result.session };
  }
}
