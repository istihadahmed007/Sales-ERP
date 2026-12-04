import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { BUSINESS_MODULE_KEYS, PERMISSION_KEYS } from '@salesflow/shared';
import { AllowScopedCollection, CurrentAuthScope } from '../../../common/decorators/auth-scope.decorator';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequireModule } from '../../../common/decorators/require-module.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import {
  RequestWithContext,
  ResolvedAuthorizationScope,
} from '../../../common/decorators/tenant-context.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { extractRequestClientMeta } from '../../../common/utils/request-meta';
import {
  AddTravelCostLineDto,
  AddTravelFlightDto,
  AddTravelHotelDto,
  AddTravelItineraryItemDto,
  AddTravelPassengerDto,
  AddTravelSupplierReservationDto,
  CollectTravelInstallmentDto,
  ConfirmTravelBookingDto,
  CreateTravelAgentCommissionDto,
  CreateTravelBookingDto,
  CreateTravelInquiryDto,
  CreateTravelInstallmentDto,
  CreateTravelPackageDto,
  CreateTravelQuotationDto,
  CreateTravelVisaCaseDto,
  TravelScopeQueryDto,
  UpdateTravelBookingStatusDto,
  UpdateTravelInquiryStatusDto,
  UpdateTravelVisaStatusDto,
  UploadTravelDocumentDto,
} from '../dto/travel.dto';
import { TravelBookingsService } from '../services/travel-bookings.service';
import { TravelOperationsService } from '../services/travel-operations.service';
import { TravelPipelineService } from '../services/travel-pipeline.service';

@ApiTags('travel-extension')
@ApiBearerAuth()
@UseGuards(ModuleEntitlementGuard)
@RequireModule(BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS)
@AllowScopedCollection()
@Controller('tenants/:tenantId/travel')
export class TravelController {
  constructor(
    private readonly travelPipelineService: TravelPipelineService,
    private readonly travelBookingsService: TravelBookingsService,
    private readonly travelOperationsService: TravelOperationsService,
  ) {}

  // ==================== INQUIRIES ====================

  @Get('inquiries')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_INQUIRY_READ)
  listInquiries(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: TravelScopeQueryDto,
  ) {
    return this.travelPipelineService.listInquiries(tenantId, user, scope, query);
  }

  @Post('inquiries')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_INQUIRY_MANAGE)
  createInquiry(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateTravelInquiryDto,
    @Req() req: RequestWithContext,
  ) {
    return this.travelPipelineService.createInquiry(tenantId, user, scope, dto, extractRequestClientMeta(req));
  }

  @Put('inquiries/:inquiryId/status')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_INQUIRY_MANAGE)
  updateInquiryStatus(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('inquiryId', new ParseUUIDPipe()) inquiryId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpdateTravelInquiryStatusDto,
    @Req() req: RequestWithContext,
  ) {
    return this.travelPipelineService.updateInquiryStatus(
      tenantId,
      inquiryId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  // ==================== PACKAGES ====================

  @Get('packages')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_PACKAGE_READ)
  listPackages(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: TravelScopeQueryDto,
  ) {
    return this.travelPipelineService.listPackages(tenantId, user, scope, query);
  }

  @Post('packages')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_PACKAGE_MANAGE)
  createPackage(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateTravelPackageDto,
    @Req() req: RequestWithContext,
  ) {
    return this.travelPipelineService.createPackage(tenantId, user, scope, dto, extractRequestClientMeta(req));
  }

  // ==================== QUOTATIONS ====================

  @Get('quotations')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_BOOKING_READ)
  listQuotations(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: TravelScopeQueryDto,
  ) {
    return this.travelPipelineService.listQuotations(tenantId, user, scope, query);
  }

  @Post('quotations')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_QUOTE_MANAGE)
  createQuotation(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateTravelQuotationDto,
    @Req() req: RequestWithContext,
  ) {
    return this.travelPipelineService.createQuotation(tenantId, user, scope, dto, extractRequestClientMeta(req));
  }

  @Post('quotations/:quotationId/revisions')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_QUOTE_MANAGE)
  reviseQuotation(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('quotationId', new ParseUUIDPipe()) quotationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: Partial<CreateTravelQuotationDto>,
    @Req() req: RequestWithContext,
  ) {
    return this.travelPipelineService.reviseQuotation(
      tenantId,
      quotationId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('quotations/:quotationId/approve')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_QUOTE_MANAGE)
  approveQuotation(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('quotationId', new ParseUUIDPipe()) quotationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.travelPipelineService.approveQuotation(
      tenantId,
      quotationId,
      user,
      scope,
      extractRequestClientMeta(req),
    );
  }

  @Post('quotations/:quotationId/convert')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE)
  convertQuotationToBooking(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('quotationId', new ParseUUIDPipe()) quotationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.travelPipelineService.convertQuotationToBooking(
      tenantId,
      quotationId,
      user,
      scope,
      extractRequestClientMeta(req),
    );
  }

  // ==================== BOOKINGS, PASSENGERS, SEGMENTS, SUPPLIERS, COSTING ====================

  @Get('bookings')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_BOOKING_READ)
  listBookings(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: TravelScopeQueryDto,
  ) {
    return this.travelBookingsService.listBookings(tenantId, user, scope, query);
  }

  @Post('bookings')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE)
  createBooking(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateTravelBookingDto,
    @Req() req: RequestWithContext,
  ) {
    return this.travelBookingsService.createBooking(tenantId, user, scope, dto, extractRequestClientMeta(req));
  }

  @Get('bookings/:bookingId')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_BOOKING_READ)
  getBooking(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return this.travelBookingsService.getBooking(tenantId, bookingId, user, scope);
  }

  @Post('bookings/:bookingId/confirm')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE)
  confirmBooking(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: ConfirmTravelBookingDto,
    @Req() req: RequestWithContext,
  ) {
    return this.travelBookingsService.confirmBooking(
      tenantId,
      bookingId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Put('bookings/:bookingId/status')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE)
  updateBookingStatus(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpdateTravelBookingStatusDto,
    @Req() req: RequestWithContext,
  ) {
    return this.travelBookingsService.updateBookingStatus(
      tenantId,
      bookingId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('bookings/:bookingId/passengers')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE)
  addPassenger(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: AddTravelPassengerDto,
    @Req() req: RequestWithContext,
  ) {
    return this.travelBookingsService.addPassenger(
      tenantId,
      bookingId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('bookings/:bookingId/flights')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE)
  addFlightSegment(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: AddTravelFlightDto,
  ) {
    return this.travelBookingsService.addFlightSegment(tenantId, bookingId, user, scope, dto);
  }

  @Post('bookings/:bookingId/hotels')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE)
  addHotelReservation(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: AddTravelHotelDto,
  ) {
    return this.travelBookingsService.addHotelReservation(tenantId, bookingId, user, scope, dto);
  }

  @Post('bookings/:bookingId/itinerary')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE)
  addItineraryItem(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: AddTravelItineraryItemDto,
  ) {
    return this.travelBookingsService.addItineraryItem(tenantId, bookingId, user, scope, dto);
  }

  @Post('bookings/:bookingId/suppliers')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_BOOKING_MANAGE)
  addSupplierReservation(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: AddTravelSupplierReservationDto,
    @Req() req: RequestWithContext,
  ) {
    return this.travelBookingsService.addSupplierReservation(
      tenantId,
      bookingId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('bookings/:bookingId/cost-lines')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_FINANCE_MANAGE)
  addCostLine(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: AddTravelCostLineDto,
    @Req() req: RequestWithContext,
  ) {
    return this.travelBookingsService.addCostLine(
      tenantId,
      bookingId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  // ==================== VISA CASES, VAULT, INSTALLMENTS, COMMISSIONS & REPORTS ====================

  @Get('visa-cases')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_BOOKING_READ)
  listVisaCases(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: TravelScopeQueryDto,
  ) {
    return this.travelOperationsService.listVisaCases(tenantId, user, scope, query);
  }

  @Post('visa-cases')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_VISA_MANAGE)
  createVisaCase(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateTravelVisaCaseDto,
    @Req() req: RequestWithContext,
  ) {
    return this.travelOperationsService.createVisaCase(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Put('visa-cases/:visaCaseId/status')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_VISA_MANAGE)
  updateVisaStatus(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('visaCaseId', new ParseUUIDPipe()) visaCaseId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpdateTravelVisaStatusDto,
    @Req() req: RequestWithContext,
  ) {
    return this.travelOperationsService.updateVisaStatus(
      tenantId,
      visaCaseId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('documents')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_BOOKING_READ)
  listDocuments(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: TravelScopeQueryDto & { bookingId?: string },
  ) {
    return this.travelOperationsService.listDocuments(tenantId, user, scope, query);
  }

  @Post('documents')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_DOCUMENT_MANAGE)
  uploadDocument(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UploadTravelDocumentDto,
    @Req() req: RequestWithContext,
  ) {
    return this.travelOperationsService.uploadDocument(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('bookings/:bookingId/installments')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_FINANCE_MANAGE)
  createInstallment(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateTravelInstallmentDto,
  ) {
    return this.travelOperationsService.createInstallment(tenantId, bookingId, user, scope, dto);
  }

  @Post('installments/:installmentId/collect')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_FINANCE_MANAGE)
  collectInstallment(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('installmentId', new ParseUUIDPipe()) installmentId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CollectTravelInstallmentDto,
    @Req() req: RequestWithContext,
  ) {
    return this.travelOperationsService.collectInstallment(
      tenantId,
      installmentId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('commissions')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_BOOKING_READ)
  listCommissions(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: TravelScopeQueryDto,
  ) {
    return this.travelOperationsService.listCommissions(tenantId, user, scope, query);
  }

  @Post('commissions')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_FINANCE_MANAGE)
  recordCommission(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateTravelAgentCommissionDto,
    @Req() req: RequestWithContext,
  ) {
    return this.travelOperationsService.recordAgentCommission(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('reports/summary')
  @RequirePermissions(PERMISSION_KEYS.TRAVEL_REPORTS_READ)
  getTravelReports(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: TravelScopeQueryDto,
  ) {
    return this.travelOperationsService.getTravelReports(tenantId, user, scope, query);
  }
}
