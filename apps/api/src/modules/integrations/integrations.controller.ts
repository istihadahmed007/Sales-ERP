import {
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
  IsBoolean,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import type { Response } from 'express';
import { AuthGuard, CompanyGuard, RolesGuard } from '../auth/auth.guards';
import { CurrentCompany, Roles, type CompanyContext } from '../auth/auth.types';
import { IntegrationsService } from './integrations.service';

class SyncGoogleContactsDto {
  @IsOptional()
  @IsBoolean()
  overwriteManual?: boolean;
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
    @Param('provider') provider: 'GOOGLE_CONTACTS' | 'GMAIL',
  ) {
    return this.integrationsService.startGoogleOAuth(ctx, provider);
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
    @Param('provider') provider: IntegrationProvider,
  ) {
    return this.integrationsService.testConnection(ctx, provider);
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

  @Delete(':provider')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin')
  async disconnect(
    @CurrentCompany() ctx: CompanyContext,
    @Param('provider') provider: IntegrationProvider,
  ) {
    return this.integrationsService.disconnect(ctx, provider);
  }
}
