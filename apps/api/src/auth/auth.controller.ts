import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  loginSchema,
  registerSchema,
  type LoginInput,
  type RegisterInput,
} from './auth.schemas.js';
import { AuthService, REFRESH_COOKIE_NAME } from './auth.service.js';
import type { AuthResponse, AuthUser } from './auth.types.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { Public } from './decorators/public.decorator.js';

const AUTH_THROTTLE_TTL_MS = 15 * 60 * 1000;
const AUTH_THROTTLE_LIMIT = 10;

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle({
    default: { limit: AUTH_THROTTLE_LIMIT, ttl: AUTH_THROTTLE_TTL_MS },
  })
  @Post('register')
  async register(
    @Body({ schema: registerSchema }) body: RegisterInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const { auth, refreshToken } = await this.authService.register(body);
    res.cookie(
      REFRESH_COOKIE_NAME,
      refreshToken,
      this.authService.getRefreshCookieOptions(),
    );
    return auth;
  }

  @Public()
  @Throttle({
    default: { limit: AUTH_THROTTLE_LIMIT, ttl: AUTH_THROTTLE_TTL_MS },
  })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body({ schema: loginSchema }) body: LoginInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const { auth, refreshToken } = await this.authService.login(body);
    res.cookie(
      REFRESH_COOKIE_NAME,
      refreshToken,
      this.authService.getRefreshCookieOptions(),
    );
    return auth;
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const rawToken = this.extractRefreshCookie(req);
    const { auth, refreshToken } = await this.authService.refresh(rawToken);
    res.cookie(
      REFRESH_COOKIE_NAME,
      refreshToken,
      this.authService.getRefreshCookieOptions(),
    );
    return auth;
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const rawToken = this.extractRefreshCookie(req);
    await this.authService.logout(rawToken);
    res.clearCookie(
      REFRESH_COOKIE_NAME,
      this.authService.getClearCookieOptions(),
    );
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }

  private extractRefreshCookie(req: Request): string | undefined {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const raw = cookies?.[REFRESH_COOKIE_NAME];
    return typeof raw === 'string' && raw.length > 0 ? raw : undefined;
  }
}
