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
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { PlatformOperator } from '../../common/decorators/platform-operator.decorator';
import { SkipTenantScope } from '../../common/decorators/require-permissions.decorator';
import { RequestWithContext } from '../../common/decorators/tenant-context.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import {
  PlatformAuditQueryDto,
  PlatformModulesQueryDto,
  PlatformTenantFilterQueryDto,
  PlatformTenantsQueryDto,
  PlatformUsersQueryDto,
  UpdateCatalogModuleDto,
  UpdatePlatformOperatorDto,
  UpdatePlatformTenantDto,
  UpdatePlatformUserStatusDto,
  UpsertPlatformTenantModuleDto,
} from './dto/platform-admin.dto';
import { PlatformAdminService } from './platform-admin.service';

@ApiTags('Platform Super Admin')
@ApiBearerAuth()
@SkipTenantScope()
@PlatformOperator()
@Controller({ path: 'platform-admin', version: '1' })
export class PlatformAdminController {
  constructor(private readonly platformAdminService: PlatformAdminService) {}

  @Get('me')
  @ApiOperation({ summary: 'Verify Platform Super Admin authorization and operator identity' })
  getOperatorMe(@CurrentUser() user: AuthenticatedUser) {
    return this.platformAdminService.getOperatorMe(user);
  }

  @Get('overview')
  @ApiOperation({ summary: 'Cross-tenant platform overview KPIs, telemetry, and revenue trend' })
  getOverview(@CurrentUser() user: AuthenticatedUser) {
    return this.platformAdminService.getOverview(user);
  }

  @Get('tenants')
  @ApiOperation({ summary: 'List all tenants across the platform' })
  listTenants(
    @Query() query: PlatformTenantsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.platformAdminService.listTenants(query, user);
  }

  @Get('tenants/:tenantId')
  @ApiOperation({ summary: 'Inspect detailed profile and modules of a tenant' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  getTenantDetail(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.platformAdminService.getTenantDetail(tenantId, user);
  }

  @Patch('tenants/:tenantId')
  @ApiOperation({ summary: 'Update tenant status or subscription plan as Platform Super Admin' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  updateTenant(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePlatformTenantDto,
    @Req() req: RequestWithContext,
  ) {
    return this.platformAdminService.updateTenant(tenantId, user, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Get('subscriptions')
  @ApiOperation({ summary: 'Inspect platform-wide tenant subscription plan distribution' })
  getSubscriptions(
    @Query() query: PlatformTenantsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.platformAdminService.getSubscriptions(query, user);
  }

  @Patch('subscriptions/:tenantId')
  @ApiOperation({ summary: 'Update a tenant subscription plan or lifecycle status' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  updateSubscription(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePlatformTenantDto,
    @Req() req: RequestWithContext,
  ) {
    return this.platformAdminService.updateTenant(
      tenantId,
      user,
      dto,
      {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        requestId: req.correlationId,
      },
      'PLATFORM_TENANT_SUBSCRIPTION_UPDATED',
    );
  }

  @Get('users')
  @ApiOperation({ summary: 'List all platform user accounts (sanitized)' })
  listUsers(
    @Query() query: PlatformUsersQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.platformAdminService.listUsers(query, user);
  }

  @Get('administrators')
  @ApiOperation({ summary: 'List all Platform Super Administrators and promotion audit trail' })
  listAdministrators(@CurrentUser() user: AuthenticatedUser) {
    return this.platformAdminService.listAdministrators(user);
  }

  @Patch('users/:userId/status')
  @ApiOperation({ summary: 'Activate, unlock, or suspend a user account' })
  @ApiParam({ name: 'userId', format: 'uuid' })
  updateUserStatus(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePlatformUserStatusDto,
    @Req() req: RequestWithContext,
  ) {
    return this.platformAdminService.updateUserStatus(userId, user, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Patch('users/:userId/platform-operator')
  @ApiOperation({ summary: 'Grant or revoke Platform Super Admin privileges on a verified user' })
  @ApiParam({ name: 'userId', format: 'uuid' })
  updatePlatformOperator(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePlatformOperatorDto,
    @Req() req: RequestWithContext,
  ) {
    return this.platformAdminService.updatePlatformOperatorFlag(userId, user, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Post('users/:userId/revoke-sessions')
  @ApiOperation({ summary: 'Revoke active sessions for a user and bump token version' })
  @ApiParam({ name: 'userId', format: 'uuid' })
  revokeUserSessions(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.platformAdminService.revokeUserSessions(userId, user, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Get('sales-revenue')
  @ApiOperation({ summary: 'Cross-tenant sales orders, invoices, payments, POS, and travel revenue metrics' })
  getSalesAndRevenue(
    @Query() query: PlatformTenantFilterQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.platformAdminService.getSalesAndRevenue(query, user);
  }

  @Get('inventory')
  @ApiOperation({ summary: 'Cross-tenant stock balances, valuation, and open low-stock alerts' })
  getInventoryOverview(
    @Query() query: PlatformTenantFilterQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.platformAdminService.getInventoryOverview(query, user);
  }

  @Get('accounting')
  @ApiOperation({ summary: 'Cross-tenant general ledger debit/credit balance, AR/AP, and recent journals' })
  getAccountingOverview(
    @Query() query: PlatformTenantFilterQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.platformAdminService.getAccountingOverview(query, user);
  }

  @Get('modules')
  @ApiOperation({ summary: 'Platform module catalog and tenant activation matrix' })
  listModules(
    @Query() query: PlatformModulesQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.platformAdminService.listModulesOverview(query, user);
  }

  @Patch('modules/:moduleKey')
  @ApiOperation({ summary: 'Activate or deactivate a non-core global business module in catalog' })
  updateCatalogModule(
    @Param('moduleKey') moduleKey: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateCatalogModuleDto,
    @Req() req: RequestWithContext,
  ) {
    return this.platformAdminService.updateCatalogModule(moduleKey, user, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Put('tenants/:tenantId/modules')
  @ApiOperation({ summary: 'Manage module entitlement status for a tenant as Platform Super Admin' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  upsertTenantModule(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpsertPlatformTenantModuleDto,
    @Req() req: RequestWithContext,
  ) {
    return this.platformAdminService.upsertTenantModuleAsOperator(tenantId, user, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'Global cross-tenant audit log explorer' })
  listAuditLogs(
    @Query() query: PlatformAuditQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.platformAdminService.listAuditLogs(query, user);
  }

  @Get('security/summary')
  @ApiOperation({ summary: 'Platform security telemetry, active sessions, locked users, and denied events' })
  getSecuritySummary(
    @Query() query: PaginationQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.platformAdminService.getSecuritySummary(query, user);
  }

  @Delete('security/sessions/:sessionId')
  @ApiOperation({ summary: 'Revoke a specific user session globally' })
  @ApiParam({ name: 'sessionId', format: 'uuid' })
  revokeSession(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.platformAdminService.revokeSessionById(sessionId, user, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Get('system/monitoring')
  @ApiOperation({ summary: 'Database/Redis probe, BullMQ queue metrics, and runtime error/latency telemetry' })
  getSystemMonitoring(@CurrentUser() user: AuthenticatedUser) {
    return this.platformAdminService.getSystemMonitoring(user);
  }

  @Get('settings')
  @ApiOperation({ summary: 'Sanitized global security, runtime, and AI governance settings' })
  getGlobalSettings(@CurrentUser() user: AuthenticatedUser) {
    return this.platformAdminService.getGlobalSettings(user);
  }
}
