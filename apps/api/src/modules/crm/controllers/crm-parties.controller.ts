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
  AssignPartySegmentsDto,
  CreateCrmPartyDto,
  CreateCrmSegmentDto,
  CrmPartyQueryDto,
  UpdateCrmPartyDto,
} from '../dto/crm-party.dto';
import { ModuleEntitlementGuard } from '../guards/module-entitlement.guard';
import { CrmPartiesService } from '../services/crm-parties.service';
import { extractRequestClientMeta } from '../utils/request-meta';

@ApiTags('CRM Parties & Segmentation')
@ApiBearerAuth()
@UseGuards(ModuleEntitlementGuard)
@RequireModule(BUSINESS_MODULE_KEYS.CRM)
@Controller({ path: 'tenants/:tenantId/crm', version: '1' })
export class CrmPartiesController {
  constructor(private readonly partiesService: CrmPartiesService) {}

  @Get('parties')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_PARTY_READ)
  @ApiOperation({ summary: 'List CRM customers and suppliers within authorized scope' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listParties(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: CrmPartyQueryDto,
  ) {
    return this.partiesService.listParties(tenantId, user, scope, query);
  }

  @Get('parties/:partyId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_PARTY_READ)
  @ApiOperation({ summary: 'Get a single customer or supplier master record' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'partyId', format: 'uuid' })
  findOne(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('partyId', ParseUUIDPipe) partyId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return this.partiesService.findOne(tenantId, partyId, user, scope);
  }

  @Post('parties')
  @RequirePermissions(PERMISSION_KEYS.CRM_PARTY_CREATE)
  @ApiOperation({ summary: 'Create a customer or supplier master record' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createParty(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateCrmPartyDto,
    @Req() req: RequestWithContext,
  ) {
    return this.partiesService.createParty(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Patch('parties/:partyId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_PARTY_UPDATE)
  @ApiOperation({ summary: 'Update a customer or supplier master record' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'partyId', format: 'uuid' })
  updateParty(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('partyId', ParseUUIDPipe) partyId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpdateCrmPartyDto,
    @Req() req: RequestWithContext,
  ) {
    return this.partiesService.updateParty(
      tenantId,
      partyId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Delete('parties/:partyId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_PARTY_DELETE)
  @ApiOperation({ summary: 'Archive (soft-delete) a customer or supplier master record' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'partyId', format: 'uuid' })
  deleteParty(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('partyId', ParseUUIDPipe) partyId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.partiesService.deleteParty(
      tenantId,
      partyId,
      user,
      scope,
      extractRequestClientMeta(req),
    );
  }

  @Get('segments')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_SEGMENT_READ)
  @ApiOperation({ summary: 'List CRM customer segments' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiQuery({ name: 'companyId', required: false, format: 'uuid' })
  listSegments(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query('companyId', new ParseUUIDPipe({ optional: true })) companyId?: string,
  ) {
    return this.partiesService.listSegments(tenantId, user, scope, companyId);
  }

  @Post('segments')
  @RequirePermissions(PERMISSION_KEYS.CRM_SEGMENT_MANAGE)
  @ApiOperation({ summary: 'Create a CRM customer segment' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createSegment(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateCrmSegmentDto,
    @Req() req: RequestWithContext,
  ) {
    return this.partiesService.createSegment(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Put('parties/:partyId/segments')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CRM_SEGMENT_MANAGE)
  @ApiOperation({ summary: 'Assign customer segments to a party record' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'partyId', format: 'uuid' })
  assignSegments(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('partyId', ParseUUIDPipe) partyId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: AssignPartySegmentsDto,
    @Req() req: RequestWithContext,
  ) {
    return this.partiesService.assignSegmentsToParty(
      tenantId,
      partyId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }
}
