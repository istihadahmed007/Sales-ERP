import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { MembershipStatus, Prisma } from '@prisma/client';
import { ResolvedAuthorizationScope } from '../decorators/tenant-context.decorator';
import { RbacService } from '../../modules/rbac/services/rbac.service';

export function buildScopedLocationFilter(
  rbacService: RbacService,
  scope: ResolvedAuthorizationScope,
  permissionKey: string,
  requestedCompanyId?: string,
  requestedBranchId?: string,
): { companyId?: string | { in: string[] }; branchId?: string | { in: string[] } } {
  if (requestedCompanyId) {
    if (requestedBranchId) {
      if (
        !rbacService.hasPermissions(scope, [permissionKey], {
          companyId: requestedCompanyId,
          branchId: requestedBranchId,
        })
      ) {
        throw new ForbiddenException('Insufficient permissions for the requested branch');
      }
      return { companyId: requestedCompanyId, branchId: requestedBranchId };
    }

    if (rbacService.hasPermissions(scope, [permissionKey], { companyId: requestedCompanyId })) {
      return { companyId: requestedCompanyId };
    }

    const allowedBranches = Object.entries(scope.branchPermissions)
      .filter(
        ([bid, perms]) =>
          perms.includes(permissionKey) && scope.branchToCompany[bid] === requestedCompanyId,
      )
      .map(([bid]) => bid);

    if (allowedBranches.length === 0) {
      throw new ForbiddenException('Insufficient permissions for the requested company');
    }

    return { companyId: requestedCompanyId, branchId: { in: allowedBranches } };
  }

  if (scope.tenantPermissions.includes(permissionKey)) {
    return requestedBranchId ? { branchId: requestedBranchId } : {};
  }

  const allowedCompanyIds = new Set<string>();
  for (const [cid, perms] of Object.entries(scope.companyPermissions)) {
    if (perms.includes(permissionKey)) {
      allowedCompanyIds.add(cid);
    }
  }

  const allowedBranchIds = new Set<string>();
  for (const [bid, perms] of Object.entries(scope.branchPermissions)) {
    if (perms.includes(permissionKey)) {
      allowedBranchIds.add(bid);
      const cid = scope.branchToCompany[bid];
      if (cid) allowedCompanyIds.add(cid);
    }
  }

  if (requestedBranchId) {
    if (!rbacService.hasPermissions(scope, [permissionKey], { branchId: requestedBranchId })) {
      throw new ForbiddenException('Insufficient permissions for the requested branch');
    }
    return { branchId: requestedBranchId };
  }

  const companyList = Array.from(allowedCompanyIds);
  if (companyList.length === 0) {
    throw new ForbiddenException('Insufficient permissions in this tenant');
  }

  const companyWideSet = new Set(
    Object.entries(scope.companyPermissions)
      .filter(([, perms]) => perms.includes(permissionKey))
      .map(([cid]) => cid),
  );
  const onlyBranchScoped = companyList.every((cid) => !companyWideSet.has(cid));

  if (onlyBranchScoped) {
    return {
      companyId: { in: companyList },
      branchId: { in: Array.from(allowedBranchIds) },
    };
  }

  return { companyId: { in: companyList } };
}

export function buildScopedCompanyFilter(
  rbacService: RbacService,
  scope: ResolvedAuthorizationScope,
  permissionKey: string,
  requestedCompanyId?: string,
): { companyId?: string | { in: string[] } } {
  const full = buildScopedLocationFilter(rbacService, scope, permissionKey, requestedCompanyId);
  return full.companyId ? { companyId: full.companyId } : {};
}

export function assertRecordScopeAccess(
  rbacService: RbacService,
  scope: ResolvedAuthorizationScope,
  permissionKey: string,
  record: { companyId?: string | null; branchId?: string | null },
): void {
  const allowed = rbacService.hasPermissions(scope, [permissionKey], {
    companyId: record.companyId ?? undefined,
    branchId: record.branchId ?? undefined,
  });

  if (!allowed) {
    throw new ForbiddenException('Insufficient permissions for this record scope');
  }
}

export async function assertCompanyAndBranchBelongToTenant(
  tx: Prisma.TransactionClient,
  tenantId: string,
  companyId: string,
  branchId?: string,
): Promise<void> {
  const company = await tx.company.findFirst({
    where: { id: companyId, tenantId, deletedAt: null },
    select: { id: true },
  });
  if (!company) {
    throw new NotFoundException(`Company ${companyId} was not found in tenant ${tenantId}`);
  }

  if (branchId) {
    const branch = await tx.branch.findFirst({
      where: { id: branchId, companyId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!branch) {
      throw new BadRequestException(`Branch ${branchId} does not belong to company ${companyId}`);
    }
  }
}

export async function assertTenantMemberUser(
  tx: Prisma.TransactionClient,
  tenantId: string,
  userId: string,
): Promise<void> {
  const membership = await tx.tenantMembership.findFirst({
    where: {
      tenantId,
      userId,
      status: MembershipStatus.ACTIVE,
    },
    select: { id: true },
  });
  if (!membership) {
    throw new BadRequestException(`User ${userId} is not an active member of this tenant`);
  }
}
