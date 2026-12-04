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
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { SkipTenantScope } from '../../../common/decorators/require-permissions.decorator';
import { RequestWithContext } from '../../../common/decorators/tenant-context.decorator';
import { ChangePasswordDto, RegisterPushTokenDto, UpdateProfileDto } from '../dto/auth.dto';
import { ProfileSessionService } from '../services/profile-session.service';

@ApiTags('Profile & Sessions')
@ApiBearerAuth()
@SkipTenantScope()
@Controller({ path: 'me', version: '1' })
export class ProfileController {
  constructor(private readonly profileSessionService: ProfileSessionService) {}

  @Get()
  @ApiOperation({ summary: 'Get authenticated user profile and active tenant memberships' })
  getMe(@CurrentUser() user: AuthenticatedUser) {
    return this.profileSessionService.getMe(user.userId);
  }

  @Patch()
  @ApiOperation({ summary: 'Update authenticated user profile' })
  updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
    @Req() req: RequestWithContext,
  ) {
    return this.profileSessionService.updateProfile(user.userId, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Change user password and optionally revoke other device sessions' })
  changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
    @Req() req: RequestWithContext,
  ) {
    return this.profileSessionService.changePassword(user.userId, user.sessionId, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Get('sessions')
  @ApiOperation({ summary: 'List active and historical device sessions for the current user' })
  listSessions(@CurrentUser() user: AuthenticatedUser) {
    return this.profileSessionService.listSessions(user.userId, user.sessionId);
  }

  @Delete('sessions/:sessionId')
  @ApiOperation({ summary: 'Revoke a specific device session belonging to the current user' })
  @ApiParam({ name: 'sessionId', format: 'uuid' })
  revokeSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: RequestWithContext,
  ) {
    return this.profileSessionService.revokeSession(user.userId, sessionId, user.sessionId, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Post('sessions/revoke-others')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke all sessions except the current device' })
  revokeOtherSessions(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.profileSessionService.revokeOtherSessions(user.userId, user.sessionId, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Post('push-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Register or refresh mobile FCM push notification token for current session' })
  registerPushToken(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RegisterPushTokenDto,
    @Req() req: RequestWithContext,
  ) {
    return this.profileSessionService.registerPushToken(user.userId, user.sessionId, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Delete('push-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Unregister mobile push notification token from current session' })
  unregisterPushToken(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.profileSessionService.unregisterPushToken(user.userId, user.sessionId, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }
}
