import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Public } from '../../../common/decorators/public.decorator';
import { SkipTenantScope } from '../../../common/decorators/require-permissions.decorator';
import { RequestWithContext } from '../../../common/decorators/tenant-context.decorator';
import { AppConfigService } from '../../../config/app-config.service';
import { DemoLoginDto } from '../dto/demo-auth.dto';
import { DemoAuthService } from '../services/demo-auth.service';
import {
  assertAllowedBrowserOrigin,
  attachRefreshCookie,
  extractClientMeta,
} from '../utils/auth-http.utils';

const demoAuthLimit = () => Number(process.env.AUTH_RATE_LIMIT_MAX || 20);
const demoAuthTtl = () => Number(process.env.AUTH_RATE_LIMIT_TTL_MS || 60000);

@ApiTags('Authentication — Demo Preview')
@Controller({ path: 'auth/demo', version: '1' })
export class DemoAuthController {
  constructor(
    private readonly demoAuthService: DemoAuthService,
    private readonly appConfig: AppConfigService,
  ) {}

  @Public()
  @Get('status')
  @ApiOperation({
    summary: 'Inspect whether preview Demo Authentication is enabled and list demo accounts',
  })
  getDemoStatus() {
    return this.demoAuthService.getStatus();
  }

  @Public()
  @Throttle({ default: { limit: demoAuthLimit, ttl: demoAuthTtl } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Instant preview sign-in as Demo Workspace Admin or Demo Platform Super Admin (only in local dev / Vercel Preview with DEMO_AUTH_ENABLED=true)',
  })
  async loginDemo(
    @Body() dto: DemoLoginDto,
    @Req() req: RequestWithContext & Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    assertAllowedBrowserOrigin(this.appConfig, req);
    const authResult = await this.demoAuthService.loginDemo(dto, extractClientMeta(req));
    attachRefreshCookie(this.appConfig, res, authResult);
    return authResult;
  }

  @ApiBearerAuth()
  @SkipTenantScope()
  @Post('reset')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Reset isolated demo workspace data back to clean initial preview state',
  })
  async resetDemoWorkspace(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext & Request,
  ) {
    assertAllowedBrowserOrigin(this.appConfig, req);
    return this.demoAuthService.resetDemoWorkspace(user, extractClientMeta(req));
  }
}
