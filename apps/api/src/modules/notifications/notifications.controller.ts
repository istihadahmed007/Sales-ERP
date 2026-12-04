import { Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { Type } from 'class-transformer';
import { IsBoolean, IsNumber, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { AllowScopedCollection, CurrentAuthScope } from '../../common/decorators/auth-scope.decorator';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ResolvedAuthorizationScope } from '../../common/decorators/tenant-context.decorator';
import { NotificationsService } from './notifications.service';

class NotificationsQueryDto {
  @IsOptional()
  @IsUUID('4')
  companyId?: string;

  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  unreadOnly?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(100)
  limit?: number;
}

@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('tenants/:tenantId/notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.NOTIFICATION_READ)
  @ApiOperation({ summary: 'List operational notifications and unread badge count' })
  listNotifications(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: NotificationsQueryDto,
  ) {
    return this.notificationsService.listNotifications(tenantId, actor, scope, query);
  }

  @Post(':notificationId/read')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.NOTIFICATION_MANAGE)
  @ApiOperation({ summary: 'Mark notification read' })
  markRead(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('notificationId', ParseUUIDPipe) notificationId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return this.notificationsService.markAsRead(tenantId, notificationId, actor, scope);
  }

  @Post('read-all')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.NOTIFICATION_MANAGE)
  @ApiOperation({ summary: 'Mark all visible notifications read' })
  markAllRead(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query('companyId') companyId?: string,
  ) {
    return this.notificationsService.markAllRead(tenantId, actor, scope, companyId);
  }
}
