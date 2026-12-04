import crypto from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditOutcome,
  NotificationCategory,
  PaymentMethod,
  PaymentType,
  TravelBookingStatus,
  TravelCommissionStatus,
  TravelInstallmentStatus,
  TravelVisaStatus,
} from '@prisma/client';
import { BUSINESS_MODULE_KEYS, DOMAIN_EVENT_NAMES, PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { assertCompanyModuleActiveInTx } from '../../../common/guards/module-entitlement.guard';
import {
  assertRecordScopeAccess,
  buildScopedLocationFilter,
} from '../../../common/utils/scope-helper';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AccountingSubledgerService } from '../../accounting/services/accounting-subledger.service';
import { roundMoney } from '../../accounting/utils/accounting-math';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { generateRecordCode } from '../../crm/utils/normalization';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  CollectTravelInstallmentDto,
  CreateTravelAgentCommissionDto,
  CreateTravelInstallmentDto,
  CreateTravelVisaCaseDto,
  TravelScopeQueryDto,
  UpdateTravelVisaStatusDto,
  UploadTravelDocumentDto,
} from '../dto/travel.dto';

@Injectable()
export class TravelOperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
    private readonly domainEventsService: DomainEventsService,
    private readonly notificationsService: NotificationsService,
    private readonly accountingSubledgerService: AccountingSubledgerService,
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

  // ==================== VISA APPLICATION CASES ====================

  async listVisaCases(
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

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      (tx) =>
        tx.travelVisaCase.findMany({
          where: {
            tenantId,
            ...locationFilter,
            ...(query.status ? { status: query.status as TravelVisaStatus } : {}),
          },
          include: {
            booking: { select: { id: true, bookingNumber: true, destination: true } },
            passenger: { select: { id: true, fullName: true, passportNumber: true } },
            customer: { select: { id: true, code: true, name: true, email: true } },
            assignedAgent: { select: { id: true, displayName: true, email: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
    );
  }

  async createVisaCase(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateTravelVisaCaseDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const booking = await tx.travelBooking.findFirst({ where: { id: dto.bookingId, tenantId } });
      if (!booking) throw new NotFoundException('Travel booking not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        booking.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_VISA_MANAGE, {
        companyId: booking.companyId,
        branchId: booking.branchId,
      });

      const caseNumber = generateRecordCode('VISA');
      const visaCase = await tx.travelVisaCase.create({
        data: {
          tenantId,
          companyId: booking.companyId,
          branchId: booking.branchId,
          bookingId: booking.id,
          passengerId: dto.passengerId ?? null,
          customerId: booking.customerId,
          assignedAgentUserId: dto.assignedAgentUserId ?? booking.agentUserId ?? actor.userId,
          caseNumber,
          country: dto.country.trim(),
          visaType: dto.visaType.trim(),
          embassyName: dto.embassyName?.trim() ?? null,
          appointmentAt: dto.appointmentAt ? new Date(dto.appointmentAt) : null,
          status: TravelVisaStatus.DRAFT,
          notes: dto.notes?.trim() ?? null,
        },
        include: {
          booking: { select: { id: true, bookingNumber: true } },
          passenger: { select: { id: true, fullName: true } },
          customer: { select: { id: true, code: true, name: true } },
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: booking.companyId,
          branchId: booking.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TRAVEL_VISA_CASE_CREATED',
          resourceType: 'travel_visa_case',
          resourceId: visaCase.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { caseNumber, country: visaCase.country, visaType: visaCase.visaType },
        },
        tx,
      );

      return visaCase;
    });
  }

  async updateVisaStatus(
    tenantId: string,
    visaCaseId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: UpdateTravelVisaStatusDto,
    meta: RequestClientMeta,
  ) {
    const res = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const visaCase = await tx.travelVisaCase.findFirst({
        where: { id: visaCaseId, tenantId },
        include: { customer: true, booking: true },
      });
      if (!visaCase) throw new NotFoundException('Visa application case not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        visaCase.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_VISA_MANAGE, {
        companyId: visaCase.companyId,
        branchId: visaCase.branchId,
      });

      const previousStatus = visaCase.status;
      const now = new Date();
      const updated = await tx.travelVisaCase.update({
        where: { id: visaCase.id },
        data: {
          status: dto.status,
          ...(dto.applicationRef ? { applicationRef: dto.applicationRef.trim() } : {}),
          ...(dto.expiresAt ? { expiresAt: new Date(dto.expiresAt) } : {}),
          ...(dto.notes ? { notes: dto.notes.trim() } : {}),
          ...(dto.status === TravelVisaStatus.SUBMITTED ? { submittedAt: now } : {}),
          ...(dto.status === TravelVisaStatus.APPROVED ||
          dto.status === TravelVisaStatus.REJECTED ||
          dto.status === TravelVisaStatus.ISSUED
            ? { decisionAt: now }
            : {}),
        },
        include: {
          booking: { select: { id: true, bookingNumber: true } },
          passenger: { select: { id: true, fullName: true } },
          customer: { select: { id: true, code: true, name: true, email: true } },
        },
      });

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId,
        companyId: visaCase.companyId,
        branchId: visaCase.branchId,
        aggregateType: 'TRAVEL_VISA_CASE',
        aggregateId: visaCase.id,
        eventName: DOMAIN_EVENT_NAMES.TRAVEL_VISA_STATUS_CHANGED,
        correlationId: meta.requestId,
        idempotencyKey: `EVT:VISA-ST:${visaCase.id}:${dto.status}:${Date.now()}`,
        payload: {
          visaCaseId: visaCase.id,
          caseNumber: visaCase.caseNumber,
          bookingId: visaCase.bookingId,
          bookingNumber: visaCase.booking?.bookingNumber ?? null,
          country: visaCase.country,
          previousStatus,
          newStatus: dto.status,
          customerEmail: visaCase.customer?.email ?? null,
        },
      });

      await this.notificationsService.emitInTx(tx, {
        tenantId,
        companyId: visaCase.companyId,
        branchId: visaCase.branchId,
        recipientUserId: visaCase.assignedAgentUserId ?? actor.userId,
        category: NotificationCategory.SYSTEM,
        eventType: 'TRAVEL_VISA_STATUS_CHANGED',
        title: `Visa case ${visaCase.caseNumber} (${visaCase.country}) is now ${dto.status}`,
        message: `Transitioned from ${previousStatus} to ${dto.status}.`,
        resourceType: 'travel_visa_case',
        resourceId: visaCase.id,
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: visaCase.companyId,
          branchId: visaCase.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TRAVEL_VISA_STATUS_CHANGED',
          resourceType: 'travel_visa_case',
          resourceId: visaCase.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { caseNumber: visaCase.caseNumber, previousStatus, newStatus: dto.status },
        },
        tx,
      );

      return { visaCase: updated, events: [evt] };
    });

    await this.dispatchAll(res.events);
    return res.visaCase;
  }

  // ==================== DOCUMENT VAULT ====================

  async listDocuments(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: TravelScopeQueryDto & { bookingId?: string },
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.TRAVEL_BOOKING_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      (tx) =>
        tx.travelDocument.findMany({
          where: {
            tenantId,
            ...locationFilter,
            ...(query.bookingId ? { bookingId: query.bookingId } : {}),
          },
          include: {
            booking: { select: { id: true, bookingNumber: true } },
            passenger: { select: { id: true, fullName: true } },
            visaCase: { select: { id: true, caseNumber: true } },
            uploadedBy: { select: { id: true, displayName: true, email: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
    );
  }

  async uploadDocument(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: UploadTravelDocumentDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_DOCUMENT_MANAGE, {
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

        const checksumSha256 =
          dto.checksumSha256?.trim() ||
          crypto
            .createHash('sha256')
            .update(`${dto.companyId}:${dto.fileName}:${dto.title}:${Date.now()}`)
            .digest('hex');

        const doc = await tx.travelDocument.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            bookingId: dto.bookingId ?? null,
            passengerId: dto.passengerId ?? null,
            visaCaseId: dto.visaCaseId ?? null,
            uploadedByUserId: actor.userId,
            documentType: dto.documentType,
            title: dto.title.trim(),
            documentNumber: dto.documentNumber?.trim() ?? null,
            fileName: dto.fileName.trim(),
            mimeType: dto.mimeType ?? 'application/pdf',
            fileSizeBytes: dto.fileSizeBytes ?? 1024,
            checksumSha256,
            storageUri:
              dto.storageUri?.trim() ||
              `vault://travel/${dto.companyId}/${crypto.randomUUID()}/${encodeURIComponent(dto.fileName.trim())}`,
            expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
            isVerified: dto.isVerified ?? false,
          },
          include: {
            booking: { select: { id: true, bookingNumber: true } },
            passenger: { select: { id: true, fullName: true } },
            uploadedBy: { select: { id: true, displayName: true, email: true } },
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'TRAVEL_DOCUMENT_UPLOADED',
            resourceType: 'travel_document',
            resourceId: doc.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { documentType: dto.documentType, fileName: doc.fileName, checksumSha256 },
          },
          tx,
        );

        return doc;
      },
    );
  }

  // ==================== PAYMENT INSTALLMENTS ====================

  async createInstallment(
    tenantId: string,
    bookingId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateTravelInstallmentDto,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const booking = await tx.travelBooking.findFirst({
        where: { id: bookingId, tenantId },
        include: { installments: true },
      });
      if (!booking) throw new NotFoundException('Travel booking not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        booking.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_FINANCE_MANAGE, {
        companyId: booking.companyId,
        branchId: booking.branchId,
      });

      const nextNum =
        booking.installments.reduce((max, inst) => Math.max(max, inst.installmentNumber), 0) + 1;

      return tx.travelPaymentInstallment.create({
        data: {
          tenantId,
          companyId: booking.companyId,
          branchId: booking.branchId,
          bookingId: booking.id,
          installmentNumber: nextNum,
          title: dto.title.trim(),
          dueDate: new Date(dto.dueDate),
          amountDue: dto.amountDue,
          currency: booking.currency,
        },
      });
    });
  }

  async collectInstallment(
    tenantId: string,
    installmentId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CollectTravelInstallmentDto,
    meta: RequestClientMeta,
  ) {
    const res = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const installment = await tx.travelPaymentInstallment.findFirst({
        where: { id: installmentId, tenantId },
        include: { booking: true },
      });
      if (!installment) throw new NotFoundException('Travel installment not found');

      const booking = installment.booking;
      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        booking.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_FINANCE_MANAGE, {
        companyId: booking.companyId,
        branchId: booking.branchId,
      });

      if (installment.status === TravelInstallmentStatus.PAID) {
        throw new BadRequestException('Installment is already paid in full');
      }

      const amount = roundMoney(dto.amount);
      const remainingOnInstallment = roundMoney(
        Number(installment.amountDue) - Number(installment.amountPaid),
      );
      if (amount > remainingOnInstallment + 0.01) {
        throw new BadRequestException(
          `Payment (${amount}) exceeds remaining installment amount (${remainingOnInstallment})`,
        );
      }

      const committedEvents: Array<{
        id: string;
        tenantId: string;
        companyId: string;
        branchId?: string | null;
        eventName: string;
        aggregateType: string;
        aggregateId: string;
      }> = [];

      const accReady = await this.accountingSubledgerService.ensureAccountingReadyForSalesInTx(
        tx,
        tenantId,
        booking.companyId,
        actor.userId,
        new Date(),
      );
      const bankId = dto.bankAccountId ?? accReady.defaultBankAccountId ?? null;
      let paymentId: string | null = null;

      if (accReady.enabled && bankId) {
        const payRes = await this.accountingSubledgerService.createPaymentInTx(
          tx,
          tenantId,
          actor,
          {
            companyId: booking.companyId,
            branchId: booking.branchId ?? undefined,
            paymentType: PaymentType.CUSTOMER_RECEIPT,
            partyId: booking.customerId,
            bankAccountId: bankId,
            paymentMethod: dto.paymentMethod ?? PaymentMethod.BANK_TRANSFER,
            paymentDate: new Date().toISOString(),
            currency: booking.currency,
            exchangeRate: 1,
            amount,
            referenceNumber:
              dto.referenceNumber?.trim() ||
              `${booking.bookingNumber}-INST-${installment.installmentNumber}`,
            notes: `Travel Installment #${installment.installmentNumber} (${installment.title})`,
            ...(booking.arInvoiceId
              ? { allocations: [{ arInvoiceId: booking.arInvoiceId, allocatedAmount: amount }] }
              : {}),
            idempotencyKey: `TINST:${installment.id}:${Date.now()}`,
          },
          meta,
        );
        paymentId = payRes.payment.id;
        committedEvents.push(...payRes.committedEvents);
      }

      const nextPaid = roundMoney(Number(installment.amountPaid) + amount);
      const isPaidInFull = nextPaid >= Number(installment.amountDue) - 0.01;
      const updatedInstallment = await tx.travelPaymentInstallment.update({
        where: { id: installment.id },
        data: {
          amountPaid: nextPaid,
          status: isPaidInFull ? TravelInstallmentStatus.PAID : TravelInstallmentStatus.PARTIAL,
          paymentId,
          paidAt: new Date(),
        },
      });

      const bookingPaid = roundMoney(Number(booking.paidAmount) + amount);
      const bookingBalance = Math.max(
        0,
        roundMoney(Number(booking.totalSellingAmount) - bookingPaid),
      );
      await tx.travelBooking.update({
        where: { id: booking.id },
        data: {
          paidAmount: bookingPaid,
          balanceDue: bookingBalance,
        },
      });

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId,
        companyId: booking.companyId,
        branchId: booking.branchId,
        aggregateType: 'TRAVEL_INSTALLMENT',
        aggregateId: installment.id,
        eventName: DOMAIN_EVENT_NAMES.TRAVEL_PAYMENT_RECEIVED,
        correlationId: meta.requestId,
        idempotencyKey: `EVT:TPAY:${installment.id}:${Date.now()}`,
        payload: {
          installmentId: installment.id,
          bookingId: booking.id,
          bookingNumber: booking.bookingNumber,
          amount,
          bookingBalance,
          paymentId,
        },
      });
      committedEvents.push(evt);

      await this.auditService.record(
        {
          tenantId,
          companyId: booking.companyId,
          branchId: booking.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TRAVEL_INSTALLMENT_COLLECTED',
          resourceType: 'travel_payment_installment',
          resourceId: installment.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { bookingNumber: booking.bookingNumber, amount, paymentId },
        },
        tx,
      );

      return { installment: updatedInstallment, committedEvents };
    });

    await this.dispatchAll(res.committedEvents);
    return res.installment;
  }

  // ==================== AGENT COMMISSIONS ====================

  async listCommissions(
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

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      (tx) =>
        tx.travelAgentCommission.findMany({
          where: { tenantId, ...locationFilter },
          include: {
            booking: { select: { id: true, bookingNumber: true, destination: true } },
            agent: { select: { id: true, displayName: true, email: true } },
          },
          orderBy: { calculatedAt: 'desc' },
        }),
    );
  }

  async recordAgentCommission(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateTravelAgentCommissionDto,
    meta: RequestClientMeta,
  ) {
    const res = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const booking = await tx.travelBooking.findFirst({ where: { id: dto.bookingId, tenantId } });
      if (!booking) throw new NotFoundException('Travel booking not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        booking.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_FINANCE_MANAGE, {
        companyId: booking.companyId,
        branchId: booking.branchId,
      });

      const baseAmount = Number(booking.totalSellingAmount);
      const commissionAmount = roundMoney((baseAmount * dto.ratePercent) / 100);
      const committedEvents: Array<{
        id: string;
        tenantId: string;
        companyId: string;
        branchId?: string | null;
        eventName: string;
        aggregateType: string;
        aggregateId: string;
      }> = [];

      const accReady = await this.accountingSubledgerService.ensureAccountingReadyForSalesInTx(
        tx,
        tenantId,
        booking.companyId,
        actor.userId,
        new Date(),
      );

      let accountingCommissionId: string | null = null;
      if (accReady.enabled) {
        const commRes = await this.accountingSubledgerService.recordCommissionInTx(
          tx,
          tenantId,
          actor,
          {
            companyId: booking.companyId,
            branchId: booking.branchId ?? undefined,
            salespersonUserId: dto.agentUserId,
            sourceRef: booking.bookingNumber,
            baseSalesAmount: baseAmount,
            commissionRatePercent: dto.ratePercent,
            postingDate: new Date().toISOString(),
            bankAccountId: dto.bankAccountId,
            idempotencyKey: `TCOMM:${booking.id}:${dto.agentUserId}:${Date.now()}`,
          },
          meta,
        );
        accountingCommissionId = commRes.record.id;
        committedEvents.push(...commRes.committedEvents);
      }

      const commission = await tx.travelAgentCommission.create({
        data: {
          tenantId,
          companyId: booking.companyId,
          branchId: booking.branchId,
          bookingId: booking.id,
          agentUserId: dto.agentUserId,
          baseAmount,
          ratePercent: dto.ratePercent,
          commissionAmount,
          currency: booking.currency,
          status: dto.bankAccountId ? TravelCommissionStatus.PAID : TravelCommissionStatus.ACCRUED,
          accountingCommissionId,
          paidAt: dto.bankAccountId ? new Date() : null,
        },
        include: {
          booking: { select: { id: true, bookingNumber: true, destination: true } },
          agent: { select: { id: true, displayName: true, email: true } },
        },
      });

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId,
        companyId: booking.companyId,
        branchId: booking.branchId,
        aggregateType: 'TRAVEL_AGENT_COMMISSION',
        aggregateId: commission.id,
        eventName: DOMAIN_EVENT_NAMES.TRAVEL_COMMISSION_POSTED,
        correlationId: meta.requestId,
        idempotencyKey: `EVT:TCOMM:${commission.id}`,
        payload: {
          commissionId: commission.id,
          bookingId: booking.id,
          bookingNumber: booking.bookingNumber,
          agentUserId: dto.agentUserId,
          commissionAmount,
        },
      });
      committedEvents.push(evt);

      await this.auditService.record(
        {
          tenantId,
          companyId: booking.companyId,
          branchId: booking.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TRAVEL_COMMISSION_POSTED',
          resourceType: 'travel_agent_commission',
          resourceId: commission.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { bookingNumber: booking.bookingNumber, commissionAmount },
        },
        tx,
      );

      return { commission, committedEvents };
    });

    await this.dispatchAll(res.committedEvents);
    return res.commission;
  }

  // ==================== TRANSACTIONAL TRAVEL REPORTS ====================

  async getTravelReports(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: TravelScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.TRAVEL_REPORTS_READ,
      query.companyId,
      query.branchId,
    );
    const companyWhere = locationFilter.companyId ? { companyId: locationFilter.companyId } : {};

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        if (query.companyId) {
          await assertCompanyModuleActiveInTx(
            tx,
            tenantId,
            query.companyId,
            BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
          );
        }

        const [inquiries, bookings, visaCases, installments, commissions, docs, packages] =
          await Promise.all([
            tx.travelInquiry.findMany({ where: { tenantId, ...locationFilter } }),
            tx.travelBooking.findMany({ where: { tenantId, ...locationFilter } }),
            tx.travelVisaCase.findMany({ where: { tenantId, ...locationFilter } }),
            tx.travelPaymentInstallment.findMany({ where: { tenantId, ...locationFilter } }),
            tx.travelAgentCommission.findMany({ where: { tenantId, ...locationFilter } }),
            tx.travelDocument.findMany({ where: { tenantId, ...locationFilter } }),
            tx.travelPackage.findMany({ where: { tenantId, ...companyWhere } }),
          ]);

        const activeBookings = bookings.filter((b) => b.status !== TravelBookingStatus.CANCELLED);
        const totalSelling = roundMoney(
          activeBookings.reduce((acc, b) => acc + Number(b.totalSellingAmount), 0),
        );
        const totalSupplierCost = roundMoney(
          activeBookings.reduce((acc, b) => acc + Number(b.totalSupplierCost), 0),
        );
        const totalGrossMargin = roundMoney(totalSelling - totalSupplierCost);
        const totalCollected = roundMoney(
          activeBookings.reduce((acc, b) => acc + Number(b.paidAmount), 0),
        );
        const totalReceivable = roundMoney(
          activeBookings.reduce((acc, b) => acc + Number(b.balanceDue), 0),
        );
        const totalCommissions = roundMoney(
          commissions.reduce((acc, c) => acc + Number(c.commissionAmount), 0),
        );

        const now = Date.now();
        const thirtyDays = now + 30 * 86_400_000;
        const expiringDocumentsCount = docs.filter(
          (d) => d.expiresAt && new Date(d.expiresAt).getTime() <= thirtyDays,
        ).length;

        return {
          inquiriesCount: inquiries.length,
          bookingsCount: bookings.length,
          confirmedBookingsCount: bookings.filter((b) => b.status === TravelBookingStatus.CONFIRMED)
            .length,
          packagesCount: packages.filter((p) => p.isActive).length,
          totalSelling,
          totalSupplierCost,
          totalGrossMargin,
          marginPercent: totalSelling > 0 ? roundMoney((totalGrossMargin / totalSelling) * 100) : 0,
          totalCollected,
          totalReceivable,
          totalCommissions,
          pendingInstallmentsCount: installments.filter(
            (i) =>
              i.status === TravelInstallmentStatus.SCHEDULED ||
              i.status === TravelInstallmentStatus.PARTIAL,
          ).length,
          visaPipeline: {
            total: visaCases.length,
            submitted: visaCases.filter((v) => v.status === TravelVisaStatus.SUBMITTED).length,
            approvedOrIssued: visaCases.filter(
              (v) =>
                v.status === TravelVisaStatus.APPROVED || v.status === TravelVisaStatus.ISSUED,
            ).length,
          },
          documentsCount: docs.length,
          expiringDocumentsCount,
        };
      },
    );
  }
}
