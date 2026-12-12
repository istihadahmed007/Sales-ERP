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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { SystemRoleName } from '@salesflow/shared-types';
import { IsEmail, IsIn, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { SYSTEM_ROLES } from '@salesflow/shared-types';
import { AuthGuard, CompanyGuard, RolesGuard } from './auth.guards';
import { AuthService } from './auth.service';
import { DevWorkspaceService } from './dev-workspace.service';
import {
  CurrentCompany,
  CurrentUser,
  Roles,
  type AuthenticatedUser,
  type CompanyContext,
} from './auth.types';

class OnboardingDto {
  @IsString()
  companyName!: string;

  @IsOptional()
  @IsString()
  legalName?: string;

  @IsOptional()
  @IsString()
  taxId?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsString()
  currency!: string;

  @IsString()
  timezone!: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  defaultTaxRate?: number;

  @IsOptional()
  @IsString()
  defaultPaymentTerms?: string;

  @IsOptional()
  @IsString()
  fullName?: string;
}

class InviteMemberDto {
  @IsEmail()
  email!: string;

  @IsOptional()
  @IsString()
  fullName?: string;

  @IsIn(SYSTEM_ROLES)
  roleName!: SystemRoleName;
}

class UpdateMemberRoleDto {
  @IsIn(SYSTEM_ROLES)
  roleName!: SystemRoleName;
}

@ApiTags('Auth & Team')
@ApiBearerAuth()
@Controller('v1')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly devWorkspace: DevWorkspaceService,
  ) {}

  @Get('auth/bootstrap')
  @UseGuards(AuthGuard)
  async bootstrap(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('x-company-id') requestedCompanyId?: string,
  ) {
    if (this.devWorkspace.isAuthDisabled()) {
      return this.devWorkspace.resolveBootstrap(requestedCompanyId);
    }
    return this.authService.bootstrapSession(user, requestedCompanyId);
  }

  @Post('auth/onboarding')
  @UseGuards(AuthGuard)
  async onboarding(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: OnboardingDto,
  ) {
    if (this.devWorkspace.isAuthDisabled()) {
      const operatorEmail = body.email?.trim()
        ? body.email.trim().toLowerCase()
        : user.email;
      const operatorName =
        body.fullName?.trim() || body.companyName.trim() || user.fullName;
      return this.authService.onboardCompany(
        {
          ...user,
          email: operatorEmail,
          fullName: operatorName,
          emailVerified: true,
        },
        body,
      );
    }
    return this.authService.onboardCompany(user, body);
  }

  @Post('team/invite')
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin')
  async inviteMember(
    @CurrentCompany() ctx: CompanyContext,
    @Body() body: InviteMemberDto,
  ) {
    return this.authService.inviteMember(ctx, body);
  }

  @Patch('team/:membershipId/role')
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin')
  async updateMemberRole(
    @CurrentCompany() ctx: CompanyContext,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @Body() body: UpdateMemberRoleDto,
  ) {
    return this.authService.updateMemberRole(ctx, membershipId, body.roleName);
  }

  @Delete('team/:membershipId')
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin')
  async removeMember(
    @CurrentCompany() ctx: CompanyContext,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
  ) {
    return this.authService.removeMember(ctx, membershipId);
  }
}
