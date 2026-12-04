import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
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
  AllocateSalesPaymentDto,
  CalculateCommissionDto,
  CancelSalesOrderDto,
  ConfirmSalesOrderDto,
  ConvertQuotationToOrderDto,
  CreateSalesCommissionRuleDto,
  CreateSalesCreditNoteDto,
  CreateSalesDeliveryDto,
  CreateSalesInvoiceDto,
  CreateSalesOrderDto,
  CreateSalesQuotationDto,
  CreateSalesRefundRequestDto,
  CreateSalesReturnDto,
  CreateSalesTargetDto,
  ProcessRefundDto,
  ReceiveSalesReturnDto,
  RecordSalesPaymentDto,
  RejectQuotationDto,
  RejectRefundDto,
  ReviseQuotationDto,
  SalesReportQueryDto,
  SalesScopeQueryDto,
  UpdateDeliveryStatusDto,
} from '../dto/sales.dto';
import { SalesBillingService } from '../services/sales-billing.service';
import { SalesFulfillmentService } from '../services/sales-fulfillment.service';
import { SalesOrdersService } from '../services/sales-orders.service';
import { SalesReportsService } from '../services/sales-reports.service';

@ApiTags('Sales Management')
@ApiBearerAuth()
@UseGuards(ModuleEntitlementGuard)
@RequireModule(BUSINESS_MODULE_KEYS.SALES)
@Controller('tenants/:tenantId/sales')
export class SalesController {
  constructor(
    private readonly ordersService: SalesOrdersService,
    private readonly fulfillmentService: SalesFulfillmentService,
    private readonly billingService: SalesBillingService,
    private readonly reportsService: SalesReportsService,
  ) {}

  // ==================== QUOTATIONS ====================

  @Get('quotations')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_QUOTE_READ)
  @ApiOperation({ summary: 'List sales quotations & revisions' })
  listQuotations(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: SalesScopeQueryDto,
  ) {
    return this.ordersService.listQuotations(tenantId, actor, scope, query);
  }

  @Post('quotations')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_QUOTE_MANAGE)
  @ApiOperation({ summary: 'Create sales quotation' })
  createQuotation(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateSalesQuotationDto,
    @Req() req: RequestWithContext,
  ) {
    return this.ordersService.createQuotation(tenantId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Post('quotations/:quotationId/revise')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_QUOTE_MANAGE)
  @ApiOperation({ summary: 'Create revised quotation and supersede previous version' })
  reviseQuotation(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('quotationId', ParseUUIDPipe) quotationId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: ReviseQuotationDto,
    @Req() req: RequestWithContext,
  ) {
    return this.ordersService.reviseQuotation(tenantId, quotationId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Post('quotations/:quotationId/submit')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_QUOTE_MANAGE)
  @ApiOperation({ summary: 'Submit quotation for approval' })
  submitQuotation(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('quotationId', ParseUUIDPipe) quotationId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return this.ordersService.submitQuotation(tenantId, quotationId, actor, scope);
  }

  @Post('quotations/:quotationId/approve')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_QUOTE_APPROVE)
  @ApiOperation({ summary: 'Approve submitted quotation' })
  approveQuotation(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('quotationId', ParseUUIDPipe) quotationId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.ordersService.approveQuotation(tenantId, quotationId, actor, scope, extractRequestClientMeta(req));
  }

  @Post('quotations/:quotationId/reject')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_QUOTE_APPROVE)
  @ApiOperation({ summary: 'Reject submitted quotation' })
  rejectQuotation(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('quotationId', ParseUUIDPipe) quotationId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: RejectQuotationDto,
  ) {
    return this.ordersService.rejectQuotation(tenantId, quotationId, actor, scope, dto);
  }

  @Post('quotations/:quotationId/convert')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_ORDER_MANAGE)
  @ApiOperation({ summary: 'Convert approved quotation into Sales Order' })
  convertQuotation(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('quotationId', ParseUUIDPipe) quotationId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: ConvertQuotationToOrderDto,
    @Req() req: RequestWithContext,
  ) {
    return this.ordersService.convertQuotationToOrder(tenantId, quotationId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Get('quotations/:quotationId/print')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_QUOTE_READ)
  @ApiOperation({ summary: 'Printable quotation payload' })
  printQuotation(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('quotationId', ParseUUIDPipe) quotationId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return this.ordersService.getPrintableQuotation(tenantId, quotationId, actor, scope);
  }

  // ==================== SALES ORDERS ====================

  @Get('orders')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_ORDER_READ)
  @ApiOperation({ summary: 'List sales orders' })
  listOrders(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: SalesScopeQueryDto,
  ) {
    return this.ordersService.listOrders(tenantId, actor, scope, query);
  }

  @Post('orders')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_ORDER_MANAGE)
  @ApiOperation({ summary: 'Create draft sales order' })
  createOrder(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateSalesOrderDto,
    @Req() req: RequestWithContext,
  ) {
    return this.ordersService.createSalesOrder(tenantId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Post('orders/:orderId/confirm')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_ORDER_CONFIRM)
  @ApiOperation({ summary: 'Confirm order, reserve stock, and generate backorder Procurement PR if needed' })
  confirmOrder(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: ConfirmSalesOrderDto,
    @Req() req: RequestWithContext,
  ) {
    return this.ordersService.confirmSalesOrder(tenantId, orderId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Post('orders/:orderId/cancel')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_ORDER_CANCEL)
  @ApiOperation({ summary: 'Cancel order and release active inventory reservations' })
  cancelOrder(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CancelSalesOrderDto,
    @Req() req: RequestWithContext,
  ) {
    return this.ordersService.cancelSalesOrder(tenantId, orderId, actor, scope, dto, extractRequestClientMeta(req));
  }

  // ==================== DELIVERIES & TRACKING ====================

  @Get('deliveries')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_DELIVERY_READ)
  @ApiOperation({ summary: 'List shipments & delivery tracking' })
  listDeliveries(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: SalesScopeQueryDto,
  ) {
    return this.fulfillmentService.listDeliveries(tenantId, actor, scope, query);
  }

  @Post('deliveries')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_DELIVERY_MANAGE)
  @ApiOperation({ summary: 'Create sales delivery shipment' })
  createDelivery(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateSalesDeliveryDto,
    @Req() req: RequestWithContext,
  ) {
    return this.fulfillmentService.createDelivery(tenantId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Post('deliveries/:deliveryId/status')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_DELIVERY_MANAGE)
  @ApiOperation({ summary: 'Advance delivery status & issue warehouse stock / COGS on dispatch' })
  updateDeliveryStatus(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('deliveryId', ParseUUIDPipe) deliveryId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpdateDeliveryStatusDto,
    @Req() req: RequestWithContext,
  ) {
    return this.fulfillmentService.updateDeliveryStatus(tenantId, deliveryId, actor, scope, dto, extractRequestClientMeta(req));
  }

  // ==================== INVOICES, PAYMENTS, CREDITS, REFUNDS & RETURNS ====================

  @Get('invoices')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_INVOICE_READ)
  @ApiOperation({ summary: 'List sales invoices' })
  listInvoices(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: SalesScopeQueryDto,
  ) {
    return this.billingService.listInvoices(tenantId, actor, scope, query);
  }

  @Post('invoices')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_INVOICE_MANAGE)
  @ApiOperation({ summary: 'Generate sales invoice and auto-post balanced AR/Revenue/Tax/COGS GL entries' })
  generateInvoice(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateSalesInvoiceDto,
    @Req() req: RequestWithContext,
  ) {
    return this.billingService.generateInvoice(tenantId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Get('invoices/:invoiceId/print')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_INVOICE_READ)
  @ApiOperation({ summary: 'Printable tax invoice payload' })
  printInvoice(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return this.billingService.getPrintableInvoice(tenantId, invoiceId, actor, scope);
  }

  @Get('payments')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_INVOICE_READ)
  @ApiOperation({ summary: 'List customer payment receipts & allocations' })
  listPayments(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: SalesScopeQueryDto,
  ) {
    return this.billingService.listPayments(tenantId, actor, scope, query);
  }

  @Post('payments')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_PAYMENT_MANAGE)
  @ApiOperation({ summary: 'Record partial or full customer payment and allocate to invoices' })
  recordPayment(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: RecordSalesPaymentDto,
    @Req() req: RequestWithContext,
  ) {
    return this.billingService.recordPayment(tenantId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Post('payments/:paymentId/allocate')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_PAYMENT_MANAGE)
  @ApiOperation({ summary: 'Allocate unallocated customer receipt against open invoices' })
  allocatePayment(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: AllocateSalesPaymentDto,
    @Req() req: RequestWithContext,
  ) {
    return this.billingService.allocatePayment(tenantId, paymentId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Get('payments/:paymentId/print')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_INVOICE_READ)
  @ApiOperation({ summary: 'Printable customer receipt payload' })
  printReceipt(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return this.billingService.getPrintableReceipt(tenantId, paymentId, actor, scope);
  }

  @Get('credit-notes')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_INVOICE_READ)
  @ApiOperation({ summary: 'List sales credit notes' })
  listCreditNotes(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: SalesScopeQueryDto,
  ) {
    return this.billingService.listCreditNotes(tenantId, actor, scope, query);
  }

  @Post('credit-notes')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_CREDIT_NOTE_MANAGE)
  @ApiOperation({ summary: 'Issue credit note & post accounting AR/Revenue/Tax reversal entries' })
  createCreditNote(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateSalesCreditNoteDto,
    @Req() req: RequestWithContext,
  ) {
    return this.billingService.createCreditNote(tenantId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Get('refund-requests')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_INVOICE_READ)
  @ApiOperation({ summary: 'List customer refund requests' })
  listRefunds(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: SalesScopeQueryDto,
  ) {
    return this.billingService.listRefundRequests(tenantId, actor, scope, query);
  }

  @Post('refund-requests')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_ORDER_MANAGE)
  @ApiOperation({ summary: 'Submit customer refund request' })
  createRefund(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateSalesRefundRequestDto,
  ) {
    return this.billingService.createRefundRequest(tenantId, actor, scope, dto);
  }

  @Post('refund-requests/:refundId/approve')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_REFUND_MANAGE)
  @ApiOperation({ summary: 'Approve pending customer refund request' })
  approveRefund(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('refundId', ParseUUIDPipe) refundId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return this.billingService.approveRefundRequest(tenantId, refundId, actor, scope);
  }

  @Post('refund-requests/:refundId/reject')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_REFUND_MANAGE)
  @ApiOperation({ summary: 'Reject customer refund request' })
  rejectRefund(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('refundId', ParseUUIDPipe) refundId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: RejectRefundDto,
  ) {
    return this.billingService.rejectRefundRequest(tenantId, refundId, actor, scope, dto);
  }

  @Post('refund-requests/:refundId/process')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_REFUND_MANAGE)
  @ApiOperation({ summary: 'Disburse approved customer refund and post GL refund journal' })
  processRefund(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('refundId', ParseUUIDPipe) refundId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: ProcessRefundDto,
    @Req() req: RequestWithContext,
  ) {
    return this.billingService.processRefundRequest(tenantId, refundId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Get('returns')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_ORDER_READ)
  @ApiOperation({ summary: 'List sales returns' })
  listReturns(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: SalesScopeQueryDto,
  ) {
    return this.fulfillmentService.listReturns(tenantId, actor, scope, query);
  }

  @Post('returns')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_RETURN_MANAGE)
  @ApiOperation({ summary: 'Create sales return (optionally receive & issue credit note immediately)' })
  createReturn(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateSalesReturnDto,
    @Req() req: RequestWithContext,
  ) {
    return this.fulfillmentService.createSalesReturn(tenantId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Post('returns/:returnId/receive')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_RETURN_MANAGE)
  @ApiOperation({ summary: 'Receive sales return, restock warehouse inventory & post COGS reversal' })
  receiveReturn(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('returnId', ParseUUIDPipe) returnId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: ReceiveSalesReturnDto,
    @Req() req: RequestWithContext,
  ) {
    return this.fulfillmentService.receiveSalesReturn(tenantId, returnId, actor, scope, dto, extractRequestClientMeta(req));
  }

  // ==================== TARGETS, COMMISSIONS & SALES REPORTS ====================

  @Get('targets')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_TARGET_READ)
  @ApiOperation({ summary: 'List sales targets with live transactional attainment' })
  listTargets(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: SalesScopeQueryDto,
  ) {
    return this.reportsService.listTargets(tenantId, actor, scope, query);
  }

  @Post('targets')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_TARGET_MANAGE)
  @ApiOperation({ summary: 'Create sales revenue target' })
  createTarget(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateSalesTargetDto,
    @Req() req: RequestWithContext,
  ) {
    return this.reportsService.createTarget(tenantId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Get('commission-rules')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_COMMISSION_READ)
  @ApiOperation({ summary: 'List sales commission rules' })
  listCommissionRules(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: SalesScopeQueryDto,
  ) {
    return this.reportsService.listCommissionRules(tenantId, actor, scope, query);
  }

  @Post('commission-rules')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_COMMISSION_MANAGE)
  @ApiOperation({ summary: 'Create sales commission rule' })
  createCommissionRule(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateSalesCommissionRuleDto,
  ) {
    return this.reportsService.createCommissionRule(tenantId, actor, scope, dto);
  }

  @Get('commissions')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_COMMISSION_READ)
  @ApiOperation({ summary: 'List calculated salesperson commissions' })
  listCommissions(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: SalesScopeQueryDto,
  ) {
    return this.reportsService.listCommissions(tenantId, actor, scope, query);
  }

  @Post('commissions/calculate')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_COMMISSION_MANAGE)
  @ApiOperation({ summary: 'Calculate salesperson commission and sync GL commission accrual/payout' })
  calculateCommission(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CalculateCommissionDto,
    @Req() req: RequestWithContext,
  ) {
    return this.reportsService.calculateCommission(tenantId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Get('reports/summary')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.SALES_REPORTS_READ)
  @ApiOperation({ summary: 'Complete sales performance, funnel, margin, product & team reports from real transactions' })
  getSalesSummaryReport(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: SalesReportQueryDto,
  ) {
    return this.reportsService.getSalesSummaryReport(tenantId, actor, scope, query);
  }
}
