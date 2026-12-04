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
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { BUSINESS_MODULE_KEYS, PERMISSION_KEYS } from '@salesflow/shared';
import { Response } from 'express';
import {
  AllowScopedCollection,
  CurrentAuthScope,
} from '../../../common/decorators/auth-scope.decorator';
import { BypassEnvelope } from '../../../common/decorators/bypass-envelope.decorator';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import {
  RequestWithContext,
  ResolvedAuthorizationScope,
} from '../../../common/decorators/tenant-context.decorator';
import { RequireModule } from '../decorators/require-module.decorator';
import {
  CreateCrmActivityDto,
  CreateCrmAttachmentDto,
  CreateCrmNoteDto,
  CreateCrmTaskDto,
  CrmActivityQueryDto,
  CrmTaskQueryDto,
  UpdateCrmTaskDto,
} from '../dto/crm-engagement.dto';
import { ModuleEntitlementGuard } from '../guards/module-entitlement.guard';
import { CrmEngagementService } from '../services/crm-engagement.service';
import { extractRequestClientMeta } from '../utils/request-meta';

@ApiTags('CRM Activities, Tasks, Notes & Attachments')
@ApiBearerAuth()
@UseGuards(ModuleEntitlementGuard)
@RequireModule(BUSINESS_MODULE_KEYS.CRM)
@Controller({ path: 'tenants/:tenantId/crm', version: '1' })
export class CrmEngagementController {
  constructor(private readonly engagementService: CrmEngagementService) {}

  @Get('activities')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_ACTIVITY_READ)
  @ApiOperation({ summary: 'List CRM calls, meetings, notes, and system activity history' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listActivities(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: CrmActivityQueryDto,
  ) {
    return this.engagementService.listActivities(tenantId, user, scope, query);
  }

  @Post('activities')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_ACTIVITY_CREATE)
  @ApiOperation({ summary: 'Record a call, meeting, email, or activity log on a lead or party' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createActivity(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateCrmActivityDto,
    @Req() req: RequestWithContext,
  ) {
    return this.engagementService.createActivity(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('tasks')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_TASK_READ)
  @ApiOperation({ summary: 'List CRM follow-ups and tasks within authorized scope' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listTasks(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: CrmTaskQueryDto,
  ) {
    return this.engagementService.listTasks(tenantId, user, scope, query);
  }

  @Post('tasks')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_TASK_CREATE)
  @ApiOperation({ summary: 'Schedule a CRM follow-up or task' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createTask(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateCrmTaskDto,
    @Req() req: RequestWithContext,
  ) {
    return this.engagementService.createTask(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Patch('tasks/:taskId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_TASK_UPDATE)
  @ApiOperation({ summary: 'Update a CRM task or follow-up' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'taskId', format: 'uuid' })
  updateTask(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpdateCrmTaskDto,
    @Req() req: RequestWithContext,
  ) {
    return this.engagementService.updateTask(
      tenantId,
      user,
      scope,
      taskId,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('tasks/:taskId/complete')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_TASK_UPDATE)
  @ApiOperation({ summary: 'Mark a CRM follow-up or task as completed' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'taskId', format: 'uuid' })
  completeTask(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.engagementService.completeTask(
      tenantId,
      user,
      scope,
      taskId,
      extractRequestClientMeta(req),
    );
  }

  @Delete('tasks/:taskId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_TASK_DELETE)
  @ApiOperation({ summary: 'Delete a CRM task' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'taskId', format: 'uuid' })
  deleteTask(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.engagementService.deleteTask(
      tenantId,
      user,
      scope,
      taskId,
      extractRequestClientMeta(req),
    );
  }

  @Get('notes')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_ACTIVITY_READ)
  @ApiOperation({ summary: 'List CRM notes for a company, lead, or customer/supplier' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiQuery({ name: 'companyId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'leadId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'partyId', required: false, format: 'uuid' })
  listNotes(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query('companyId', new ParseUUIDPipe({ optional: true })) companyId?: string,
    @Query('leadId', new ParseUUIDPipe({ optional: true })) leadId?: string,
    @Query('partyId', new ParseUUIDPipe({ optional: true })) partyId?: string,
  ) {
    return this.engagementService.listNotes(tenantId, user, scope, { companyId, leadId, partyId });
  }

  @Post('notes')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_ACTIVITY_CREATE)
  @ApiOperation({ summary: 'Add a note to a lead or customer/supplier record' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createNote(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateCrmNoteDto,
    @Req() req: RequestWithContext,
  ) {
    return this.engagementService.createNote(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Delete('notes/:noteId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_ACTIVITY_CREATE)
  @ApiOperation({ summary: 'Delete a CRM note' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'noteId', format: 'uuid' })
  deleteNote(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.engagementService.deleteNote(
      tenantId,
      user,
      scope,
      noteId,
      extractRequestClientMeta(req),
    );
  }

  @Post('attachments')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_ACTIVITY_CREATE)
  @ApiOperation({ summary: 'Upload an attachment (max 5 MB) to a lead or party record' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createAttachment(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateCrmAttachmentDto,
    @Req() req: RequestWithContext,
  ) {
    return this.engagementService.createAttachment(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('attachments/:attachmentId/download')
  @AllowScopedCollection()
  @BypassEnvelope()
  @RequirePermissions(PERMISSION_KEYS.CRM_ACTIVITY_READ)
  @ApiOperation({ summary: 'Download an uploaded CRM attachment binary' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'attachmentId', format: 'uuid' })
  async downloadAttachment(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Res() res: Response,
  ) {
    const attachment = await this.engagementService.getAttachmentForDownload(
      tenantId,
      user,
      scope,
      attachmentId,
    );

    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${attachment.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(Buffer.from(attachment.contentBytes));
  }

  @Delete('attachments/:attachmentId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_ACTIVITY_CREATE)
  @ApiOperation({ summary: 'Delete a CRM attachment' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'attachmentId', format: 'uuid' })
  deleteAttachment(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.engagementService.deleteAttachment(
      tenantId,
      user,
      scope,
      attachmentId,
      extractRequestClientMeta(req),
    );
  }
}
