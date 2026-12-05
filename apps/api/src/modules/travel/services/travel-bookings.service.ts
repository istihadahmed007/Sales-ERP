import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ArApDocumentType,
  AuditOutcome,
  NotificationCategory,
  Prisma,
  TravelBookingStatus,
  TravelCostCategory,
  TravelSegmentStatus,
  TravelSupplierType,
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
import { AccountingSubledgerService } from '../../accounting/services/accounting-subledger.service';
import { roundMoney } from '../../accounting/utils/accounting-math';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { generateRecordCode } from '../../crm/utils/normalization';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  AddTravelCostLineDto,
  AddTravelFlightDto,
  AddTravelHotelDto,
  AddTravelItineraryItemDto,
  AddTravelPassengerDto,
  AddTravelSupplierReservationDto,
  ConfirmTravelBookingDto,
  CreateTravelBookingDto,
  TravelScopeQueryDto,
  UpdateTravelBookingStatusDto,
} from '../dto/travel.dto';

function mapSupplierTypeToCostCategory(supplierType: TravelSupplierType): TravelCostCategory {
  switch (supplierType) {
    case TravelSupplierType.AIRLINE:
      return TravelCostCategory.FLIGHT;
    case TravelSupplierType.HOTEL:
      return TravelCostCategory.HOTEL;
    case TravelSupplierType.EMBASSY:
      return TravelCostCategory.VISA;
    case TravelSupplierType.TRANSPORT:
      return TravelCostCategory.TRANSPORT;
    case TravelSupplierType.INSURER:
      return TravelCostCategory.INSURANCE;
    default:
      return TravelCostCategory.OTHER;
  }
}

@Injectable()
export class TravelBookingsService {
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

  private async recalculateBookingCostingInTx(
    tx: Prisma.TransactionClient,
    bookingId: string,
  ) {
    const booking = await tx.travelBooking.findUnique({ where: { id: bookingId } });
    if (!booking) throw new NotFoundException('Travel booking not found');

    const costLines = await tx.travelCostLine.findMany({ where: { bookingId } });
    const totalSupplierCost = roundMoney(
      costLines.reduce((acc, c) => acc + Number(c.costAmount), 0),
    );
    const totalSelling = Number(booking.totalSellingAmount);
    const grossMarginAmount = roundMoney(totalSelling - totalSupplierCost);

    return tx.travelBooking.update({
      where: { id: bookingId },
      data: { totalSupplierCost, grossMarginAmount },
    });
  }

  async listBookings(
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
    const where: Prisma.TravelBookingWhereInput = {
      tenantId,
      ...locationFilter,
      ...(query.status ? { status: query.status as TravelBookingStatus } : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.travelBooking.findMany({
            where,
            skip,
            take: limit,
            include: {
              customer: { select: { id: true, code: true, name: true, email: true } },
              package: { select: { id: true, code: true, name: true } },
              agent: { select: { id: true, displayName: true, email: true } },
              passengers: true,
              installments: { orderBy: { installmentNumber: 'asc' } },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.travelBooking.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async getBooking(
    tenantId: string,
    bookingId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const booking = await tx.travelBooking.findFirst({
        where: { id: bookingId, tenantId },
        include: {
          customer: { select: { id: true, code: true, name: true, email: true, phone: true } },
          package: { select: { id: true, code: true, name: true } },
          quotation: { select: { id: true, quotationNumber: true, revisionNumber: true } },
          agent: { select: { id: true, displayName: true, email: true } },
          passengers: true,
          flights: { orderBy: { departureAt: 'asc' } },
          hotels: { orderBy: { checkInDate: 'asc' } },
          supplierBookings: { include: { supplier: { select: { id: true, code: true, name: true } } } },
          visaCases: true,
          documents: true,
          itineraryItems: { orderBy: [{ dayNumber: 'asc' }, { itemOrder: 'asc' }] },
          costLines: { include: { supplier: { select: { id: true, code: true, name: true } } } },
          commissions: { include: { agent: { select: { id: true, displayName: true, email: true } } } },
          installments: { orderBy: { installmentNumber: 'asc' } },
        },
      });
      if (!booking) throw new NotFoundException('Travel booking not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        booking.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_BOOKING_READ, {
        companyId: booking.companyId,
        branchId: booking.branchId,
      });

      return booking;
    });
  }

  async createBooking(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateTravelBookingDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE, {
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
        if (!customer) throw new NotFoundException('Customer not found in company');

        const bookingNumber = generateRecordCode('TRBK');
        const taxAmount = roundMoney(dto.taxAmount ?? 0);
        const totalSelling = roundMoney(dto.totalSellingAmount);

        const booking = await tx.travelBooking.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            inquiryId: dto.inquiryId ?? null,
            packageId: dto.packageId ?? null,
            customerId: customer.id,
            agentUserId: dto.agentUserId ?? actor.userId,
            createdByUserId: actor.userId,
            bookingNumber,
            status: TravelBookingStatus.DRAFT,
            destination: dto.destination.trim(),
            departureDate: dto.departureDate ? new Date(dto.departureDate) : null,
            returnDate: dto.returnDate ? new Date(dto.returnDate) : null,
            currency: dto.currency ?? 'USD',
            totalSellingAmount: totalSelling,
            taxAmount,
            totalSupplierCost: 0,
            grossMarginAmount: totalSelling,
            paidAmount: 0,
            balanceDue: totalSelling,
            notes: dto.notes?.trim() ?? null,
          },
          include: {
            customer: { select: { id: true, code: true, name: true } },
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'TRAVEL_BOOKING_CREATED',
            resourceType: 'travel_booking',
            resourceId: booking.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { bookingNumber, destination: booking.destination, totalSelling },
          },
          tx,
        );

        return booking;
      },
    );
  }

  async confirmBooking(
    tenantId: string,
    bookingId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: ConfirmTravelBookingDto,
    meta: RequestClientMeta,
  ) {
    const res = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const booking = await tx.travelBooking.findFirst({
        where: { id: bookingId, tenantId },
        include: { customer: true, installments: true },
      });
      if (!booking) throw new NotFoundException('Travel booking not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        booking.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE, {
        companyId: booking.companyId,
        branchId: booking.branchId,
      });

      if (booking.status !== TravelBookingStatus.DRAFT) {
        throw new BadRequestException(`Only DRAFT bookings can be confirmed (current: ${booking.status})`);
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

      const totalSelling = Number(booking.totalSellingAmount);
      const taxAmount = Number(booking.taxAmount);
      const netRevenue = Math.max(0, roundMoney(totalSelling - taxAmount));

      let arInvoiceId = booking.arInvoiceId;
      let journalEntryId = booking.journalEntryId;

      const accReady = await this.accountingSubledgerService.ensureAccountingReadyForSalesInTx(
        tx,
        tenantId,
        booking.companyId,
        actor.userId,
        new Date(),
      );

      if (accReady.enabled && !arInvoiceId && totalSelling > 0) {
        const issueDate = new Date();
        const dueDate = booking.departureDate
          ? new Date(booking.departureDate)
          : new Date(issueDate.getTime() + 14 * 86_400_000);
        const arRes = await this.accountingSubledgerService.createArInvoiceInTx(
          tx,
          tenantId,
          actor,
          {
            companyId: booking.companyId,
            branchId: booking.branchId ?? undefined,
            partyId: booking.customerId,
            documentType: ArApDocumentType.INVOICE,
            issueDate: issueDate.toISOString(),
            dueDate: dueDate.toISOString(),
            currency: booking.currency,
            exchangeRate: 1,
            amount: totalSelling,
            referenceNumber: booking.bookingNumber,
            notes: `Travel Booking ${booking.bookingNumber} · ${booking.destination}`,
            idempotencyKey: `TBK-AR:${booking.id}`,
          },
          meta,
          { subtotalOverride: netRevenue, taxAmountOverride: taxAmount },
        );
        arInvoiceId = arRes.invoice.id;
        journalEntryId = arRes.invoice.journalEntryId ?? null;
        committedEvents.push(...arRes.committedEvents);
      }

      if (dto.createDefaultInstallments !== false && booking.installments.length === 0) {
        const depositPct = dto.depositPercent ?? 30;
        const depositAmount = roundMoney((totalSelling * depositPct) / 100);
        const balanceAmount = roundMoney(totalSelling - depositAmount);
        const now = new Date();
        const finalDue = booking.departureDate
          ? new Date(booking.departureDate)
          : new Date(now.getTime() + 14 * 86_400_000);

        await tx.travelPaymentInstallment.create({
          data: {
            tenantId,
            companyId: booking.companyId,
            branchId: booking.branchId,
            bookingId: booking.id,
            installmentNumber: 1,
            title: `Booking Deposit (${depositPct}%)`,
            dueDate: now,
            amountDue: depositAmount,
            currency: booking.currency,
          },
        });
        if (balanceAmount > 0) {
          await tx.travelPaymentInstallment.create({
            data: {
              tenantId,
              companyId: booking.companyId,
              branchId: booking.branchId,
              bookingId: booking.id,
              installmentNumber: 2,
              title: 'Final Balance Before Departure',
              dueDate: finalDue,
              amountDue: balanceAmount,
              currency: booking.currency,
            },
          });
        }
      }

      const confirmed = await tx.travelBooking.update({
        where: { id: booking.id },
        data: {
          status: TravelBookingStatus.CONFIRMED,
          agentUserId: dto.agentUserId ?? booking.agentUserId ?? actor.userId,
          arInvoiceId,
          journalEntryId,
          confirmedAt: new Date(),
        },
        include: {
          customer: { select: { id: true, code: true, name: true, email: true } },
          installments: { orderBy: { installmentNumber: 'asc' } },
        },
      });

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId,
        companyId: booking.companyId,
        branchId: booking.branchId,
        aggregateType: 'TRAVEL_BOOKING',
        aggregateId: booking.id,
        eventName: DOMAIN_EVENT_NAMES.TRAVEL_BOOKING_CONFIRMED,
        correlationId: meta.requestId,
        idempotencyKey: `EVT:TBK-CONF:${booking.id}`,
        payload: {
          bookingId: booking.id,
          bookingNumber: booking.bookingNumber,
          destination: booking.destination,
          customerId: booking.customerId,
          customerEmail: booking.customer?.email ?? null,
          totalSellingAmount: totalSelling,
          arInvoiceId,
        },
      });
      committedEvents.push(evt);

      await this.notificationsService.emitInTx(tx, {
        tenantId,
        companyId: booking.companyId,
        branchId: booking.branchId,
        recipientUserId: confirmed.agentUserId ?? actor.userId,
        category: NotificationCategory.SALES,
        eventType: 'TRAVEL_BOOKING_CONFIRMED',
        title: `Booking ${booking.bookingNumber} confirmed`,
        message: `Destination: ${booking.destination}. AR Invoice generated and installment schedule active.`,
        resourceType: 'travel_booking',
        resourceId: booking.id,
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: booking.companyId,
          branchId: booking.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TRAVEL_BOOKING_CONFIRMED',
          resourceType: 'travel_booking',
          resourceId: booking.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { bookingNumber: booking.bookingNumber, arInvoiceId },
        },
        tx,
      );

      return { booking: confirmed, committedEvents };
    });

    await this.dispatchAll(res.committedEvents);
    return res.booking;
  }

  async updateBookingStatus(
    tenantId: string,
    bookingId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: UpdateTravelBookingStatusDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const booking = await tx.travelBooking.findFirst({ where: { id: bookingId, tenantId } });
      if (!booking) throw new NotFoundException('Travel booking not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        booking.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE, {
        companyId: booking.companyId,
        branchId: booking.branchId,
      });

      const updated = await tx.travelBooking.update({
        where: { id: booking.id },
        data: { status: dto.status },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: booking.companyId,
          branchId: booking.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TRAVEL_BOOKING_STATUS_UPDATED',
          resourceType: 'travel_booking',
          resourceId: booking.id,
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

  async addPassenger(
    tenantId: string,
    bookingId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: AddTravelPassengerDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const booking = await tx.travelBooking.findFirst({ where: { id: bookingId, tenantId } });
      if (!booking) throw new NotFoundException('Travel booking not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        booking.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE, {
        companyId: booking.companyId,
        branchId: booking.branchId,
      });

      const passenger = await tx.travelBookingPassenger.create({
        data: {
          companyId: booking.companyId,
          bookingId: booking.id,
          fullName: dto.fullName.trim(),
          passengerType: dto.passengerType ?? 'ADULT',
          passportNumber: dto.passportNumber?.trim() ?? null,
          passportExpiry: dto.passportExpiry ? new Date(dto.passportExpiry) : null,
          nationality: dto.nationality?.trim() ?? null,
          ticketNumber: dto.ticketNumber?.trim() ?? null,
          seatPreference: dto.seatPreference?.trim() ?? null,
          isLeadPassenger: dto.isLeadPassenger ?? false,
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: booking.companyId,
          branchId: booking.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TRAVEL_PASSENGER_ADDED',
          resourceType: 'travel_booking_passenger',
          resourceId: passenger.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return passenger;
    });
  }

  async addFlightSegment(
    tenantId: string,
    bookingId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: AddTravelFlightDto,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const booking = await tx.travelBooking.findFirst({ where: { id: bookingId, tenantId } });
      if (!booking) throw new NotFoundException('Travel booking not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        booking.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE, {
        companyId: booking.companyId,
        branchId: booking.branchId,
      });

      return tx.travelFlightSegment.create({
        data: {
          companyId: booking.companyId,
          bookingId: booking.id,
          airlineCode: dto.airlineCode.trim().toUpperCase(),
          flightNumber: dto.flightNumber.trim().toUpperCase(),
          pnrCode: dto.pnrCode?.trim().toUpperCase() ?? null,
          originAirport: dto.originAirport.trim().toUpperCase(),
          destinationAirport: dto.destinationAirport.trim().toUpperCase(),
          departureAt: new Date(dto.departureAt),
          arrivalAt: new Date(dto.arrivalAt),
          cabinClass: dto.cabinClass ?? 'ECONOMY',
          status: dto.status ?? TravelSegmentStatus.RESERVED,
        },
      });
    });
  }

  async addHotelReservation(
    tenantId: string,
    bookingId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: AddTravelHotelDto,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const booking = await tx.travelBooking.findFirst({ where: { id: bookingId, tenantId } });
      if (!booking) throw new NotFoundException('Travel booking not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        booking.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE, {
        companyId: booking.companyId,
        branchId: booking.branchId,
      });

      return tx.travelHotelReservation.create({
        data: {
          companyId: booking.companyId,
          bookingId: booking.id,
          hotelName: dto.hotelName.trim(),
          city: dto.city.trim(),
          confirmationNumber: dto.confirmationNumber?.trim() ?? null,
          checkInDate: new Date(dto.checkInDate),
          checkOutDate: new Date(dto.checkOutDate),
          roomType: dto.roomType ?? 'STANDARD',
          roomCount: dto.roomCount ?? 1,
          mealPlan: dto.mealPlan?.trim() ?? null,
          status: dto.status ?? TravelSegmentStatus.RESERVED,
        },
      });
    });
  }

  async addItineraryItem(
    tenantId: string,
    bookingId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: AddTravelItineraryItemDto,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const booking = await tx.travelBooking.findFirst({ where: { id: bookingId, tenantId } });
      if (!booking) throw new NotFoundException('Travel booking not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        booking.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE, {
        companyId: booking.companyId,
        branchId: booking.branchId,
      });

      return tx.travelItineraryItem.create({
        data: {
          companyId: booking.companyId,
          bookingId: booking.id,
          dayNumber: dto.dayNumber,
          itemOrder: dto.itemOrder ?? 1,
          title: dto.title.trim(),
          location: dto.location?.trim() ?? null,
          activityTime: dto.activityTime?.trim() ?? null,
          description: dto.description?.trim() ?? null,
        },
      });
    });
  }

  async addSupplierReservation(
    tenantId: string,
    bookingId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: AddTravelSupplierReservationDto,
    meta: RequestClientMeta,
  ) {
    const initial = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const booking = await tx.travelBooking.findFirst({ where: { id: bookingId, tenantId } });
      if (!booking) throw new NotFoundException('Travel booking not found');

      await assertCompanyModuleActiveInTx(
        tx,
        tenantId,
        booking.companyId,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      );
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE, {
        companyId: booking.companyId,
        branchId: booking.branchId,
      });

      const supplier = await tx.crmParty.findFirst({
        where: { id: dto.supplierId, companyId: booking.companyId, tenantId, deletedAt: null },
      });
      if (!supplier) throw new NotFoundException('Travel supplier (CrmParty) not found in company');

      const supplierBooking = await tx.travelSupplierBooking.create({
        data: {
          tenantId,
          companyId: booking.companyId,
          bookingId: booking.id,
          supplierId: supplier.id,
          supplierType: dto.supplierType,
          confirmationRef: dto.confirmationRef.trim(),
          serviceSummary: dto.serviceSummary.trim(),
          currency: booking.currency,
          costAmount: dto.costAmount,
          status: TravelSegmentStatus.CONFIRMED,
        },
      });

      const costLine = await tx.travelCostLine.create({
        data: {
          tenantId,
          companyId: booking.companyId,
          bookingId: booking.id,
          supplierId: supplier.id,
          supplierBookingId: supplierBooking.id,
          category: dto.costCategory ?? mapSupplierTypeToCostCategory(dto.supplierType),
          description: `${dto.supplierType}: ${dto.serviceSummary.trim()} (${dto.confirmationRef.trim()})`,
          currency: booking.currency,
          costAmount: dto.costAmount,
        },
      });

      const refreshedBooking = await this.recalculateBookingCostingInTx(tx, booking.id);
      const accReady = dto.postApBill
        ? await this.accountingSubledgerService.ensureAccountingReadyForSalesInTx(
            tx,
            tenantId,
            booking.companyId,
            actor.userId,
            new Date(),
          )
        : { enabled: false };

      await this.auditService.record(
        {
          tenantId,
          companyId: booking.companyId,
          branchId: booking.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TRAVEL_SUPPLIER_RESERVATION_ADDED',
          resourceType: 'travel_supplier_booking',
          resourceId: supplierBooking.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { supplierId: supplier.id, confirmationRef: dto.confirmationRef, costAmount: dto.costAmount },
        },
        tx,
      );

      return { supplierBooking, costLine, booking: refreshedBooking, shouldPostAp: Boolean(dto.postApBill && accReady.enabled) };
    });

    if (initial.shouldPostAp) {
      const apBill = await this.accountingSubledgerService.createApBill(
        tenantId,
        actor,
        scope,
        {
          companyId: initial.booking.companyId,
          branchId: initial.booking.branchId ?? undefined,
          partyId: dto.supplierId,
          documentType: ArApDocumentType.INVOICE,
          issueDate: new Date().toISOString(),
          currency: initial.booking.currency,
          amount: dto.costAmount,
          vendorInvoiceNo: dto.confirmationRef.trim(),
          notes: `Travel booking ${initial.booking.bookingNumber}: ${dto.serviceSummary.trim()}`,
          idempotencyKey: `TSUP-AP:${initial.supplierBooking.id}`,
        },
        meta,
      );

      await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
        await tx.travelSupplierBooking.update({
          where: { id: initial.supplierBooking.id },
          data: { apBillId: apBill.id },
        });
        await tx.travelCostLine.update({
          where: { id: initial.costLine.id },
          data: { apBillId: apBill.id },
        });
      });

      return {
        ...initial,
        supplierBooking: { ...initial.supplierBooking, apBillId: apBill.id },
        costLine: { ...initial.costLine, apBillId: apBill.id },
      };
    }

    return initial;
  }

  async addCostLine(
    tenantId: string,
    bookingId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: AddTravelCostLineDto,
    meta: RequestClientMeta,
  ) {
    const initial = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const booking = await tx.travelBooking.findFirst({ where: { id: bookingId, tenantId } });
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

      if (dto.supplierId) {
        const sup = await tx.crmParty.findFirst({
          where: { id: dto.supplierId, companyId: booking.companyId, deletedAt: null },
        });
        if (!sup) throw new NotFoundException('Supplier not found in company');
      }

      const costLine = await tx.travelCostLine.create({
        data: {
          tenantId,
          companyId: booking.companyId,
          bookingId: booking.id,
          supplierId: dto.supplierId ?? null,
          category: dto.category,
          description: dto.description.trim(),
          currency: booking.currency,
          costAmount: dto.costAmount,
        },
      });

      const refreshedBooking = await this.recalculateBookingCostingInTx(tx, booking.id);
      const accReady =
        dto.postApBill && dto.supplierId
          ? await this.accountingSubledgerService.ensureAccountingReadyForSalesInTx(
              tx,
              tenantId,
              booking.companyId,
              actor.userId,
              new Date(),
            )
          : { enabled: false };

      return {
        costLine,
        booking: refreshedBooking,
        shouldPostAp: Boolean(dto.postApBill && dto.supplierId && accReady.enabled),
      };
    });

    if (initial.shouldPostAp && dto.supplierId) {
      const apBill = await this.accountingSubledgerService.createApBill(
        tenantId,
        actor,
        scope,
        {
          companyId: initial.booking.companyId,
          branchId: initial.booking.branchId ?? undefined,
          partyId: dto.supplierId,
          documentType: ArApDocumentType.INVOICE,
          issueDate: new Date().toISOString(),
          currency: initial.booking.currency,
          amount: dto.costAmount,
          notes: `Travel Cost (${dto.category}): ${dto.description.trim()}`,
          idempotencyKey: `TCOST-AP:${initial.costLine.id}`,
        },
        meta,
      );

      await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, (tx) =>
        tx.travelCostLine.update({
          where: { id: initial.costLine.id },
          data: { apBillId: apBill.id },
        }),
      );

      return { ...initial, costLine: { ...initial.costLine, apBillId: apBill.id } };
    }

    return initial;
  }
}
