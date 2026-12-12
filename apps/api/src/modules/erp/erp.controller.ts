import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { sanitizeFilename } from '../../common/utils/normalization.util';
import { AuthGuard, CompanyGuard, RolesGuard } from '../auth/auth.guards';
import { CurrentCompany, Roles, type CompanyContext } from '../auth/auth.types';
import { PdfService } from '../email/pdf.service';
import { ErpCrmService } from './erp-crm.service';
import {
  AdjustStockDto,
  CreateCustomerDto,
  CreateFollowUpDto,
  CreateInvoiceFromOrderDto,
  CreateLeadDto,
  CreateOrderDto,
  CreateProductDto,
  CreateQuoteDto,
  LegacyMigrationDto,
  RecordPaymentDto,
  UpdateCustomerDto,
  UpdateLeadDto,
  UpdateOrderDeliveryDto,
  UpdateOrderStatusDto,
  UpdateProductDto,
  UpdateQuoteDto,
  UpdateQuoteStatusDto,
  UpdateSettingsDto,
} from './erp.dto';
import { ErpSalesService } from './erp-sales.service';
import { ErpWorkspaceService } from './erp-workspace.service';

@ApiTags('ERP Operations')
@ApiBearerAuth()
@UseGuards(AuthGuard, CompanyGuard)
@Controller('v1')
export class ErpController {
  constructor(
    private readonly workspaceService: ErpWorkspaceService,
    private readonly crmService: ErpCrmService,
    private readonly salesService: ErpSalesService,
    private readonly pdfService: PdfService,
  ) {}

  @Get('workspace')
  async getWorkspace(@CurrentCompany() ctx: CompanyContext) {
    return this.workspaceService.getSnapshot(ctx);
  }

  @Patch('settings')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Accountant')
  async updateSettings(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: UpdateSettingsDto,
  ) {
    return this.workspaceService.updateCompanySettings(ctx, body);
  }

  @Post('migration/localstorage')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin')
  async importLegacyLocalStorage(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: LegacyMigrationDto,
  ) {
    return this.workspaceService.importFilteredLocalStorage(
      ctx,
      body as unknown as Record<string, unknown>,
    );
  }

  // Leads & FollowUps
  @Post('leads')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async createLead(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: CreateLeadDto,
  ) {
    return this.crmService.createLead(ctx, body);
  }

  @Patch('leads/:id')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async updateLead(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateLeadDto,
  ) {
    return this.crmService.updateLead(ctx, id, body);
  }

  @Delete('leads/:id')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async deleteLead(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crmService.deleteLead(ctx, id);
  }

  @Post('leads/:id/convert')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async convertLead(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crmService.convertLeadToCustomer(ctx, id);
  }

  @Post('leads/:id/follow-ups')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async addFollowUp(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) leadId: string,
    @Body() body: CreateFollowUpDto,
  ) {
    return this.crmService.addFollowUp(ctx, leadId, body);
  }

  @Patch('follow-ups/:id/toggle')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async toggleFollowUp(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crmService.toggleFollowUp(ctx, id);
  }

  @Delete('follow-ups/:id')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async deleteFollowUp(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crmService.deleteFollowUp(ctx, id);
  }

  // Customers
  @Post('customers')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales', 'Accountant')
  async createCustomer(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: CreateCustomerDto,
  ) {
    return this.crmService.createCustomer(ctx, body);
  }

  @Patch('customers/:id')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales', 'Accountant')
  async updateCustomer(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCustomerDto,
  ) {
    return this.crmService.updateCustomer(ctx, id, body);
  }

  // Products & Inventory
  @Post('products')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Inventory')
  async createProduct(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: CreateProductDto,
  ) {
    return this.salesService.createProduct(ctx, body);
  }

  @Patch('products/:id')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Inventory')
  async updateProduct(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateProductDto,
  ) {
    return this.salesService.updateProduct(ctx, id, body);
  }

  @Post('products/:id/adjust-stock')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Inventory')
  async adjustStock(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AdjustStockDto,
  ) {
    return this.salesService.adjustStock(ctx, id, body);
  }

  // Quotes
  @Post('quotes')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async createQuote(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: CreateQuoteDto,
  ) {
    return this.salesService.createQuote(ctx, body);
  }

  @Patch('quotes/:id')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async updateQuote(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateQuoteDto,
  ) {
    return this.salesService.updateQuote(ctx, id, body);
  }

  @Patch('quotes/:id/status')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async updateQuoteStatus(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateQuoteStatusDto,
  ) {
    return this.salesService.updateQuoteStatus(ctx, id, body.status);
  }

  @Delete('quotes/:id')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin')
  async deleteQuote(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.salesService.deleteQuote(ctx, id);
  }

  @Post('quotes/:id/convert')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async convertQuoteToOrder(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.salesService.convertQuoteToOrder(ctx, id);
  }

  @Get('quotes/:id/pdf')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales', 'Accountant')
  async downloadQuotePdf(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const pdf = await this.pdfService.generateQuotePdf(ctx.companyId, id);
    const safeName = sanitizeFilename(pdf.filename, 'quote.pdf');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName}"`,
    );
    res.send(pdf.buffer);
  }

  // Sales Orders
  @Post('orders')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async createOrder(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: CreateOrderDto,
  ) {
    return this.salesService.createOrder(ctx, body);
  }

  @Patch('orders/:id/status')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales', 'Inventory')
  async updateOrderStatus(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateOrderStatusDto,
  ) {
    return this.salesService.updateOrderStatus(ctx, id, body.status);
  }

  @Patch('orders/:id/delivery')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales', 'Inventory')
  async updateOrderDelivery(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateOrderDeliveryDto,
  ) {
    return this.salesService.updateOrderDelivery(ctx, id, body.deliveryStatus);
  }

  // Invoices & Payments
  @Post('invoices/from-order/:orderId')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales', 'Accountant')
  async createInvoiceFromOrder(
    @CurrentCompany() ctx: CompanyContext,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() body: CreateInvoiceFromOrderDto,
  ) {
    return this.salesService.createInvoiceFromOrder(ctx, orderId, body);
  }

  @Post('invoices/:id/payments')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Accountant')
  async recordPayment(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) invoiceId: string,
    @Body() body: RecordPaymentDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.salesService.recordPayment(ctx, invoiceId, {
      ...body,
      idempotencyKey,
    });
  }

  @Get('invoices/:id/pdf')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales', 'Accountant')
  async downloadInvoicePdf(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const pdf = await this.pdfService.generateInvoicePdf(ctx.companyId, id);
    const safeName = sanitizeFilename(pdf.filename, 'invoice.pdf');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName}"`,
    );
    res.send(pdf.buffer);
  }
}
