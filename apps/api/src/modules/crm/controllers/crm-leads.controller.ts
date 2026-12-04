import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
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
  AssignCrmLeadDto,
  CheckDuplicatesDto,
  ConvertLeadDto,
  CreateCrmLeadDto,
  CrmLeadQueryDto,
  ImportCrmLeadsDto,
  MarkLeadLostDto,
  MoveLeadStageDto,
  UpdateCrmLeadDto,
} from '../dto/crm-lead.dto';
import { ModuleEntitlementGuard } from '../guards/module-entitlement.guard';
import { CrmLeadsService } from '../services/crm-leads.service';
import { extractRequestClientMeta } from '../utils/request-meta';

@ApiTags('CRM Leads & Pipelines')
@ApiBearerAuth()
@UseGuards(ModuleEntitlementGuard)
@RequireModule(BUSINESS_MODULE_KEYS.CRM)
@Controller({ path: 'tenants/:tenantId/crm/leads', version: '1' })
export class CrmLeadsController {
  constructor(private readonly leadsService: CrmLeadsService) {}

  @Get('board')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_LEAD_READ)
  @ApiOperation({ summary: 'Get Kanban pipeline board columns grouped by stage' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  getBoard(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: CrmLeadQueryDto,
  ) {
    return this.leadsService.getKanbanBoard(tenantId, user, scope, query);
  }

  @Post('check-duplicates')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_LEAD_READ)
  @ApiOperation({ summary: 'Check duplicate leads and customer/supplier records' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  checkDuplicates(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CheckDuplicatesDto,
  ) {
    return this.leadsService.checkDuplicates(tenantId, user, scope, dto);
  }

  @Post('import')
  @RequirePermissions(PERMISSION_KEYS.CRM_LEAD_IMPORT)
  @ApiOperation({ summary: 'Bulk import leads from CSV text or structured rows' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  importLeads(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: ImportCrmLeadsDto,
    @Req() req: RequestWithContext,
  ) {
    return this.leadsService.importLeads(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get()
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_LEAD_READ)
  @ApiOperation({ summary: 'List CRM leads in table view within authorized scope' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listLeads(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: CrmLeadQueryDto,
  ) {
    return this.leadsService.listLeads(tenantId, user, scope, query);
  }

  @Post()
  @RequirePermissions(PERMISSION_KEYS.CRM_LEAD_CREATE)
  @ApiOperation({ summary: 'Create a new CRM lead with duplicate detection' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createLead(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateCrmLeadDto,
    @Req() req: RequestWithContext,
  ) {
    return this.leadsService.createLead(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get(':leadId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_LEAD_READ)
  @ApiOperation({ summary: 'Get detailed lead profile, activities, tasks, notes, and attachments' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'leadId', format: 'uuid' })
  findOne(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('leadId', ParseUUIDPipe) leadId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return this.leadsService.findOne(tenantId, user, scope, leadId);
  }

  @Patch(':leadId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_LEAD_UPDATE)
  @ApiOperation({ summary: 'Update CRM lead details' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'leadId', format: 'uuid' })
  updateLead(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('leadId', ParseUUIDPipe) leadId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpdateCrmLeadDto,
    @Req() req: RequestWithContext,
  ) {
    return this.leadsService.updateLead(
      tenantId,
      user,
      scope,
      leadId,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Delete(':leadId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_LEAD_DELETE)
  @ApiOperation({ summary: 'Archive (soft-delete) a CRM lead' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'leadId', format: 'uuid' })
  deleteLead(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('leadId', ParseUUIDPipe) leadId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.leadsService.deleteLead(
      tenantId,
      user,
      scope,
      leadId,
      extractRequestClientMeta(req),
    );
  }

  @Post(':leadId/assign')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_LEAD_ASSIGN)
  @ApiOperation({ summary: 'Assign lead ownership to a tenant member salesperson' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'leadId', format: 'uuid' })
  assignLead(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('leadId', ParseUUIDPipe) leadId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: AssignCrmLeadDto,
    @Req() req: RequestWithContext,
  ) {
    return this.leadsService.assignLead(
      tenantId,
      user,
      scope,
      leadId,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post(':leadId/stage')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_LEAD_UPDATE)
  @ApiOperation({ summary: 'Move a lead to another pipeline stage (Kanban drag-and-drop)' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'leadId', format: 'uuid' })
  moveStage(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('leadId', ParseUUIDPipe) leadId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: MoveLeadStageDto,
    @Req() req: RequestWithContext,
  ) {
    return this.leadsService.moveLeadStage(
      tenantId,
      user,
      scope,
      leadId,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post(':leadId/lost')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_LEAD_UPDATE)
  @ApiOperation({ summary: 'Mark a lead as Lost with a structured lost reason' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'leadId', format: 'uuid' })
  markLost(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('leadId', ParseUUIDPipe) leadId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: MarkLeadLostDto,
    @Req() req: RequestWithContext,
  ) {
    return this.leadsService.markLeadLost(
      tenantId,
      user,
      scope,
      leadId,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post(':leadId/convert')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_LEAD_CONVERT)
  @ApiOperation({ summary: 'Convert a lead into a new or existing customer/supplier master record' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'leadId', format: 'uuid' })
  convertLead(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('leadId', ParseUUIDPipe) leadId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: ConvertLeadDto,
    @Req() req: RequestWithContext,
  ) {
    return this.leadsService.convertLead(
      tenantId,
      user,
      scope,
      leadId,
      dto,
      extractRequestClientMeta(req),
    );
  }
}
