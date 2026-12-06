import { ForbiddenException, Injectable } from '@nestjs/common';
import { AuditOutcome, DeviceType } from '@prisma/client';
import { ApiErrorCode } from '@salesflow/contracts';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { AppConfigService } from '../../../config/app-config.service';
import { AuditService } from '../../audit/audit.service';
import { DemoAccountType, DemoLoginDto } from '../dto/demo-auth.dto';
import { AuthService, AuthTokenPairResponse, RequestClientMeta } from './auth.service';
import { DEMO_PUBLIC_ACCOUNTS, DemoAccountDescriptor } from './demo-constants';
import { DemoSeederService } from './demo-seeder.service';

export interface DemoAuthStatusResponse {
  enabled: boolean;
  environment: string;
  reasonCode: string;
  reason: string;
  accounts: DemoAccountDescriptor[];
  activeDemoTenant: {
    id: string;
    name: string;
    slug: string;
  } | null;
}

const DEMO_REASON_MESSAGES: Record<string, string> = {
  ok: 'Demo preview authentication is enabled.',
  demo_auth_disabled: 'Demo authentication is disabled (DEMO_AUTH_ENABLED=false).',
  demo_auth_blocked_in_production:
    'Demo authentication is strictly forbidden in production deployments.',
  demo_auth_unsupported_environment:
    'Demo authentication is only permitted in Vercel Preview or local development.',
};

@Injectable()
export class DemoAuthService {
  constructor(
    private readonly appConfig: AppConfigService,
    private readonly authService: AuthService,
    private readonly demoSeeder: DemoSeederService,
    private readonly auditService: AuditService,
  ) {}

  async getStatus(): Promise<DemoAuthStatusResponse> {
    const evalResult = this.appConfig.evaluateDemoAuth();
    const reason =
      DEMO_REASON_MESSAGES[evalResult.reasonCode] ?? 'Demo authentication is disabled.';
    if (!evalResult.enabled) {
      return {
        enabled: false,
        environment: evalResult.environment,
        reasonCode: evalResult.reasonCode,
        reason,
        accounts: [],
        activeDemoTenant: null,
      };
    }

    const activeTenant = await this.demoSeeder.getActiveDemoTenantSummary();
    return {
      enabled: true,
      environment: evalResult.environment,
      reasonCode: evalResult.reasonCode,
      reason,
      accounts: DEMO_PUBLIC_ACCOUNTS,
      activeDemoTenant: activeTenant,
    };
  }

  async loginDemo(
    dto: DemoLoginDto,
    meta: RequestClientMeta,
  ): Promise<AuthTokenPairResponse> {
    const evalResult = this.appConfig.evaluateDemoAuth();
    const reason =
      DEMO_REASON_MESSAGES[evalResult.reasonCode] ?? 'Demo authentication is disabled.';
    if (!evalResult.enabled) {
      await this.auditService
        .record({
          action: 'AUTH_DEMO_LOGIN_DENIED',
          resourceType: 'auth_demo',
          outcome: AuditOutcome.DENIED,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: {
            accountType: dto.accountType,
            environment: evalResult.environment,
            reasonCode: evalResult.reasonCode,
          },
        })
        .catch(() => undefined);

      throw new ForbiddenException({
        code: ApiErrorCode.DEMO_AUTH_DISABLED,
        message: reason,
      });
    }

    const seeded = dto.resetBeforeLogin
      ? await this.demoSeeder.resetDemoData()
      : await this.demoSeeder.ensureDemoSeeded();

    const targetUser =
      dto.accountType === DemoAccountType.PLATFORM_ADMIN
        ? seeded.platformAdmin
        : seeded.workspaceAdmin;

    if (!targetUser.isDemo) {
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'Refusing to issue demo session for a non-demo user account',
      });
    }

    return this.authService.issueSessionForVerifiedUser(
      targetUser,
      {
        deviceName:
          dto.deviceName ??
          (dto.accountType === DemoAccountType.PLATFORM_ADMIN
            ? 'Demo Super Admin Browser'
            : 'Demo Workspace Browser'),
        deviceType: dto.deviceType ?? DeviceType.WEB,
      },
      meta,
      'AUTH_DEMO_LOGIN_SUCCESS',
      {
        demoAccountType: dto.accountType,
        demoTenantId: seeded.tenantId,
        environment: evalResult.environment,
        resetBeforeLogin: Boolean(dto.resetBeforeLogin),
      },
    );
  }

  async resetDemoWorkspace(actor: AuthenticatedUser, meta: RequestClientMeta) {
    const evalResult = this.appConfig.evaluateDemoAuth();
    const reason =
      DEMO_REASON_MESSAGES[evalResult.reasonCode] ?? 'Demo authentication is disabled.';
    if (!evalResult.enabled) {
      throw new ForbiddenException({
        code: ApiErrorCode.DEMO_AUTH_DISABLED,
        message: reason,
      });
    }

    if (!actor.isDemo) {
      await this.auditService
        .record({
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'AUTH_DEMO_RESET_DENIED',
          resourceType: 'auth_demo',
          outcome: AuditOutcome.DENIED,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { reason: 'non_demo_actor' },
        })
        .catch(() => undefined);

      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'Demo data reset can only be invoked from an active demo account session',
      });
    }

    const result = await this.demoSeeder.resetDemoData({
      preserveUserId: actor.userId,
      preserveSessionId: actor.sessionId,
    });

    await this.auditService.record({
      tenantId: result.tenantId,
      actorUserId: actor.userId,
      actorSessionId: actor.sessionId,
      action: 'AUTH_DEMO_DATA_RESET',
      resourceType: 'demo_sandbox',
      resourceId: result.tenantId,
      outcome: AuditOutcome.SUCCESS,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
      metadata: {
        environment: evalResult.environment,
        archivedTenantsCount: result.archivedTenantsCount,
        preservedSessionId: actor.sessionId,
      },
    });

    return {
      reset: true,
      environment: evalResult.environment,
      tenantId: result.tenantId,
      tenantName: result.tenantName,
      archivedTenantsCount: result.archivedTenantsCount,
      resetAt: new Date().toISOString(),
    };
  }
}
