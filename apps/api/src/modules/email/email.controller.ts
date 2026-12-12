import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { EmailAttachmentType, EmailTemplate } from '@salesflow/shared-types';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { AuthGuard, CompanyGuard, RolesGuard } from '../auth/auth.guards';
import { CurrentCompany, Roles, type CompanyContext } from '../auth/auth.types';
import { EmailService } from './email.service';

class UpsertTemplateDto {
  @IsOptional()
  @IsUUID()
  id?: string;

  @IsOptional()
  @IsString()
  key?: string;

  @IsString()
  name!: string;

  @IsIn([
    'WELCOME',
    'FOLLOW_UP',
    'QUOTE',
    'ORDER',
    'PAYMENT',
    'INVOICE_OVERDUE',
    'REORDER',
    'CUSTOM',
  ])
  category!: EmailTemplate['category'];

  @IsString()
  subject!: string;

  @IsString()
  bodyText!: string;

  @IsOptional()
  @IsString()
  bodyHtml?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

class SendEmailDto {
  @IsEmail()
  toEmail!: string;

  @IsOptional()
  @IsEmail()
  ccEmail?: string;

  @IsString()
  subject!: string;

  @IsString()
  bodyText!: string;

  @IsOptional()
  @IsString()
  bodyHtml?: string;

  @IsOptional()
  @IsIn(['GMAIL', 'SMTP'])
  provider?: 'GMAIL' | 'SMTP';

  @IsOptional()
  @IsUUID()
  templateId?: string;

  @IsOptional()
  @IsUUID()
  contactId?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsUUID()
  leadId?: string;

  @IsOptional()
  @IsUUID()
  quoteId?: string;

  @IsOptional()
  @IsUUID()
  orderId?: string;

  @IsOptional()
  @IsUUID()
  invoiceId?: string;

  @IsOptional()
  @IsIn(['NONE', 'QUOTE_PDF', 'INVOICE_PDF'])
  attachmentType?: EmailAttachmentType;

  @IsOptional()
  @IsUUID()
  attachmentId?: string;

  @IsOptional()
  @IsString()
  scheduledFor?: string;
}

@ApiTags('Email & Templates')
@ApiBearerAuth()
@UseGuards(AuthGuard, CompanyGuard)
@Controller('v1/email')
export class EmailController {
  constructor(private readonly emailService: EmailService) {}

  @Get('templates')
  async listTemplates(@CurrentCompany() ctx: CompanyContext) {
    return this.emailService.listTemplates(ctx.companyId);
  }

  @Post('templates')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales', 'Accountant')
  async saveTemplate(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: UpsertTemplateDto,
  ) {
    return this.emailService.upsertTemplate(ctx, body);
  }

  @Get('messages')
  async listMessages(@CurrentCompany() ctx: CompanyContext) {
    return this.emailService.listMessages(ctx.companyId);
  }

  @Post('send')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales', 'Accountant')
  async sendEmail(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: SendEmailDto,
  ) {
    return this.emailService.sendOrScheduleEmail(ctx.companyId, {
      ...body,
      sentByUserId: ctx.userId,
    });
  }

  @Post('messages/:id/retry')
  @UseGuards(RolesGuard)
  @Roles('Owner', 'Admin', 'Sales', 'Accountant')
  async retryEmail(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.emailService.retryEmail(ctx, id);
  }
}
