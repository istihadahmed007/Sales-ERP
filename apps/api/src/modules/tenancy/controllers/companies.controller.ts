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
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { PERMISSION_KEYS } from '@salesflow/shared';
import {
  AllowScopedCollection,
  CurrentAuthScope,
} from '../../../common/decorators/auth-scope.decorator';
import { type AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import {
  type RequestWithContext,
  type ResolvedAuthorizationScope,
} from '../../../common/decorators/tenant-context.decorator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { CreateCompanyDto, UpdateCompanyDto } from '../dto/company.dto';
import { CompaniesService } from '../services/companies.service';

@ApiTags('Companies')
@ApiBearerAuth()
@Controller({ path: 'tenants/:tenantId/companies', version: '1' })
export class CompaniesController {
  constructor(private readonly companiesService: CompaniesService) {}

  @Get()
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.COMPANY_READ)
  @ApiOperation({ summary: 'List authorized companies belonging to a tenant' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  findAll(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: PaginationQueryDto,
  ) {
    return this.companiesService.findAllByTenant(tenantId, user.userId, scope, query);
  }

  @Get(':companyId')
  @RequirePermissions(PERMISSION_KEYS.COMPANY_READ)
  @ApiOperation({ summary: 'Get a single company within a tenant' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'companyId', format: 'uuid' })
  findOne(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.companiesService.findOne(tenantId, companyId, user.userId);
  }

  @Post()
  @RequirePermissions(PERMISSION_KEYS.COMPANY_CREATE)
  @ApiOperation({ summary: 'Create a company under a tenant' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  create(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateCompanyDto,
    @Req() req: RequestWithContext,
  ) {
    return this.companiesService.create(tenantId, user, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Patch(':companyId')
  @RequirePermissions(PERMISSION_KEYS.COMPANY_UPDATE)
  @ApiOperation({ summary: 'Update a company within a tenant' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'companyId', format: 'uuid' })
  update(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateCompanyDto,
    @Req() req: RequestWithContext,
  ) {
    return this.companiesService.update(tenantId, companyId, user, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }
}
