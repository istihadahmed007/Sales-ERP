import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { CurrentAuthScope } from '../../../common/decorators/auth-scope.decorator';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import {
  RequirePermissions,
  SkipTenantScope,
} from '../../../common/decorators/require-permissions.decorator';
import {
  RequestWithContext,
  ResolvedAuthorizationScope,
} from '../../../common/decorators/tenant-context.decorator';
import {
  AssignRoleDto,
  CreateRoleDto,
  UpdateMemberStatusDto,
  UpdateRolePermissionsDto,
} from '../dto/rbac.dto';
import { RbacService } from '../services/rbac.service';

@ApiTags('RBAC & Permissions')
@ApiBearerAuth()
@Controller({ version: '1' })
export class RbacController {
  constructor(private readonly rbacService: RbacService) {}

  @Get('permissions')
  @SkipTenantScope()
  @ApiOperation({ summary: 'List the platform permission catalog' })
  listPermissions(@CurrentUser() user: AuthenticatedUser) {
    return this.rbacService.listPlatformPermissions(user.userId);
  }

  @Get('tenants/:tenantId/my-access')
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiOperation({
    summary: 'Return resolved role rank and scoped permissions for the authenticated tenant member',
  })
  getMyTenantAccess(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return {
      tenantId,
      membershipId: scope.membershipId,
      isOwner: scope.isOwner,
      maxRank: scope.maxRank,
      tenantPermissions: scope.tenantPermissions,
      companyPermissions: scope.companyPermissions,
      branchPermissions: scope.branchPermissions,
      branchToCompany: scope.branchToCompany,
    };
  }

  @Get('tenants/:tenantId/roles')
  @RequirePermissions(PERMISSION_KEYS.ROLE_READ)
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiOperation({ summary: 'List roles and assigned permissions inside a tenant' })
  listRoles(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.rbacService.listTenantRoles(tenantId, user.userId);
  }

  @Post('tenants/:tenantId/roles')
  @RequirePermissions(PERMISSION_KEYS.ROLE_CREATE)
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiOperation({ summary: 'Create a custom role in a tenant (anti-escalation enforced)' })
  createRole(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateRoleDto,
    @Req() req: RequestWithContext,
  ) {
    return this.rbacService.createRole(tenantId, user, scope, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Put('tenants/:tenantId/roles/:roleId/permissions')
  @RequirePermissions(PERMISSION_KEYS.ROLE_UPDATE)
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'roleId', format: 'uuid' })
  @ApiOperation({ summary: 'Replace permissions assigned to a tenant role' })
  updateRolePermissions(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('roleId', ParseUUIDPipe) roleId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpdateRolePermissionsDto,
    @Req() req: RequestWithContext,
  ) {
    return this.rbacService.updateRolePermissions(tenantId, roleId, user, scope, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Delete('tenants/:tenantId/roles/:roleId')
  @RequirePermissions(PERMISSION_KEYS.ROLE_DELETE)
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'roleId', format: 'uuid' })
  @ApiOperation({ summary: 'Delete a non-system custom role' })
  deleteRole(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('roleId', ParseUUIDPipe) roleId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.rbacService.deleteRole(tenantId, roleId, user, scope, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Get('tenants/:tenantId/members')
  @RequirePermissions(PERMISSION_KEYS.MEMBER_READ)
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiOperation({ summary: 'List tenant members and their scoped role assignments' })
  listMembers(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.rbacService.listMembers(tenantId, user.userId);
  }

  @Post('tenants/:tenantId/members/:membershipId/roles')
  @RequirePermissions(PERMISSION_KEYS.ROLE_ASSIGN)
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'membershipId', format: 'uuid' })
  @ApiOperation({ summary: 'Assign a tenant, company, or branch scoped role to a member' })
  assignRole(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: AssignRoleDto,
    @Req() req: RequestWithContext,
  ) {
    return this.rbacService.assignRoleToMember(tenantId, membershipId, user, scope, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Delete('tenants/:tenantId/members/:membershipId/roles/:assignmentId')
  @RequirePermissions(PERMISSION_KEYS.ROLE_ASSIGN)
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'membershipId', format: 'uuid' })
  @ApiParam({ name: 'assignmentId', format: 'uuid' })
  @ApiOperation({ summary: 'Revoke a scoped role assignment from a member' })
  revokeRoleAssignment(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.rbacService.revokeRoleAssignment(
      tenantId,
      membershipId,
      assignmentId,
      user,
      scope,
      {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        requestId: req.correlationId,
      },
    );
  }

  @Patch('tenants/:tenantId/members/:membershipId/status')
  @RequirePermissions(PERMISSION_KEYS.MEMBER_UPDATE)
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'membershipId', format: 'uuid' })
  @ApiOperation({ summary: 'Update a tenant member status (ACTIVE / SUSPENDED / REMOVED)' })
  updateMemberStatus(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpdateMemberStatusDto,
    @Req() req: RequestWithContext,
  ) {
    return this.rbacService.updateMemberStatus(tenantId, membershipId, user, scope, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }
}
