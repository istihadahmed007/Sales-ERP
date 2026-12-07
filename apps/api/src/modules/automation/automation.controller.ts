import { Body, Controller, Get, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';
import { AuthGuard, CompanyGuard, RolesGuard } from '../auth/auth.guards';
import { CurrentCompany, Roles, type CompanyContext } from '../auth/auth.types';
import { AutomationService } from './automation.service';

class UpdateAutomationConfigDto {
  @IsOptional() @IsBoolean() confirmAutoEmailConsent?: boolean;
  @IsOptional() @IsBoolean() autoSendCustomerEmailsApproved?: boolean;
  @IsOptional() @IsBoolean() enableNewLeadNotification?: boolean;
  @IsOptional() @IsBoolean() newLeadAutoEmail?: boolean;
  @IsOptional() @IsBoolean() enableOverdueFollowUpAlert?: boolean;
  @IsOptional() @IsBoolean() enableStalledOpportunityAlert?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(365) stalledOpportunityDays?: number;
  @IsOptional() @IsBoolean() enableRepDueTodayNotify?: boolean;
  @IsOptional() @IsBoolean() followUpAutoEmail?: boolean;
  @IsOptional() @IsBoolean() enableQuoteFollowUpAlert?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(180) quoteFollowUpDays?: number;
  @IsOptional() @IsBoolean() quoteFollowUpAutoEmail?: boolean;
  @IsOptional() @IsBoolean() enableHighDiscountManagerAlert?: boolean;
  @IsOptional() @IsNumber() @Min(0) @Max(100) quoteDiscountThresholdPercent?: number;
  @IsOptional() @IsBoolean() enableLowStockAlert?: boolean;
  @IsOptional() @IsBoolean() enableCustomerReorderReminder?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(365) customerReorderReminderDays?: number;
  @IsOptional() @IsBoolean() reorderAutoEmail?: boolean;
  @IsOptional() @IsBoolean() enableInvoiceDueReminder?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(60) invoiceDueSoonDays?: number;
  @IsOptional() @IsBoolean() enableOverdueInvoiceNotification?: boolean;
  @IsOptional() @IsBoolean() invoiceOverdueAutoEmail?: boolean;
  @IsOptional() @IsBoolean() enablePaymentConfirmation?: boolean;
  @IsOptional() @IsBoolean() paymentConfirmationAutoEmail?: boolean;
}

@ApiTags('Automation Engine')
@ApiBearerAuth()
@UseGuards(AuthGuard, CompanyGuard)
@Controller('v1/automation')
export class AutomationController {
  constructor(private readonly automationService: AutomationService) {}

  @Get('alerts')
  async getAlerts(@CurrentCompany() ctx: CompanyContext) {
    return this.automationService.evaluateLiveAlerts(ctx.companyId);
  }

  @Get('logs')
  async getLogs(@CurrentCompany() ctx: CompanyContext) {
    return this.automationService.listLogs(ctx.companyId);
  }

  @Patch('config')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin')
  async updateConfig(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: UpdateAutomationConfigDto,
  ) {
    return this.automationService.updateConfig(ctx, body);
  }

  @Post('run')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin')
  async runNow(@CurrentCompany() ctx: CompanyContext) {
    return this.automationService.runCompanyAutomationCycle(ctx.companyId);
  }
}
