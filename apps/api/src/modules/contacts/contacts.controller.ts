import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  IsBoolean,
  IsOptional,
  IsString,
} from 'class-validator';
import { AuthGuard, CompanyGuard, RolesGuard } from '../auth/auth.guards';
import { CurrentCompany, Roles, type CompanyContext } from '../auth/auth.types';
import { ContactsService } from './contacts.service';

class CreateContactDto {
  @IsString()
  fullName!: string;

  @IsOptional()
  @IsString()
  companyName?: string;

  @IsOptional()
  @IsString()
  jobTitle?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsBoolean()
  marketingOptIn?: boolean;
}

class UpdateContactDto {
  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsString()
  companyName?: string;

  @IsOptional()
  @IsString()
  jobTitle?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsBoolean()
  marketingOptIn?: boolean;

  @IsOptional()
  @IsBoolean()
  unsubscribed?: boolean;
}

class ImportCsvDto {
  @IsString()
  csvText!: string;

  @IsOptional()
  @IsBoolean()
  overwriteManual?: boolean;
}

@ApiTags('Contacts')
@Controller('v1')
export class ContactsController {
  constructor(private readonly contactsService: ContactsService) {}

  @Get('contacts')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard)
  async list(
    @CurrentCompany() ctx: CompanyContext,
    @Query('q') query?: string,
  ) {
    return this.contactsService.list(ctx, query);
  }

  @Post('contacts')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async create(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: CreateContactDto,
  ) {
    return this.contactsService.createManual(ctx, body);
  }

  @Patch('contacts/:id')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async update(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id') id: string,
    @Body() body: UpdateContactDto,
  ) {
    return this.contactsService.updateManual(ctx, id, body);
  }

  @Delete('contacts/:id')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async remove(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id') id: string,
  ) {
    return this.contactsService.deleteContact(ctx, id);
  }

  @Get('contacts/:id/history')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard)
  async history(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id') id: string,
  ) {
    return this.contactsService.getCommunicationHistory(ctx, id);
  }

  @Post('contacts/:id/convert/:target')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async convert(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id') id: string,
    @Param('target') target: 'customer' | 'lead',
  ) {
    return this.contactsService.convertToCustomerOrLead(ctx, id, target);
  }

  @Post('contacts/import-csv')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async importCsv(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: ImportCsvDto,
  ) {
    return this.contactsService.importCsv(
      ctx,
      body.csvText,
      Boolean(body.overwriteManual),
    );
  }

  @Get('contacts/export-csv')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  async exportCsv(@CurrentCompany() ctx: CompanyContext) {
    return this.contactsService.exportCsv(ctx);
  }

  @Get('public/unsubscribe')
  async unsubscribe(@Query('token') token: string) {
    return this.contactsService.processUnsubscribeToken(token);
  }
}
