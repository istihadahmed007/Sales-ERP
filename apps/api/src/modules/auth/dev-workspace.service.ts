import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  AuthSessionBootstrap,
  SystemRoleName,
} from '@salesflow/shared-types';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedUser, CompanyContext } from './auth.types';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Deterministic UUID used ONLY as the local workspace operator identifier before
 * real authentication is enabled. Never carries a password or login credential.
 */
const DEFAULT_DEV_OPERATOR_ID = '00000000-0000-4000-8000-000000000001';
const DEFAULT_DEV_OPERATOR_EMAIL = 'workspace-operator@local.invalid';
const DEFAULT_DEV_OPERATOR_NAME = 'Workspace Operator';

/**
 * Temporary Development Access Mode (`AUTH_MODE=disabled`).
 *
 * Strictly isolated from production (`NODE_ENV=production` always enforces
 * `AUTH_MODE=supabase`). Keeps every database relation, company scope, audit log,
 * and RBAC guard intact so full Supabase authentication can be re-enabled later
 * simply by setting `AUTH_MODE=supabase`.
 */
@Injectable()
export class DevWorkspaceService implements OnModuleInit {
  private readonly logger = new Logger(DevWorkspaceService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    if (this.isAuthDisabled()) {
      this.logger.warn(
        'TEMPORARY DEVELOPMENT ACCESS MODE ACTIVE (AUTH_MODE=disabled). ' +
          'Authentication is bypassed for local development only. ' +
          'Do NOT expose this instance publicly; set AUTH_MODE=supabase before production deployment.',
      );
    }
  }

  isAuthDisabled(): boolean {
    const nodeEnv =
      this.configService.get<string>('NODE_ENV') ??
      process.env.NODE_ENV ??
      'development';
    if (nodeEnv === 'production') {
      return false;
    }
    const configured = (
      this.configService.get<string>('AUTH_MODE') ??
      process.env.AUTH_MODE ??
      ''
    )
      .trim()
      .toLowerCase();

    if (configured === 'disabled') return true;
    if (configured === 'supabase') return false;

    // Default to direct development workspace in local `development` mode,
    // and strict `supabase` mode in automated `test` runs unless opted in.
    return nodeEnv === 'development';
  }

  private getPinnedCompanyId(): string | undefined {
    const raw = (
      this.configService.get<string>('DEV_WORKSPACE_COMPANY_ID') ??
      process.env.DEV_WORKSPACE_COMPANY_ID ??
      ''
    ).trim();
    if (!raw) return undefined;
    if (!UUID_RE.test(raw)) {
      throw new BadRequestException(
        'DEV_WORKSPACE_COMPANY_ID must be a valid company UUID.',
      );
    }
    return raw;
  }

  private async findPinnedCompany() {
    const pinnedId = this.getPinnedCompanyId();
    if (pinnedId) {
      return this.prisma.company.findUnique({ where: { id: pinnedId } });
    }
    return this.prisma.company.findFirst({
      orderBy: { createdAt: 'asc' },
    });
  }

  private async findPrimaryMembership(companyId: string) {
    const ownerMembership = await this.prisma.companyMembership.findFirst({
      where: {
        companyId,
        status: 'ACTIVE',
        role: { name: 'Owner' },
      },
      include: {
        role: true,
        company: true,
        user: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    if (ownerMembership) return ownerMembership;

    return this.prisma.companyMembership.findFirst({
      where: {
        companyId,
        status: 'ACTIVE',
      },
      include: {
        role: true,
        company: true,
        user: true,
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async resolveDevUser(): Promise<AuthenticatedUser> {
    const company = await this.findPinnedCompany();
    if (company) {
      const membership = await this.findPrimaryMembership(company.id);
      if (membership?.user) {
        return {
          id: membership.user.id,
          email: membership.user.email,
          fullName: membership.user.fullName,
          emailVerified: true,
        };
      }
    }

    const existingUser = await this.prisma.user.findFirst({
      orderBy: { createdAt: 'asc' },
    });
    if (existingUser) {
      return {
        id: existingUser.id,
        email: existingUser.email,
        fullName: existingUser.fullName,
        emailVerified: true,
      };
    }

    return {
      id: DEFAULT_DEV_OPERATOR_ID,
      email: DEFAULT_DEV_OPERATOR_EMAIL,
      fullName: DEFAULT_DEV_OPERATOR_NAME,
      emailVerified: true,
    };
  }

  async resolveBootstrap(
    requestedCompanyId?: string,
  ): Promise<AuthSessionBootstrap> {
    const trimmedReq = requestedCompanyId?.trim() || undefined;
    if (trimmedReq && !UUID_RE.test(trimmedReq)) {
      throw new BadRequestException(
        'Invalid X-Company-Id header format; expected a valid company UUID.',
      );
    }

    const company = await this.findPinnedCompany();
    if (!company) {
      const operator = await this.resolveDevUser();
      return {
        user: {
          id: operator.id,
          email: operator.email,
          fullName: operator.fullName,
        },
        activeCompanyId: null,
        companies: [],
        needsOnboarding: true,
      };
    }

    if (trimmedReq && trimmedReq !== company.id) {
      throw new ForbiddenException(
        'Arbitrary company switching is disabled in temporary development workspace mode.',
      );
    }

    const membership = await this.findPrimaryMembership(company.id);
    const operator = membership?.user
      ? {
          id: membership.user.id,
          email: membership.user.email,
          fullName: membership.user.fullName,
        }
      : await this.resolveDevUser();

    return {
      user: {
        id: operator.id,
        email: operator.email,
        fullName: operator.fullName,
      },
      activeCompanyId: company.id,
      companies: [
        {
          companyId: company.id,
          name: company.name,
          roleName: (membership?.role?.name ?? 'Owner') as SystemRoleName,
          currency: company.baseCurrency,
          timezone: company.timezone,
        },
      ],
      needsOnboarding: false,
    };
  }

  async resolveCompanyContext(
    requestedCompanyId?: string,
  ): Promise<CompanyContext> {
    const trimmedReq = requestedCompanyId?.trim() || undefined;
    if (trimmedReq && !UUID_RE.test(trimmedReq)) {
      throw new BadRequestException(
        'Invalid X-Company-Id header format; expected a valid company UUID.',
      );
    }

    const company = await this.findPinnedCompany();
    if (!company) {
      throw new ForbiddenException(
        'No active company workspace found. Complete company setup first.',
      );
    }

    if (trimmedReq && trimmedReq !== company.id) {
      throw new ForbiddenException(
        'Arbitrary company switching is disabled in temporary development workspace mode.',
      );
    }

    const membership = await this.findPrimaryMembership(company.id);
    if (!membership) {
      throw new ForbiddenException(
        'Workspace exists without an active operator membership. Complete company setup first.',
      );
    }

    return {
      companyId: company.id,
      membershipId: membership.id,
      roleId: membership.roleId,
      roleName: membership.role.name as SystemRoleName,
      userId: membership.userId,
      userEmail: membership.user.email,
      userName: membership.user.fullName,
      currency: company.baseCurrency,
      timezone: company.timezone,
    };
  }
}
