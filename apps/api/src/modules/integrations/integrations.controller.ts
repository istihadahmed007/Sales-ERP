import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { IntegrationProvider } from '@salesflow/shared-types';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import type { Response } from 'express';
import { AuthGuard, CompanyGuard, RolesGuard } from '../auth/auth.guards';
import { CurrentCompany, Roles, type CompanyContext } from '../auth/auth.types';
import { IntegrationsService } from './integrations.service';

const GOOGLE_PROVIDERS = new Set(['GOOGLE_CONTACTS', 'GMAIL']);
const ALL_PROVIDERS = new Set(['GOOGLE_CONTACTS', 'GMAIL', 'SMTP']);

class SyncGoogleContactsDto {
  @IsOptional()
  @IsBoolean()
  overwriteManual?: boolean;
}

class ExportGoogleContactsDto {
  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  contactIds?: string[];
}

class SaveSmtpDto {
  @IsString()
  host!: string;

  @IsInt()
  @Min(1)
  @Max(65535)
  port!: number;

  @IsBoolean()
  secure!: boolean;

  @IsString()
  user!: string;

  @IsOptional()
  @IsString()
  pass?: string;

  @IsEmail()
  fromEmail!: string;

  @IsOptional()
  @IsString()
  fromName?: string;
}

class SendTestSmtpEmailDto {
  @IsOptional()
  @IsEmail()
  toEmail?: string;
}

@ApiTags('Integrations')
@Controller('v1/integrations')
export class IntegrationsController {
  constructor(private readonly integrationsService: IntegrationsService) {}

  @Get('dashboard')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard)
  async dashboard(@CurrentCompany() ctx: CompanyContext) {
    return this.integrationsService.getDashboard(ctx);
  }

  @Post('google/:provider/start')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin')
  startGoogleOAuth(
    @CurrentCompany() ctx: CompanyContext,
    @Param('provider') provider: string,
  ) {
    if (!GOOGLE_PROVIDERS.has(provider)) {
      throw new BadRequestException(
        'Google OAuth provider must be GOOGLE_CONTACTS or GMAIL.',
      );
    }
    return this.integrationsService.startGoogleOAuth(
      ctx,
      provider as 'GOOGLE_CONTACTS' | 'GMAIL',
    );
  }

  @Get('google/callback')
  async googleCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Res() res: Response,
  ) {
    const redirectTarget =
      await this.integrationsService.handleGoogleOAuthCallback({
        code,
        state,
        error,
      });
    res.redirect(redirectTarget);
  }

  @Post(':provider/test')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin')
  async testConnection(
    @CurrentCompany() ctx: CompanyContext,
    @Param('provider') provider: string,
  ) {
    if (!ALL_PROVIDERS.has(provider)) {
      throw new BadRequestException(
        'Integration provider must be GOOGLE_CONTACTS, GMAIL, or SMTP.',
      );
    }
    return this.integrationsService.testConnection(
      ctx,
      provider as IntegrationProvider,
    );
  }

  @Post('google-contacts/sync')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async syncGoogleContacts(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: SyncGoogleContactsDto,
  ) {
    return this.integrationsService.syncGoogleContacts(
      ctx,
      Boolean(body?.overwriteManual),
    );
  }

  @Post('google-contacts/export')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin', 'Sales')
  async exportGoogleContacts(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: ExportGoogleContactsDto,
  ) {
    return this.integrationsService.exportContactsToGoogle(
      ctx,
      body?.contactIds,
    );
  }

  @Post('smtp/configure')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin')
  async saveSmtp(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: SaveSmtpDto,
  ) {
    return this.integrationsService.saveSmtpConfig(ctx, body);
  }

  @Post('smtp/test-email')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin')
  async sendSmtpTestEmail(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: SendTestSmtpEmailDto,
  ) {
    return this.integrationsService.sendSmtpTestEmail(ctx, body?.toEmail);
  }

  @Delete(':provider')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin')
  async disconnect(
    @CurrentCompany() ctx: CompanyContext,
    @Param('provider') provider: string,
  ) {
    if (!ALL_PROVIDERS.has(provider)) {
      throw new BadRequestException(
        'Integration provider must be GOOGLE_CONTACTS, GMAIL, or SMTP.',
      );
    }
    return this.integrationsService.disconnect(
      ctx,
      provider as IntegrationProvider,
    );
  }
}
