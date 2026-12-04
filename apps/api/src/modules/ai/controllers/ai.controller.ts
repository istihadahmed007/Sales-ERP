import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { BUSINESS_MODULE_KEYS, PERMISSION_KEYS } from '@salesflow/shared';
import {
  AllowScopedCollection,
  CurrentAuthScope,
} from '../../../common/decorators/auth-scope.decorator';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../common/decorators/current-user.decorator';
import { RequireModule } from '../../../common/decorators/require-module.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import {
  RequestWithContext,
  ResolvedAuthorizationScope,
} from '../../../common/decorators/tenant-context.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { extractRequestClientMeta } from '../../../common/utils/request-meta';
import {
  AiScopeQueryDto,
  AskAiCopilotDto,
  CreateAiPromptTemplateDto,
  CreateAiProposalDto,
  DecideAiProposalDto,
  RunAiToolDto,
  UpsertAiUsagePolicyDto,
} from '../dto/ai.dto';
import { AiCopilotService } from '../services/ai-copilot.service';
import { AiGovernanceService } from '../services/ai-governance.service';

@ApiTags('ai-copilot')
@ApiBearerAuth()
@UseGuards(ModuleEntitlementGuard)
@RequireModule(BUSINESS_MODULE_KEYS.AI_COPILOT)
@AllowScopedCollection()
@Controller('tenants/:tenantId/ai')
export class AiController {
  constructor(
    private readonly copilotService: AiCopilotService,
    private readonly governanceService: AiGovernanceService,
  ) {}

  @Post('ask')
  @RequirePermissions(PERMISSION_KEYS.AI_COPILOT_ASK)
  askCopilot(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: AskAiCopilotDto,
    @Req() req: RequestWithContext,
  ) {
    return this.copilotService.ask(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('tools')
  @RequirePermissions(PERMISSION_KEYS.AI_TOOL_READ)
  listTools(@CurrentAuthScope() scope: ResolvedAuthorizationScope) {
    return this.copilotService.listTools(scope);
  }

  @Post('tools/run')
  @RequirePermissions(PERMISSION_KEYS.AI_TOOL_READ)
  runApprovedTool(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: RunAiToolDto,
    @Req() req: RequestWithContext,
  ) {
    return this.copilotService.runApprovedTool(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('interactions')
  @RequirePermissions(PERMISSION_KEYS.AI_COPILOT_ASK)
  listInteractions(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AiScopeQueryDto,
  ) {
    return this.governanceService.listInteractions(tenantId, actor, scope, query);
  }

  @Get('prompts')
  @RequirePermissions(PERMISSION_KEYS.AI_COPILOT_ASK)
  listPrompts(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AiScopeQueryDto,
  ) {
    return this.governanceService.listPrompts(tenantId, actor, scope, query);
  }

  @Post('prompts')
  @RequirePermissions(PERMISSION_KEYS.AI_PROMPT_MANAGE)
  createPromptVersion(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateAiPromptTemplateDto,
    @Req() req: RequestWithContext,
  ) {
    return this.governanceService.createPromptVersion(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('prompts/:promptId/activate')
  @RequirePermissions(PERMISSION_KEYS.AI_PROMPT_MANAGE)
  activatePromptVersion(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('promptId', ParseUUIDPipe) promptId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.governanceService.activatePromptVersion(
      tenantId,
      actor,
      scope,
      promptId,
      extractRequestClientMeta(req),
    );
  }

  @Get('usage-policy/:companyId')
  @RequirePermissions(PERMISSION_KEYS.AI_COPILOT_ASK)
  getUsagePolicy(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return this.governanceService.getUsagePolicy(tenantId, actor, scope, companyId);
  }

  @Put('usage-policy')
  @RequirePermissions(PERMISSION_KEYS.AI_USAGE_MANAGE)
  updateUsagePolicy(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpsertAiUsagePolicyDto,
    @Req() req: RequestWithContext,
  ) {
    return this.governanceService.updateUsagePolicy(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('proposals')
  @RequirePermissions(PERMISSION_KEYS.AI_COPILOT_ASK)
  listProposals(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AiScopeQueryDto,
  ) {
    return this.governanceService.listProposals(tenantId, actor, scope, query);
  }

  @Post('proposals')
  @RequirePermissions(PERMISSION_KEYS.AI_PROPOSAL_CREATE)
  createProposal(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateAiProposalDto,
    @Req() req: RequestWithContext,
  ) {
    return this.governanceService.createProposal(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('proposals/:proposalId/decide')
  @RequirePermissions(PERMISSION_KEYS.AI_PROPOSAL_APPROVE)
  decideProposal(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('proposalId', ParseUUIDPipe) proposalId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: DecideAiProposalDto,
    @Req() req: RequestWithContext,
  ) {
    return this.governanceService.decideProposal(
      tenantId,
      actor,
      scope,
      proposalId,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('proposals/:proposalId/execute')
  @RequirePermissions(PERMISSION_KEYS.AI_PROPOSAL_EXECUTE)
  executeProposal(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('proposalId', ParseUUIDPipe) proposalId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.governanceService.executeProposal(
      tenantId,
      actor,
      scope,
      proposalId,
      extractRequestClientMeta(req),
    );
  }

  @Get('monitoring')
  @RequirePermissions(PERMISSION_KEYS.AI_MONITORING_READ)
  getMonitoringSummary(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AiScopeQueryDto,
  ) {
    return this.governanceService.getMonitoringSummary(tenantId, actor, scope, query);
  }
}
