import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { PERMISSION_KEYS } from '@salesflow/shared';
import {
  AllowScopedCollection,
  CurrentAuthScope,
} from '../../../common/decorators/auth-scope.decorator';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import {
  RequirePermissions,
  SkipTenantScope,
} from '../../../common/decorators/require-permissions.decorator';
import {
  RequestWithContext,
  ResolvedAuthorizationScope,
} from '../../../common/decorators/tenant-context.decorator';
import { AcceptInvitationDto, CreateInvitationDto } from '../dto/rbac.dto';
import { InvitationsService } from '../services/invitations.service';

@ApiTags('Onboarding & Invitations')
@ApiBearerAuth()
@Controller({ version: '1' })
export class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Get('tenants/:tenantId/invitations')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.MEMBER_READ)
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiOperation({ summary: 'List employee onboarding invitations for a tenant' })
  listInvitations(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.invitationsService.listForTenant(tenantId, user.userId);
  }

  @Post('tenants/:tenantId/invitations')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.MEMBER_INVITE)
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiOperation({ summary: 'Invite an employee with tenant, company, or branch scoped role' })
  createInvitation(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateInvitationDto,
    @Req() req: RequestWithContext,
  ) {
    return this.invitationsService.createInvitation(tenantId, user, scope, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Delete('tenants/:tenantId/invitations/:invitationId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.MEMBER_INVITE)
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'invitationId', format: 'uuid' })
  @ApiOperation({ summary: 'Revoke a pending invitation' })
  revokeInvitation(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.invitationsService.revokeInvitation(tenantId, invitationId, user, scope, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Post('invitations/accept')
  @SkipTenantScope()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accept an employee invitation using single-use token' })
  acceptInvitation(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AcceptInvitationDto,
    @Req() req: RequestWithContext,
  ) {
    return this.invitationsService.acceptInvitation(user, dto.token, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }
}
