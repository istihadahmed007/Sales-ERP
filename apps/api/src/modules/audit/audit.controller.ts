import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { AuditOutcome } from '@prisma/client';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { IsEnum, IsOptional, IsString, IsUUID } from 'class-validator';
import {
  AllowScopedCollection,
  CurrentAuthScope,
} from '../../common/decorators/auth-scope.decorator';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ResolvedAuthorizationScope } from '../../common/decorators/tenant-context.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { AuditService } from './audit.service';

export class AuditQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  action?: string;

  @ApiPropertyOptional({ enum: AuditOutcome })
  @IsOptional()
  @IsEnum(AuditOutcome)
  outcome?: AuditOutcome;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  actorUserId?: string;
}

@ApiTags('Audit Logs')
@ApiBearerAuth()
@Controller({ path: 'tenants/:tenantId/audit-logs', version: '1' })
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.AUDIT_READ)
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiOperation({ summary: 'Query security and organizational audit logs for a tenant' })
  listAuditLogs(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Query() query: AuditQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    const hasTenantWideAudit = scope.tenantPermissions.includes(PERMISSION_KEYS.AUDIT_READ);
    const allowedCompanyIds = hasTenantWideAudit
      ? null
      : Object.entries(scope.companyPermissions)
          .filter(([, perms]) => perms.includes(PERMISSION_KEYS.AUDIT_READ))
          .map(([cid]) => cid);

    return this.auditService.listForTenant(tenantId, user.userId, query, allowedCompanyIds);
  }
}
