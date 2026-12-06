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
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { type AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import {
  RequirePermissions,
  SkipTenantScope,
} from '../../../common/decorators/require-permissions.decorator';
import { type RequestWithContext } from '../../../common/decorators/tenant-context.decorator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { CreateTenantDto, UpdateTenantDto } from '../dto/tenant.dto';
import { TenantsService } from '../services/tenants.service';

@ApiTags('Tenants')
@ApiBearerAuth()
@Controller({ path: 'tenants', version: '1' })
export class TenantsController {
  constructor(private readonly tenantsService: TenantsService) {}

  @Get()
  @SkipTenantScope()
  @ApiOperation({ summary: 'List tenants where the authenticated user holds an active membership' })
  findAll(@CurrentUser() user: AuthenticatedUser, @Query() query: PaginationQueryDto) {
    return this.tenantsService.findAllForUser(user.userId, query);
  }

  @Get(':tenantId')
  @RequirePermissions(PERMISSION_KEYS.TENANT_READ)
  @ApiOperation({ summary: 'Get tenant details with companies and enabled modules' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  findOne(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.tenantsService.findOne(tenantId, user.userId);
  }

  @Post()
  @SkipTenantScope()
  @ApiOperation({ summary: 'Provision a new tenant organization owned by the current user' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateTenantDto,
    @Req() req: RequestWithContext,
  ) {
    return this.tenantsService.create(user, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Patch(':tenantId')
  @RequirePermissions(PERMISSION_KEYS.TENANT_UPDATE)
  @ApiOperation({ summary: 'Update tenant metadata or configuration' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  update(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateTenantDto,
    @Req() req: RequestWithContext,
  ) {
    return this.tenantsService.update(tenantId, user, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Delete(':tenantId')
  @RequirePermissions(PERMISSION_KEYS.TENANT_ARCHIVE)
  @ApiOperation({ summary: 'Soft-archive a tenant organization' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  archive(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.tenantsService.archive(tenantId, user, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }
}
