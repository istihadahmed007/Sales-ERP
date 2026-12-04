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
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import {
  RequestWithContext,
  ResolvedAuthorizationScope,
} from '../../../common/decorators/tenant-context.decorator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { CreateBranchDto, UpdateBranchDto } from '../dto/branch.dto';
import { BranchesService } from '../services/branches.service';

@ApiTags('Branches')
@ApiBearerAuth()
@Controller({ path: 'tenants/:tenantId/companies/:companyId/branches', version: '1' })
export class BranchesController {
  constructor(private readonly branchesService: BranchesService) {}

  @Get()
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.BRANCH_READ)
  @ApiOperation({ summary: 'List authorized branches for a company' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'companyId', format: 'uuid' })
  findAll(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: PaginationQueryDto,
  ) {
    return this.branchesService.findAllByCompany(tenantId, companyId, user.userId, scope, query);
  }

  @Get(':branchId')
  @RequirePermissions(PERMISSION_KEYS.BRANCH_READ)
  @ApiOperation({ summary: 'Get branch details' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'companyId', format: 'uuid' })
  @ApiParam({ name: 'branchId', format: 'uuid' })
  findOne(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.branchesService.findOne(tenantId, companyId, branchId, user.userId);
  }

  @Post()
  @RequirePermissions(PERMISSION_KEYS.BRANCH_CREATE)
  @ApiOperation({ summary: 'Create a branch under a company' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'companyId', format: 'uuid' })
  create(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateBranchDto,
    @Req() req: RequestWithContext,
  ) {
    return this.branchesService.create(tenantId, companyId, user, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }

  @Patch(':branchId')
  @RequirePermissions(PERMISSION_KEYS.BRANCH_UPDATE)
  @ApiOperation({ summary: 'Update branch metadata or operational status' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'companyId', format: 'uuid' })
  @ApiParam({ name: 'branchId', format: 'uuid' })
  update(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateBranchDto,
    @Req() req: RequestWithContext,
  ) {
    return this.branchesService.update(tenantId, companyId, branchId, user, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.correlationId,
    });
  }
}
