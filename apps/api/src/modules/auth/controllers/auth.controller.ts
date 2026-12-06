import { BadRequestException, Body, Controller, Get, HttpCode, HttpException, HttpStatus, Optional, Post, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { API_CONSTANTS } from '@salesflow/shared';
import { Request, Response } from 'express';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Public } from '../../../common/decorators/public.decorator';
import { RequestWithContext } from '../../../common/decorators/tenant-context.decorator';
import { AppConfigService } from '../../../config/app-config.service';
import {
  EmailOnlyDto,
  EmergencyAccessDto,
  GoogleIdTokenDto,
  LoginDto,
  PlatformAdminBootstrapDto,
  RefreshTokenDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from '../dto/auth.dto';
import { AuthService } from '../services/auth.service';
import { EmergencyAccessService } from '../services/emergency-access.service';
import {
  assertAllowedBrowserOrigin,
  attachRefreshCookie,
  clearRefreshCookie,
  extractClientMeta,
} from '../utils/auth-http.utils';

const authLimit = () => Number(process.env.AUTH_RATE_LIMIT_MAX || 10);
const authTtl = () => Number(process.env.AUTH_RATE_LIMIT_TTL_MS || 60000);

@ApiTags('Authentication')
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly appConfig: AppConfigService,
    private readonly emergencyAccessService: EmergencyAccessService,
    @Optional()
    @InjectPinoLogger(AuthController.name)
    private readonly logger?: PinoLogger,
  ) {}

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: authTtl } })
  @Post('register')
  @ApiOperation({ summary: 'Register a new user account and send email verification' })
  register(@Body() dto: RegisterDto, @Req() req: RequestWithContext) {
    return this.authService.register(dto, this.extractClientMeta(req));
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: authTtl } })
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify a user email address using single-use token' })
  verifyEmail(@Body() dto: VerifyEmailDto, @Req() req: RequestWithContext) {
    return this.authService.verifyEmail(dto.token, this.extractClientMeta(req));
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: authTtl } })
  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Re-send email verification instructions' })
  resendVerification(@Body() dto: EmailOnlyDto, @Req() req: RequestWithContext) {
    return this.authService.resendVerification(dto.email, this.extractClientMeta(req));
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: authTtl } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Authenticate with email/password and establish device session' })
  async login(
    @Body() dto: LoginDto,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const authResult = await this.authService.login(dto, this.extractClientMeta(req));
    this.attachRefreshCookie(res, authResult);
    return authResult;
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: authTtl } })
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request password recovery token' })
  forgotPassword(@Body() dto: EmailOnlyDto, @Req() req: RequestWithContext) {
    return this.authService.forgotPassword(dto.email, this.extractClientMeta(req));
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: authTtl } })
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Complete password recovery and revoke existing sessions' })
  resetPassword(@Body() dto: ResetPasswordDto, @Req() req: RequestWithContext) {
    return this.authService.resetPassword(dto, this.extractClientMeta(req));
  }

  @Public()
  @Throttle({ default: { limit: () => 20, ttl: () => 900000 } })
  @Post('emergency-access')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Authenticate an existing verified active user with emergency access code' })
  async emergencyAccess(
    @Body() dto: EmergencyAccessDto,
    @Req() req: RequestWithContext & Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const meta = this.extractClientMeta(req);
    try {
      this.assertAllowedBrowserOrigin(req);
    } catch (err) {
      await this.emergencyAccessService.recordCrossOriginRejection(meta);
      throw err;
    }

    const forwardedProtoHeader = req.headers['x-forwarded-proto'];
    const forwardedProto =
      typeof forwardedProtoHeader === 'string'
        ? forwardedProtoHeader.split(',')[0]?.trim().toLowerCase()
        : '';
    const isHttps = Boolean(req.secure || forwardedProto === 'https');

    const authResult = await this.emergencyAccessService.authenticate(dto, {
      ...meta,
      isHttps,
    });
    this.attachRefreshCookie(res, authResult);
    return authResult;
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: authTtl } })
  @Get('oauth/google')
  @ApiOperation({ summary: 'Generate Google OAuth PKCE authorization URL' })
  async beginGoogleOAuth(@Req() req: RequestWithContext) {
    const route = '/api/v1/auth/oauth/google';
    try {
      const result = await this.authService.beginGoogleOAuth();
      this.logSafeOAuthRouteEvent(req.correlationId, route, HttpStatus.OK, null);
      return result;
    } catch (err) {
      const { status, errorCode } = this.extractSafeErrorInfo(err);
      this.logSafeOAuthRouteEvent(req.correlationId, route, status, errorCode);
      throw err;
    }
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: authTtl } })
  @Get('oauth/google/callback')
  @ApiOperation({ summary: 'Handle Google OAuth authorization code callback' })
  async googleOAuthCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const route = '/api/v1/auth/oauth/google/callback';
    if (!code || !state || code.length > 4096 || state.length > 256) {
      this.logSafeOAuthRouteEvent(
        req.correlationId,
        route,
        HttpStatus.BAD_REQUEST,
        'google_callback_failed',
      );
      throw new BadRequestException({
        code: 'google_callback_failed',
        message: 'Missing or invalid OAuth code/state parameter',
      });
    }
    try {
      const authResult = await this.authService.completeGoogleOAuthCallback(
        code,
        state,
        this.extractClientMeta(req),
      );
      this.attachRefreshCookie(res, authResult);
      this.logSafeOAuthRouteEvent(req.correlationId, route, HttpStatus.OK, null);
      return authResult;
    } catch (err) {
      const { status, errorCode } = this.extractSafeErrorInfo(err);
      this.logSafeOAuthRouteEvent(req.correlationId, route, status, errorCode);
      throw err;
    }
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: authTtl } })
  @Post('oauth/google/id-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Authenticate using a verified Google OIDC ID token (Android/Web)' })
  async googleIdTokenLogin(
    @Body() dto: GoogleIdTokenDto,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const authResult = await this.authService.authenticateWithGoogleIdToken(
      dto.idToken,
      { deviceName: dto.deviceName, deviceType: dto.deviceType },
      this.extractClientMeta(req),
    );
    this.attachRefreshCookie(res, authResult);
    return authResult;
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: authTtl } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate refresh token and issue a new access/refresh pair' })
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Req() req: RequestWithContext & Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookieToken = req.cookies?.[API_CONSTANTS.REFRESH_COOKIE_NAME] as string | undefined;
    const rawToken = dto.refreshToken || cookieToken;
    if (!rawToken) {
      throw new BadRequestException('Refresh token must be provided in body or cookie');
    }
    if (!dto.refreshToken && cookieToken) {
      this.assertAllowedBrowserOrigin(req);
    }
    const authResult = await this.authService.refresh(rawToken, this.extractClientMeta(req));
    this.attachRefreshCookie(res, authResult);
    return authResult;
  }

  @ApiBearerAuth()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logout and revoke the active session' })
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    clearRefreshCookie(this.appConfig, res);
    return this.authService.logout(user.userId, user.sessionId, this.extractClientMeta(req));
  }

  @ApiBearerAuth()
  @Throttle({ default: { limit: () => 5, ttl: () => 900000 } })
  @Post('platform-admin/bootstrap')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'One-time first Platform Super Admin initialization for the currently authenticated verified user',
  })
  async bootstrapPlatformAdmin(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PlatformAdminBootstrapDto,
    @Req() req: RequestWithContext & Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.assertAllowedBrowserOrigin(req);
    const forwardedProtoHeader = req.headers['x-forwarded-proto'];
    const forwardedProto =
      typeof forwardedProtoHeader === 'string'
        ? forwardedProtoHeader.split(',')[0]?.trim().toLowerCase()
        : '';
    const isHttps = Boolean(req.secure || forwardedProto === 'https');

    const result = await this.authService.bootstrapPlatformAdmin(user, dto, {
      ...this.extractClientMeta(req),
      isHttps,
    });

    clearRefreshCookie(this.appConfig, res);

    return result;
  }

  private assertAllowedBrowserOrigin(req: RequestWithContext): void {
    assertAllowedBrowserOrigin(this.appConfig, req);
  }

  private extractClientMeta(req: RequestWithContext) {
    return extractClientMeta(req as RequestWithContext & Request);
  }

  private extractSafeErrorInfo(err: unknown): { status: number; errorCode: string } {
    if (err instanceof HttpException) {
      const status = err.getStatus();
      const raw = err.getResponse();
      if (raw && typeof raw === 'object' && 'code' in raw && typeof raw.code === 'string') {
        return { status, errorCode: raw.code };
      }
      return { status, errorCode: `http_${status}` };
    }
    return { status: HttpStatus.INTERNAL_SERVER_ERROR, errorCode: 'internal_error' };
  }

  private logSafeOAuthRouteEvent(
    requestId: string | undefined,
    route: string,
    status: number,
    errorCode: string | null,
  ): void {
    const payload = {
      requestId: requestId ?? 'unknown',
      route,
      status,
      errorCode,
      timestamp: new Date().toISOString(),
    };
    if (status >= 500) {
      this.logger?.error(payload, 'auth.oauth');
    } else if (status >= 400 || errorCode) {
      this.logger?.warn(payload, 'auth.oauth');
    } else {
      this.logger?.info(payload, 'auth.oauth');
    }
  }

  private attachRefreshCookie(res: Response, authResult: Parameters<typeof attachRefreshCookie>[2]): void {
    attachRefreshCookie(this.appConfig, res, authResult);
  }
}
