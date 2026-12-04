import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { BUSINESS_MODULE_KEYS, PERMISSION_KEYS } from '@salesflow/shared';
import {
  AllowScopedCollection,
  CurrentAuthScope,
} from '../../../common/decorators/auth-scope.decorator';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import {
  RequestWithContext,
  ResolvedAuthorizationScope,
} from '../../../common/decorators/tenant-context.decorator';
import { RequireModule } from '../decorators/require-module.decorator';
import {
  CreateCrmLeadSourceDto,
  CreateCrmLostReasonDto,
  CreateCrmPipelineDto,
} from '../dto/crm-pipeline.dto';
import { ModuleEntitlementGuard } from '../guards/module-entitlement.guard';
import { CrmPipelinesService } from '../services/crm-pipelines.service';
import { extractRequestClientMeta } from '../utils/request-meta';

@ApiTags('CRM Pipelines & Configuration')
@ApiBearerAuth()
@UseGuards(ModuleEntitlementGuard)
@RequireModule(BUSINESS_MODULE_KEYS.CRM)
@Controller({ path: 'tenants/:tenantId/crm', version: '1' })
export class CrmPipelinesController {
  constructor(private readonly pipelinesService: CrmPipelinesService) {}

  @Get('pipelines')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_PIPELINE_READ)
  @ApiOperation({ summary: 'List CRM sales pipelines and ordered stages' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiQuery({ name: 'companyId', required: false, format: 'uuid' })
  listPipelines(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('companyId', new ParseUUIDPipe({ optional: true })) companyId?: string,
  ) {
    return this.pipelinesService.listPipelines(tenantId, user, companyId);
  }

  @Post('pipelines')
  @RequirePermissions(PERMISSION_KEYS.CRM_PIPELINE_MANAGE)
  @ApiOperation({ summary: 'Create a custom CRM sales pipeline and its stages' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createPipeline(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateCrmPipelineDto,
    @Req() req: RequestWithContext,
  ) {
    return this.pipelinesService.createPipeline(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('sources')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_PIPELINE_READ)
  @ApiOperation({ summary: 'List CRM lead sources' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiQuery({ name: 'companyId', required: false, format: 'uuid' })
  listLeadSources(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('companyId', new ParseUUIDPipe({ optional: true })) companyId?: string,
  ) {
    return this.pipelinesService.listLeadSources(tenantId, user, companyId);
  }

  @Post('sources')
  @RequirePermissions(PERMISSION_KEYS.CRM_PIPELINE_MANAGE)
  @ApiOperation({ summary: 'Create a custom CRM lead source' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createLeadSource(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateCrmLeadSourceDto,
    @Req() req: RequestWithContext,
  ) {
    return this.pipelinesService.createLeadSource(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('lost-reasons')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_PIPELINE_READ)
  @ApiOperation({ summary: 'List CRM lost lead reasons' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiQuery({ name: 'companyId', required: false, format: 'uuid' })
  listLostReasons(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('companyId', new ParseUUIDPipe({ optional: true })) companyId?: string,
  ) {
    return this.pipelinesService.listLostReasons(tenantId, user, companyId);
  }

  @Post('lost-reasons')
  @RequirePermissions(PERMISSION_KEYS.CRM_PIPELINE_MANAGE)
  @ApiOperation({ summary: 'Create a custom CRM lost lead reason' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createLostReason(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateCrmLostReasonDto,
    @Req() req: RequestWithContext,
  ) {
    return this.pipelinesService.createLostReason(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }
}
