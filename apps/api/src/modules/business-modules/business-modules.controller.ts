import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import {
  RequirePermissions,
  SkipTenantScope,
} from '../../common/decorators/require-permissions.decorator';
import { RequestWithContext } from '../../common/decorators/tenant-context.decorator';
import { BusinessModulesService } from './business-modules.service';
import { UpsertCompanyModuleDto, UpsertTenantModuleDto } from './dto/business-module.dto';

@ApiTags('Business Modules')
@ApiBearerAuth()
@Controller({ path: 'business-modules', version: '1' })
export class BusinessModulesController {
  constructor(private readonly businessModulesService: BusinessModulesService) {}

  @Get()
  @SkipTenantScope()
  @ApiOperation({ summary: 'List all platform business modules in the catalog' })
  listCatalog() {
    return this.businessModulesService.listCatalog();
  }

  @Get('tenants/:tenantId')
  @RequirePermissions(PERMISSION_KEYS.TENANT_READ)
  @ApiOperation({ summary: 'List modules activated for a tenant' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listTenantModules(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.businessModulesService.listTenantModules(tenantId, user.userId);
  }

  @Put('tenants/:tenantId')
  @RequirePermissions(PERMISSION_KEYS.TENANT_MANAGE_MODULES)
  @ApiOperation({ summary: 'Enable, configure, or disable a module for a tenant' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  upsertTenantModule(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpsertTenantModuleDto,
    @Req() req: RequestWithContext,
  ) {
    return this.businessModulesService.upsertTenantModule(tenantId, user, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Get('tenants/:tenantId/companies/:companyId')
  @RequirePermissions(PERMISSION_KEYS.COMPANY_READ)
  @ApiOperation({ summary: 'List company-level module overrides' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'companyId', format: 'uuid' })
  listCompanyModules(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.businessModulesService.listCompanyModules(tenantId, companyId, user.userId);
  }

  @Put('tenants/:tenantId/companies/:companyId')
  @RequirePermissions(PERMISSION_KEYS.TENANT_MANAGE_MODULES)
  @ApiOperation({ summary: 'Configure a company-level module override' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'companyId', format: 'uuid' })
  upsertCompanyModule(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpsertCompanyModuleDto,
    @Req() req: RequestWithContext,
  ) {
    return this.businessModulesService.upsertCompanyModule(tenantId, companyId, user, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }
}
