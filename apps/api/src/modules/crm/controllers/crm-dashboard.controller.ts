import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { BUSINESS_MODULE_KEYS, PERMISSION_KEYS } from '@salesflow/shared';
import {
  AllowScopedCollection,
  CurrentAuthScope,
} from '../../../common/decorators/auth-scope.decorator';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { RequireModule } from '../decorators/require-module.decorator';
import { CrmDashboardQueryDto } from '../dto/crm-engagement.dto';
import { ModuleEntitlementGuard } from '../guards/module-entitlement.guard';
import { CrmDashboardService } from '../services/crm-dashboard.service';

@ApiTags('CRM Dashboard Analytics')
@ApiBearerAuth()
@UseGuards(ModuleEntitlementGuard)
@RequireModule(BUSINESS_MODULE_KEYS.CRM)
@Controller({ path: 'tenants/:tenantId/crm/dashboard', version: '1' })
export class CrmDashboardController {
  constructor(private readonly dashboardService: CrmDashboardService) {}

  @Get()
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_DASHBOARD_READ)
  @ApiOperation({
    summary: 'Compute live CRM dashboard KPIs, funnel breakdown, and salesperson performance',
  })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  getDashboard(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: CrmDashboardQueryDto,
  ) {
    return this.dashboardService.getDashboard(tenantId, user, scope, query);
  }
}
