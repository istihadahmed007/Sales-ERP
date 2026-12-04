import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditOutcome, CrmPartyStatus, CrmPartyType, Prisma } from '@prisma/client';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  AssignPartySegmentsDto,
  CreateCrmPartyDto,
  CreateCrmSegmentDto,
  CrmPartyQueryDto,
  UpdateCrmPartyDto,
} from '../dto/crm-party.dto';
import { generateRecordCode, normalizeEmail, normalizePhone } from '../utils/normalization';
import {
  assertCompanyAndBranchBelongToTenant,
  assertRecordScopeAccess,
  assertTenantMemberUser,
  buildScopedLocationFilter,
} from '../utils/scope-helper';

@Injectable()
export class CrmPartiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
  ) {}

  async listParties(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: CrmPartyQueryDto,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.CRM_PARTY_READ,
      query.companyId,
      query.branchId,
    );

    const where: Prisma.CrmPartyWhereInput = {
      tenantId,
      deletedAt: null,
      ...locationFilter,
      ...(query.partyType ? { partyType: query.partyType } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.ownerUserId ? { ownerUserId: query.ownerUserId } : {}),
      ...(query.segmentId ? { segments: { some: { segmentId: query.segmentId } } } : {}),
      ...(query.search
        ? {
            OR: [
              { code: { contains: query.search, mode: 'insensitive' } },
              { name: { contains: query.search, mode: 'insensitive' } },
              { email: { contains: query.search, mode: 'insensitive' } },
              { phone: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.crmParty.findMany({
            where,
            skip,
            take: limit,
            orderBy: { createdAt: 'desc' },
            include: {
              owner: { select: { id: true, displayName: true, email: true } },
              segments: { include: { segment: true } },
              _count: { select: { notes: true, attachments: true, tasks: true } },
            },
          }),
          tx.crmParty.count({ where }),
        ]);

        return {
          items,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
          },
        };
      },
    );
  }

  async findOne(
    tenantId: string,
    partyId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const party = await tx.crmParty.findFirst({
        where: { id: partyId, tenantId, deletedAt: null },
        include: {
          owner: { select: { id: true, displayName: true, email: true } },
          branch: { select: { id: true, code: true, name: true } },
          segments: { include: { segment: true } },
          notes: { orderBy: { createdAt: 'desc' } },
          attachments: {
            select: {
              id: true,
              fileName: true,
              mimeType: true,
              sizeBytes: true,
              checksumSha256: true,
              createdAt: true,
              uploadedByUserId: true,
            },
            orderBy: { createdAt: 'desc' },
          },
          activities: { orderBy: { occurredAt: 'desc' }, take: 50 },
          tasks: { orderBy: { dueAt: 'asc' } },
        },
      });

      if (!party) {
        throw new NotFoundException(`Party ${partyId} was not found`);
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_PARTY_READ, party);
      return party;
    });
  }

  async createParty(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateCrmPartyDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_PARTY_CREATE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    const normalizedEmail = normalizeEmail(dto.email);
    const normalizedPhone = normalizePhone(dto.phone);
    const code = dto.code || generateRecordCode(dto.partyType === CrmPartyType.SUPPLIER ? 'SUP' : 'CUS');

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);

        if (dto.ownerUserId) {
          await assertTenantMemberUser(tx, tenantId, dto.ownerUserId);
        }

        if (normalizedEmail || normalizedPhone) {
          const duplicate = await tx.crmParty.findFirst({
            where: {
              tenantId,
              companyId: dto.companyId,
              deletedAt: null,
              OR: [
                ...(normalizedEmail ? [{ normalizedEmail }] : []),
                ...(normalizedPhone ? [{ normalizedPhone }] : []),
              ],
            },
            select: { id: true, code: true, name: true },
          });
          if (duplicate) {
            throw new ConflictException(
              `Duplicate customer/supplier detected (${duplicate.code}: ${duplicate.name})`,
            );
          }
        }

        const party = await tx.crmParty.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            code,
            partyType: dto.partyType ?? CrmPartyType.CUSTOMER,
            kind: dto.kind ?? 'ORGANIZATION',
            name: dto.name,
            legalName: dto.legalName,
            email: dto.email ?? null,
            normalizedEmail,
            phone: dto.phone ?? null,
            normalizedPhone,
            taxId: dto.taxId,
            website: dto.website,
            industry: dto.industry,
            currency: dto.currency ?? 'USD',
            creditLimit: dto.creditLimit ?? 0,
            paymentTermsDays: dto.paymentTermsDays ?? 0,
            ownerUserId: dto.ownerUserId ?? actor.userId,
            status: dto.status ?? CrmPartyStatus.ACTIVE,
            addressLine1: dto.addressLine1,
            city: dto.city,
            stateProvince: dto.stateProvince,
            postalCode: dto.postalCode,
            countryCode: dto.countryCode ?? 'US',
            tags: dto.tags ?? [],
          },
        });

        if (dto.segmentIds && dto.segmentIds.length > 0) {
          const validSegments = await tx.crmSegment.findMany({
            where: { tenantId, companyId: dto.companyId, id: { in: dto.segmentIds } },
            select: { id: true },
          });
          for (const seg of validSegments) {
            await tx.crmPartySegment.create({
              data: { tenantId, partyId: party.id, segmentId: seg.id },
            });
          }
        }

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'CRM_PARTY_CREATED',
            resourceType: 'crm_party',
            resourceId: party.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { partyType: party.partyType, code: party.code },
          },
          tx,
        );

        return party;
      },
    );
  }

  async updateParty(
    tenantId: string,
    partyId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: UpdateCrmPartyDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const existing = await tx.crmParty.findFirst({
        where: { id: partyId, tenantId, deletedAt: null },
      });
      if (!existing) {
        throw new NotFoundException(`Party ${partyId} was not found`);
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_PARTY_UPDATE, existing);

      if (dto.ownerUserId) {
        await assertTenantMemberUser(tx, tenantId, dto.ownerUserId);
      }

      const updated = await tx.crmParty.update({
        where: { id: partyId },
        data: {
          ...(dto.partyType !== undefined ? { partyType: dto.partyType } : {}),
          ...(dto.kind !== undefined ? { kind: dto.kind } : {}),
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.legalName !== undefined ? { legalName: dto.legalName } : {}),
          ...(dto.email !== undefined
            ? { email: dto.email, normalizedEmail: normalizeEmail(dto.email) }
            : {}),
          ...(dto.phone !== undefined
            ? { phone: dto.phone, normalizedPhone: normalizePhone(dto.phone) }
            : {}),
          ...(dto.taxId !== undefined ? { taxId: dto.taxId } : {}),
          ...(dto.website !== undefined ? { website: dto.website } : {}),
          ...(dto.industry !== undefined ? { industry: dto.industry } : {}),
          ...(dto.currency !== undefined ? { currency: dto.currency } : {}),
          ...(dto.creditLimit !== undefined ? { creditLimit: dto.creditLimit } : {}),
          ...(dto.paymentTermsDays !== undefined ? { paymentTermsDays: dto.paymentTermsDays } : {}),
          ...(dto.ownerUserId !== undefined ? { ownerUserId: dto.ownerUserId } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.addressLine1 !== undefined ? { addressLine1: dto.addressLine1 } : {}),
          ...(dto.city !== undefined ? { city: dto.city } : {}),
          ...(dto.stateProvince !== undefined ? { stateProvince: dto.stateProvince } : {}),
          ...(dto.postalCode !== undefined ? { postalCode: dto.postalCode } : {}),
          ...(dto.countryCode !== undefined ? { countryCode: dto.countryCode } : {}),
          ...(dto.tags !== undefined ? { tags: dto.tags } : {}),
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: existing.companyId,
          branchId: existing.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_PARTY_UPDATED',
          resourceType: 'crm_party',
          resourceId: partyId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return updated;
    });
  }

  async deleteParty(
    tenantId: string,
    partyId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const existing = await tx.crmParty.findFirst({
        where: { id: partyId, tenantId, deletedAt: null },
      });
      if (!existing) {
        throw new NotFoundException(`Party ${partyId} was not found`);
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_PARTY_DELETE, existing);

      await tx.crmParty.update({
        where: { id: partyId },
        data: { status: CrmPartyStatus.INACTIVE, deletedAt: new Date() },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: existing.companyId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_PARTY_ARCHIVED',
          resourceType: 'crm_party',
          resourceId: partyId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return { archived: true, partyId };
    });
  }

  async listSegments(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    companyId?: string,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.CRM_SEGMENT_READ,
      companyId,
    );

    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, (tx) =>
      tx.crmSegment.findMany({
        where: {
          tenantId,
          isActive: true,
          ...(locationFilter.companyId ? { companyId: locationFilter.companyId } : {}),
        },
        include: {
          _count: { select: { parties: true } },
        },
        orderBy: { name: 'asc' },
      }),
    );
  }

  async createSegment(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateCrmSegmentDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_SEGMENT_MANAGE, {
      companyId: dto.companyId,
    });

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId);

        const segment = await tx.crmSegment.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            key: dto.key,
            name: dto.name,
            description: dto.description,
            color: dto.color ?? '#0f766e',
            isDynamic: dto.isDynamic ?? false,
            criteria: (dto.criteria ?? {}) as Prisma.InputJsonValue,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'CRM_SEGMENT_CREATED',
            resourceType: 'crm_segment',
            resourceId: segment.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        return segment;
      },
    );
  }

  async assignSegmentsToParty(
    tenantId: string,
    partyId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: AssignPartySegmentsDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const party = await tx.crmParty.findFirst({
        where: { id: partyId, tenantId, deletedAt: null },
      });
      if (!party) {
        throw new NotFoundException(`Party ${partyId} not found`);
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_SEGMENT_MANAGE, party);

      const validSegments = await tx.crmSegment.findMany({
        where: { tenantId, companyId: party.companyId, id: { in: dto.segmentIds } },
        select: { id: true },
      });

      await tx.crmPartySegment.deleteMany({
        where: { tenantId, partyId },
      });

      for (const seg of validSegments) {
        await tx.crmPartySegment.create({
          data: { tenantId, partyId, segmentId: seg.id },
        });
      }

      await this.auditService.record(
        {
          tenantId,
          companyId: party.companyId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_PARTY_SEGMENTS_UPDATED',
          resourceType: 'crm_party',
          resourceId: partyId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { segmentIds: validSegments.map((s) => s.id) },
        },
        tx,
      );

      return tx.crmPartySegment.findMany({
        where: { tenantId, partyId },
        include: { segment: true },
      });
    });
  }
}
