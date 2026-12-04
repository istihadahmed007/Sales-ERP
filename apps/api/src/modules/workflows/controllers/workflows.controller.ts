import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { WorkflowStatus } from '@prisma/client';
import { BUSINESS_MODULE_KEYS, PERMISSION_KEYS } from '@salesflow/shared';
import { AllowScopedCollection, CurrentAuthScope } from '../../../common/decorators/auth-scope.decorator';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequireModule } from '../../../common/decorators/require-module.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import {
  RequestWithContext,
  ResolvedAuthorizationScope,
} from '../../../common/decorators/tenant-context.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { extractRequestClientMeta } from '../../../common/utils/request-meta';
import {
  ApproveWhatsAppTemplateDto,
  CreateNotificationTemplateDto,
  CreateWebhookEndpointDto,
  CreateWorkflowDefinitionDto,
  DecideWorkflowApprovalDto,
  DispatchWorkflowEventDto,
  RejectWhatsAppTemplateDto,
  TestWorkflowDto,
  UpdateWorkflowDefinitionDto,
  WorkflowScopeQueryDto,
} from '../dto/workflows.dto';
import { WorkflowEngineService } from '../services/workflow-engine.service';
import { WorkflowTemplatesService } from '../services/workflow-templates.service';

@ApiTags('Workflow Automation')
@ApiBearerAuth()
@UseGuards(ModuleEntitlementGuard)
@RequireModule(BUSINESS_MODULE_KEYS.WORKFLOW_AUTOMATION)
@Controller('tenants/:tenantId/workflows')
export class WorkflowsController {
  constructor(
    private readonly engineService: WorkflowEngineService,
    private readonly templatesService: WorkflowTemplatesService,
  ) {}

  // ==================== WORKFLOW DEFINITIONS & LIFECYCLE ====================

  @Get()
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_READ)
  @ApiOperation({ summary: 'List visual workflow automation definitions' })
  listWorkflows(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: WorkflowScopeQueryDto,
  ) {
    return this.engineService.listWorkflows(tenantId, actor, scope, query);
  }

  @Post()
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_MANAGE)
  @ApiOperation({ summary: 'Create visual workflow automation graph (triggers, conditions, delays, approvals, actions)' })
  createWorkflow(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateWorkflowDefinitionDto,
    @Req() req: RequestWithContext,
  ) {
    return this.engineService.createWorkflow(tenantId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Patch(':workflowId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_MANAGE)
  @ApiOperation({ summary: 'Update workflow definition graph, schedule, or test mode configuration' })
  updateWorkflow(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('workflowId', ParseUUIDPipe) workflowId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpdateWorkflowDefinitionDto,
    @Req() req: RequestWithContext,
  ) {
    return this.engineService.updateWorkflow(
      tenantId,
      workflowId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post(':workflowId/enable')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_MANAGE)
  @ApiOperation({ summary: 'Enable workflow automation for live execution' })
  enableWorkflow(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('workflowId', ParseUUIDPipe) workflowId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.engineService.setWorkflowStatus(
      tenantId,
      workflowId,
      WorkflowStatus.ACTIVE,
      actor,
      scope,
      extractRequestClientMeta(req),
    );
  }

  @Post(':workflowId/disable')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_MANAGE)
  @ApiOperation({ summary: 'Disable workflow automation cleanly' })
  disableWorkflow(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('workflowId', ParseUUIDPipe) workflowId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.engineService.setWorkflowStatus(
      tenantId,
      workflowId,
      WorkflowStatus.DISABLED,
      actor,
      scope,
      extractRequestClientMeta(req),
    );
  }

  @Post(':workflowId/test')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_MANAGE)
  @ApiOperation({ summary: 'Run workflow in Test Mode with sample payload (simulateOnly or sandboxed live test)' })
  testWorkflow(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('workflowId', ParseUUIDPipe) workflowId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: TestWorkflowDto,
  ) {
    return this.engineService.runTestWorkflow(tenantId, workflowId, actor, scope, dto);
  }

  // ==================== EVENT DISPATCH & SCHEDULE / DELAY SWEEPS ====================

  @Post('events/dispatch')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_EXECUTE)
  @ApiOperation({ summary: 'Emit or replay a business event across matching active workflows with idempotency' })
  dispatchEvent(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: DispatchWorkflowEventDto,
    @Req() req: RequestWithContext,
  ) {
    return this.engineService.dispatchEventEndpoint(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('schedules/run-due')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_EXECUTE)
  @ApiOperation({ summary: 'Run due scheduled workflows, SLA overdue sweeps (task.overdue, lead.unassigned, payment.overdue), and delayed steps' })
  runDueSchedules(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return this.engineService.runDueSchedules(tenantId, actor, scope);
  }

  @Post('process-due')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_EXECUTE)
  @ApiOperation({ summary: 'Process due delayed actions and scheduled retries' })
  processDueSteps(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Body() body: { asOf?: string },
  ) {
    return this.engineService.processDueSteps(tenantId, body?.asOf);
  }

  // ==================== EXECUTIONS, RETRIES & APPROVAL GATES ====================

  @Get('executions')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_READ)
  @ApiOperation({ summary: 'Monitor workflow execution history and step trace' })
  listExecutions(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: WorkflowScopeQueryDto,
  ) {
    return this.engineService.listExecutions(tenantId, actor, scope, query);
  }

  @Post('executions/:executionId/retry')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_EXECUTE)
  @ApiOperation({ summary: 'Retry a failed or waiting retry workflow execution' })
  retryExecution(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('executionId', ParseUUIDPipe) executionId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return this.engineService.retryExecution(tenantId, executionId, actor, scope);
  }

  @Get('approvals')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_READ)
  @ApiOperation({ summary: 'List pending and historical workflow approval requests' })
  listApprovals(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: WorkflowScopeQueryDto,
  ) {
    return this.engineService.listApprovals(tenantId, actor, scope, query);
  }

  @Post('approvals/:approvalId/approve')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_APPROVE)
  @ApiOperation({ summary: 'Approve paused sensitive workflow step (enforces step requiredPermission)' })
  approveStep(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('approvalId', ParseUUIDPipe) approvalId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: DecideWorkflowApprovalDto,
    @Req() req: RequestWithContext,
  ) {
    return this.engineService.decideApproval(
      tenantId,
      approvalId,
      'APPROVED',
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('approvals/:approvalId/reject')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_APPROVE)
  @ApiOperation({ summary: 'Reject paused sensitive workflow step' })
  rejectStep(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('approvalId', ParseUUIDPipe) approvalId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: DecideWorkflowApprovalDto,
    @Req() req: RequestWithContext,
  ) {
    return this.engineService.decideApproval(
      tenantId,
      approvalId,
      'REJECTED',
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('deliveries')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_READ)
  @ApiOperation({ summary: 'Inspect multi-channel communication delivery logs (Email, WhatsApp, Webhook, In-App)' })
  listDeliveries(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: WorkflowScopeQueryDto,
  ) {
    return this.engineService.listDeliveryLogs(tenantId, actor, scope, query);
  }

  @Get('monitoring/stats')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_READ)
  @ApiOperation({ summary: 'Real-time workflow execution, approval & delivery monitoring metrics' })
  getMonitoringStats(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: WorkflowScopeQueryDto,
  ) {
    return this.engineService.getMonitoringStats(tenantId, actor, scope, query);
  }

  // ==================== NOTIFICATION TEMPLATES & APPROVED WHATSAPP ====================

  @Get('templates')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.NOTIFICATION_TEMPLATE_READ)
  @ApiOperation({ summary: 'List notification and WhatsApp templates' })
  listTemplates(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: WorkflowScopeQueryDto,
  ) {
    return this.templatesService.listTemplates(tenantId, actor, scope, query);
  }

  @Post('templates')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.NOTIFICATION_TEMPLATE_MANAGE)
  @ApiOperation({ summary: 'Create Email, In-App, Webhook, or draft WhatsApp template' })
  createTemplate(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateNotificationTemplateDto,
    @Req() req: RequestWithContext,
  ) {
    return this.templatesService.createTemplate(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('templates/:templateId/whatsapp/approve')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WHATSAPP_TEMPLATE_APPROVE)
  @ApiOperation({ summary: 'Approve a WhatsApp template with verified Meta/BSP template ID' })
  approveWhatsAppTemplate(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('templateId', ParseUUIDPipe) templateId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: ApproveWhatsAppTemplateDto,
    @Req() req: RequestWithContext,
  ) {
    return this.templatesService.approveWhatsAppTemplate(
      tenantId,
      templateId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('templates/:templateId/whatsapp/reject')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WHATSAPP_TEMPLATE_APPROVE)
  @ApiOperation({ summary: 'Reject a WhatsApp template from sending' })
  rejectWhatsAppTemplate(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('templateId', ParseUUIDPipe) templateId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: RejectWhatsAppTemplateDto,
    @Req() req: RequestWithContext,
  ) {
    return this.templatesService.rejectWhatsAppTemplate(
      tenantId,
      templateId,
      actor,
      scope,
      dto.reason,
      extractRequestClientMeta(req),
    );
  }

  // ==================== WEBHOOK ENDPOINTS ====================

  @Get('webhooks')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_READ)
  @ApiOperation({ summary: 'List outgoing webhook endpoints (signing secrets masked)' })
  listWebhooks(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: WorkflowScopeQueryDto,
  ) {
    return this.templatesService.listWebhooks(tenantId, actor, scope, query);
  }

  @Post('webhooks')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WEBHOOK_MANAGE)
  @ApiOperation({ summary: 'Register HMAC-signed webhook endpoint with SSRF protections' })
  createWebhook(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateWebhookEndpointDto,
    @Req() req: RequestWithContext,
  ) {
    return this.templatesService.createWebhook(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get(':workflowId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.WORKFLOW_READ)
  @ApiOperation({ summary: 'Get workflow definition & recent execution runs' })
  getWorkflow(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('workflowId', ParseUUIDPipe) workflowId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return this.engineService.getWorkflow(tenantId, workflowId, actor, scope);
  }
}
