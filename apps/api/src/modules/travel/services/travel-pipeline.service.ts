import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditOutcome,
  CrmLeadStatus,
  NotificationCategory,
  Prisma,
  TravelBookingStatus,
  TravelInquiryStatus,
  TravelQuotationStatus,
} from '@prisma/client';
import { BUSINESS_MODULE_KEYS, DOMAIN_EVENT_NAMES, PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { assertCompanyModuleActiveInTx } from '../../../common/guards/module-entitlement.guard';
import {
  assertCompanyAndBranchBelongToTenant,
  assertRecordScopeAccess,
  buildScopedLocationFilter,
} from '../../../common/utils/scope-helper';
import {
  buildPaginatedResponse,
  resolvePaginationParams,
} from '../../../common/utils/pagination';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { roundMoney } from '../../accounting/utils/accounting-math';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { CrmDefaultsService } from '../../crm/services/crm-defaults.service';
import { generateRecordCode, normalizeEmail, normalizePhone } from '../../crm/utils/normalization';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  CreateTravelInquiryDto,
  CreateTravelPackageDto,
  CreateTravelQuotationDto,
  TravelScopeQueryDto,
  UpdateTravelInquiryStatusDto,
} from '../dto/travel.dto';

@Injectable()
export class TravelPipelineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
    private readonly domainEventsService: DomainEventsService,
    private readonly notificationsService: NotificationsService,
    private readonly crmDefaultsService: CrmDefaultsService,
  ) {}

  private async dispatchAll(
    events: Array<{
      id: string;
      tenantId: string;
      companyId: string;
      branchId?: string | null;
      eventName: string;
      aggregateType: string;
      aggregateId: string;
    }>,
  ) {
    for (const evt of events) {
      await this.domainEventsService.dispatchCommittedEvent(evt);
    }
  }

  // ==================== INQUIRIES (SYNCED WITH CRM) ====================

  async listInquiries(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: TravelScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.TRAVEL_INQUIRY_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.TravelInquiryWhereInput = {
      tenantId,
      ...locationFilter,
      ...(query.status ? { status: query.status as TravelInquiryStatus } : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.travelInquiry.findMany({
            where,
            skip,
            take: limit,
            include: {
              customer: { select: { id: true, code: true, name: true, email: true } },
              crmLead: { select: { id: true, code: true, status: true, title: true } },
              assignedAgent: { select: { id: true, displayName: true, email: true } },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.travelInquiry.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async createInquiry(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateTravelInquiryDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_INQUIRY_MANAGE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    const res = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyModuleActiveInTx(
          tx,
          tenantId,
          dto.companyId,
          BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
        );
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);

        if (dto.customerId) {
          const cust = await tx.crmParty.findFirst({
            where: { id: dto.customerId, companyId: dto.companyId, tenantId, deletedAt: null },
          });
          if (!cust) throw new NotFoundException('Travel customer not found in company');
        }

        let crmLeadId: string | null = null;
        if (dto.syncCrmLead !== false) {
          const { defaultPipeline } = await this.crmDefaultsService.ensureTenantDefaults(tx, tenantId);
          const openStage = defaultPipeline.stages[0];
          const travelSource = await tx.crmLeadSource.findFirst({
            where: { tenantId, key: { in: ['TRAVEL_OTA', 'WEBSITE_FORM'] } },
          });
          if (openStage) {
            const lead = await tx.crmLead.create({
              data: {
                tenantId,
                companyId: dto.companyId,
                branchId: dto.branchId ?? null,
                code: generateRecordCode('TRVL'),
                title: `Travel: ${dto.destination.trim()} — ${dto.customerName.trim()}`,
                fullName: dto.customerName.trim(),
                email: dto.customerEmail?.trim() ?? null,
                normalizedEmail: dto.customerEmail ? normalizeEmail(dto.customerEmail) : null,
                phone: dto.customerPhone?.trim() ?? null,
                normalizedPhone: dto.customerPhone ? normalizePhone(dto.customerPhone) : null,
                sourceId: travelSource?.id ?? null,
                pipelineId: defaultPipeline.id,
                stageId: openStage.id,
                ownerUserId: dto.assignedAgentUserId ?? actor.userId,
                status: CrmLeadStatus.NEW,
                expectedValue: dto.estimatedBudget ?? 0,
                currency: dto.currency ?? 'USD',
              },
            });
            crmLeadId = lead.id;
            if (dto.notes?.trim()) {
              await tx.crmNote.create({
                data: {
                  tenantId,
                  companyId: dto.companyId,
                  leadId: lead.id,
                  authorUserId: actor.userId,
                  content: dto.notes.trim(),
                },
              });
            }
          }
        }

        const inquiryNumber = generateRecordCode('TINQ');
        const inquiry = await tx.travelInquiry.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            customerId: dto.customerId ?? null,
            crmLeadId,
            assignedAgentUserId: dto.assignedAgentUserId ?? actor.userId,
            createdByUserId: actor.userId,
            inquiryNumber,
            status: TravelInquiryStatus.NEW,
            customerName: dto.customerName.trim(),
            customerEmail: dto.customerEmail?.trim() ?? null,
            customerPhone: dto.customerPhone?.trim() ?? null,
            destination: dto.destination.trim(),
            departureDate: dto.departureDate ? new Date(dto.departureDate) : null,
            returnDate: dto.returnDate ? new Date(dto.returnDate) : null,
            adultsCount: dto.adultsCount ?? 1,
            childrenCount: dto.childrenCount ?? 0,
            estimatedBudget: dto.estimatedBudget ?? null,
            currency: dto.currency ?? 'USD',
            notes: dto.notes?.trim() ?? null,
          },
          include: {
            customer: { select: { id: true, code: true, name: true } },
            crmLead: { select: { id: true, code: true, title: true } },
            assignedAgent: { select: { id: true, displayName: true, email: true } },
          },
        });

        const evt = await this.domainEventsService.recordInTransaction(tx, {
          tenantId,
          companyId: dto.companyId,
          branchId: dto.branchId ?? null,
          aggregateType: 'TRAVEL_INQUIRY',
          aggregateId: inquiry.id,
          eventName: DOMAIN_EVENT_NAMES.TRAVEL_INQUIRY_CREATED,
          correlationId: meta.requestId,
          idempotencyKey: `EVT:TINQ:${inquiry.id}`,
          payload: {
            inquiryId: inquiry.id,
            inquiryNumber,
            destination: inquiry.destination,
            crmLeadId,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'TRAVEL_INQUIRY_CREATED',
            resourceType: 'travel_inquiry',
            resourceId: inquiry.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { inquiryNumber, destination: inquiry.destination, crmLeadId },
          },
          tx,
        );

        return { inquiry, events: [evt] };
      },
    );

    await this.dispatchAll(res.events);
    return res.inquiry;
  }

  async updateInquiryStatus(
    tenantId: string,
    inquiryId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: UpdateTravelInquiryStatusDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const inquiry = await tx.travelInquiry.findFirst({ where: { id: inquiryId, tenantId } });
      if (!inquiry) throw new NotFoundException('Travel inquiry not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        inquiry.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_INQUIRY_MANAGE, {
        companyId: inquiry.companyId,
        branchId: inquiry.branchId,
      });

      const updated = await tx.travelInquiry.update({
        where: { id: inquiry.id },
        data: {
          status: dto.status,
          ...(dto.customerId ? { customerId: dto.customerId } : {}),
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          crmLead: { select: { id: true, code: true, title: true } },
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: inquiry.companyId,
          branchId: inquiry.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TRAVEL_INQUIRY_UPDATED',
          resourceType: 'travel_inquiry',
          resourceId: inquiry.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { status: dto.status },
        },
        tx,
      );

      return updated;
    });
  }

  // ==================== TOUR PACKAGES ====================

  async listPackages(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: TravelScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.TRAVEL_PACKAGE_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.travelPackage.findMany({
          where: {
            tenantId,
            ...(locationFilter.companyId ? { companyId: locationFilter.companyId } : {}),
          },
          orderBy: { createdAt: 'desc' },
        }),
    );
  }

  async createPackage(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateTravelPackageDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_PACKAGE_MANAGE, {
      companyId: dto.companyId,
    });

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyModuleActiveInTx(
          tx,
          tenantId,
          dto.companyId,
          BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
        );
        const code = dto.code.trim().toUpperCase();
        const dup = await tx.travelPackage.findUnique({
          where: { companyId_code: { companyId: dto.companyId, code } },
        });
        if (dup) throw new ConflictException(`Travel package code '${code}' already exists`);

        const pkg = await tx.travelPackage.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            code,
            name: dto.name.trim(),
            category: dto.category ?? 'LEISURE',
            destination: dto.destination.trim(),
            durationDays: dto.durationDays ?? 5,
            currency: dto.currency ?? 'USD',
            basePrice: dto.basePrice,
            estimatedCost: dto.estimatedCost ?? 0,
            inclusionsJson: dto.inclusionsJson ?? [],
            itineraryTemplateJson: dto.itineraryTemplateJson ?? [],
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'TRAVEL_PACKAGE_CREATED',
            resourceType: 'travel_package',
            resourceId: pkg.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { code, basePrice: dto.basePrice },
          },
          tx,
        );

        return pkg;
      },
    );
  }

  // ==================== TRAVEL QUOTATIONS ====================

  async listQuotations(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: TravelScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.TRAVEL_BOOKING_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.TravelQuotationWhereInput = {
      tenantId,
      ...locationFilter,
      ...(query.status ? { status: query.status as TravelQuotationStatus } : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.travelQuotation.findMany({
            where,
            skip,
            take: limit,
            include: {
              customer: { select: { id: true, code: true, name: true, email: true } },
              package: { select: { id: true, code: true, name: true } },
              inquiry: { select: { id: true, inquiryNumber: true } },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.travelQuotation.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async createQuotation(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateTravelQuotationDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_QUOTE_MANAGE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyModuleActiveInTx(
          tx,
          tenantId,
          dto.companyId,
          BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
        );
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);

        const customer = await tx.crmParty.findFirst({
          where: { id: dto.customerId, companyId: dto.companyId, tenantId, deletedAt: null },
        });
        if (!customer) throw new NotFoundException('Travel customer not found in company');

        const pkg = dto.packageId
          ? await tx.travelPackage.findFirst({ where: { id: dto.packageId, companyId: dto.companyId } })
          : null;
        if (dto.packageId && !pkg) throw new NotFoundException('Travel package not found');

        const taxAmount = roundMoney(dto.taxAmount ?? 0);
        const totalAmount = roundMoney(dto.sellingPrice + taxAmount);
        const quotationNumber = generateRecordCode('TRQT');

        const quotation = await tx.travelQuotation.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            inquiryId: dto.inquiryId ?? null,
            packageId: pkg?.id ?? null,
            customerId: customer.id,
            createdByUserId: actor.userId,
            quotationNumber,
            revisionNumber: 1,
            status: TravelQuotationStatus.DRAFT,
            destination: dto.destination.trim(),
            departureDate: dto.departureDate ? new Date(dto.departureDate) : null,
            returnDate: dto.returnDate ? new Date(dto.returnDate) : null,
            travelerCount: dto.travelerCount ?? 1,
            currency: dto.currency ?? pkg?.currency ?? 'USD',
            sellingPrice: dto.sellingPrice,
            estimatedCost: dto.estimatedCost ?? Number(pkg?.estimatedCost ?? 0),
            taxAmount,
            totalAmount,
            validUntil: dto.validUntil ? new Date(dto.validUntil) : null,
            notes: dto.notes?.trim() ?? null,
          },
          include: {
            customer: { select: { id: true, code: true, name: true } },
            package: { select: { id: true, code: true, name: true } },
          },
        });

        if (dto.inquiryId) {
          await tx.travelInquiry.update({
            where: { id: dto.inquiryId },
            data: { status: TravelInquiryStatus.QUOTED, customerId: customer.id },
          });
        }

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'TRAVEL_QUOTATION_CREATED',
            resourceType: 'travel_quotation',
            resourceId: quotation.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { quotationNumber, totalAmount },
          },
          tx,
        );

        return quotation;
      },
    );
  }

  async reviseQuotation(
    tenantId: string,
    quotationId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: Partial<CreateTravelQuotationDto>,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const prior = await tx.travelQuotation.findFirst({ where: { id: quotationId, tenantId } });
      if (!prior) throw new NotFoundException('Travel quotation not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        prior.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_QUOTE_MANAGE, {
        companyId: prior.companyId,
        branchId: prior.branchId,
      });

      const sellingPrice = dto.sellingPrice ?? Number(prior.sellingPrice);
      const taxAmount = roundMoney(dto.taxAmount ?? Number(prior.taxAmount));
      const totalAmount = roundMoney(sellingPrice + taxAmount);

      await tx.travelQuotation.update({
        where: { id: prior.id },
        data: { status: TravelQuotationStatus.SUPERSEDED },
      });

      const revised = await tx.travelQuotation.create({
        data: {
          tenantId,
          companyId: prior.companyId,
          branchId: prior.branchId,
          inquiryId: prior.inquiryId,
          packageId: prior.packageId,
          customerId: prior.customerId,
          createdByUserId: actor.userId,
          quotationNumber: prior.quotationNumber,
          revisionNumber: prior.revisionNumber + 1,
          status: TravelQuotationStatus.DRAFT,
          destination: dto.destination?.trim() ?? prior.destination,
          departureDate: dto.departureDate ? new Date(dto.departureDate) : prior.departureDate,
          returnDate: dto.returnDate ? new Date(dto.returnDate) : prior.returnDate,
          travelerCount: dto.travelerCount ?? prior.travelerCount,
          currency: dto.currency ?? prior.currency,
          sellingPrice,
          estimatedCost: dto.estimatedCost ?? Number(prior.estimatedCost),
          taxAmount,
          totalAmount,
          notes: dto.notes?.trim() ?? prior.notes,
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          package: { select: { id: true, code: true, name: true } },
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: prior.companyId,
          branchId: prior.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TRAVEL_QUOTATION_REVISED',
          resourceType: 'travel_quotation',
          resourceId: revised.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { quotationNumber: revised.quotationNumber, revisionNumber: revised.revisionNumber },
        },
        tx,
      );

      return revised;
    });
  }

  async approveQuotation(
    tenantId: string,
    quotationId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    meta: RequestClientMeta,
  ) {
    const res = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const quote = await tx.travelQuotation.findFirst({ where: { id: quotationId, tenantId } });
      if (!quote) throw new NotFoundException('Travel quotation not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        quote.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_QUOTE_MANAGE, {
        companyId: quote.companyId,
        branchId: quote.branchId,
      });

      if (quote.status !== TravelQuotationStatus.DRAFT) {
        throw new BadRequestException(`Cannot approve quotation in status '${quote.status}'`);
      }

      const approved = await tx.travelQuotation.update({
        where: { id: quote.id },
        data: {
          status: TravelQuotationStatus.APPROVED,
          approvedByUserId: actor.userId,
          approvedAt: new Date(),
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          package: { select: { id: true, code: true, name: true } },
        },
      });

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId,
        companyId: quote.companyId,
        branchId: quote.branchId,
        aggregateType: 'TRAVEL_QUOTATION',
        aggregateId: quote.id,
        eventName: DOMAIN_EVENT_NAMES.TRAVEL_QUOTATION_APPROVED,
        correlationId: meta.requestId,
        idempotencyKey: `EVT:TQT-APP:${quote.id}`,
        payload: {
          quotationId: quote.id,
          quotationNumber: quote.quotationNumber,
          totalAmount: Number(quote.totalAmount),
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: quote.companyId,
          branchId: quote.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TRAVEL_QUOTATION_APPROVED',
          resourceType: 'travel_quotation',
          resourceId: quote.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return { quotation: approved, events: [evt] };
    });

    await this.dispatchAll(res.events);
    return res.quotation;
  }

  async convertQuotationToBooking(
    tenantId: string,
    quotationId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const quote = await tx.travelQuotation.findFirst({
        where: { id: quotationId, tenantId },
        include: { package: true },
      });
      if (!quote) throw new NotFoundException('Travel quotation not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        quote.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE, {
        companyId: quote.companyId,
        branchId: quote.branchId,
      });

      if (quote.status !== TravelQuotationStatus.APPROVED) {
        throw new BadRequestException('Travel quotation must be APPROVED before converting to a booking');
      }

      const bookingNumber = generateRecordCode('TRBK');
      const totalSelling = Number(quote.totalAmount);
      const booking = await tx.travelBooking.create({
        data: {
          tenantId,
          companyId: quote.companyId,
          branchId: quote.branchId,
          inquiryId: quote.inquiryId,
          packageId: quote.packageId,
          quotationId: quote.id,
          customerId: quote.customerId,
          agentUserId: actor.userId,
          createdByUserId: actor.userId,
          bookingNumber,
          status: TravelBookingStatus.DRAFT,
          destination: quote.destination,
          departureDate: quote.departureDate,
          returnDate: quote.returnDate,
          currency: quote.currency,
          totalSellingAmount: totalSelling,
          taxAmount: Number(quote.taxAmount),
          totalSupplierCost: 0,
          grossMarginAmount: totalSelling,
          paidAmount: 0,
          balanceDue: totalSelling,
          notes: quote.notes,
        },
      });

      const templateItems = Array.isArray(quote.package?.itineraryTemplateJson)
        ? (quote.package!.itineraryTemplateJson as Array<{
            dayNumber?: number;
            title?: string;
            location?: string;
            activityTime?: string;
            description?: string;
          }>)
        : [];
      for (let i = 0; i < templateItems.length; i++) {
        const tItem = templateItems[i]!;
        if (tItem.title) {
          await tx.travelItineraryItem.create({
            data: {
              companyId: quote.companyId,
              bookingId: booking.id,
              dayNumber: tItem.dayNumber ?? i + 1,
              itemOrder: i + 1,
              title: tItem.title,
              location: tItem.location ?? null,
              activityTime: tItem.activityTime ?? null,
              description: tItem.description ?? null,
            },
          });
        }
      }

      await tx.travelQuotation.update({
        where: { id: quote.id },
        data: { status: TravelQuotationStatus.CONVERTED },
      });

      if (quote.inquiryId) {
        await tx.travelInquiry.update({
          where: { id: quote.inquiryId },
          data: { status: TravelInquiryStatus.BOOKED },
        });
      }

      await this.notificationsService.emitInTx(tx, {
        tenantId,
        companyId: quote.companyId,
        branchId: quote.branchId,
        recipientUserId: actor.userId,
        category: NotificationCategory.SALES,
        eventType: 'TRAVEL_BOOKING_CREATED',
        title: `Travel booking ${bookingNumber} drafted from quote ${quote.quotationNumber}`,
        message: `Destination: ${booking.destination}, Selling: ${booking.currency} ${totalSelling.toFixed(2)}.`,
        resourceType: 'travel_booking',
        resourceId: booking.id,
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: quote.companyId,
          branchId: quote.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TRAVEL_BOOKING_CONVERTED_FROM_QUOTE',
          resourceType: 'travel_booking',
          resourceId: booking.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { bookingNumber, quotationId: quote.id },
        },
        tx,
      );

      return tx.travelBooking.findUnique({
        where: { id: booking.id },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          itineraryItems: { orderBy: [{ dayNumber: 'asc' }, { itemOrder: 'asc' }] },
        },
      });
    });
  }
}
