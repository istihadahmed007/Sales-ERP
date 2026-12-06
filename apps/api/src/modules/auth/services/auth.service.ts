import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AuditOutcome,
  AuthTokenType,
  DeviceType,
  OAuthProvider,
  Prisma,
  User,
  UserStatus,
} from '@prisma/client';
import { ApiErrorCode } from '@salesflow/contracts';
import { SYSTEM_JOB_NAMES } from '@salesflow/shared';
import crypto from 'node:crypto';
import { AppConfigService } from '../../../config/app-config.service';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { QueueService } from '../../../infrastructure/queue/queue.service';
import { AuditService } from '../../audit/audit.service';
import { LoginDto, PlatformAdminBootstrapDto, RegisterDto, ResetPasswordDto } from '../dto/auth.dto';
import {
  bootstrapFirstPlatformAdmin,
  PlatformBootstrapError,
} from '../../platform-admin/bootstrap-platform-admin';
import { GoogleOAuthService, VerifiedGoogleProfile } from './google-oauth.service';
import { PasswordHasherService } from './password-hasher.service';
import { TokenService } from './token.service';

export interface RequestClientMeta {
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

export interface AuthTokenPairResponse {
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    displayName: string;
    avatarUrl: string | null;
    emailVerified: boolean;
    isPlatformOperator: boolean;
    isDemo?: boolean;
  };
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  refreshExpiresAt: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly appConfig: AppConfigService,
    private readonly hasher: PasswordHasherService,
    private readonly tokenService: TokenService,
    private readonly googleOAuth: GoogleOAuthService,
    private readonly queueService: QueueService,
    private readonly auditService: AuditService,
  ) {}

  async register(dto: RegisterDto, meta: RequestClientMeta) {
    const email = dto.email.trim().toLowerCase();
    const passwordHash = await this.hasher.hashPassword(dto.password);
    const rawToken = this.hasher.generateOpaqueToken();
    const tokenHash = this.hasher.hashToken(rawToken);
    const expiresAt = new Date(
      Date.now() + this.appConfig.emailVerificationTtlMinutes * 60 * 1000,
    );

    const user = await this.prisma.withSystemContext(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { email },
        select: { id: true },
      });

      if (existing) {
        throw new ConflictException({
          code: ApiErrorCode.CONFLICT,
          message: 'An account with this email already exists',
        });
      }

      const created = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: dto.firstName,
          lastName: dto.lastName,
          displayName: `${dto.firstName} ${dto.lastName}`.trim(),
          phone: dto.phone,
          locale: dto.locale ?? 'en-US',
          timezone: dto.timezone ?? 'UTC',
          status: UserStatus.PENDING_VERIFICATION,
        },
      });

      await tx.authToken.create({
        data: {
          userId: created.id,
          type: AuthTokenType.EMAIL_VERIFICATION,
          tokenHash,
          expiresAt,
          requestedIp: meta.ipAddress,
        },
      });

      await this.auditService.record(
        {
          actorUserId: created.id,
          action: 'AUTH_REGISTER',
          resourceType: 'user',
          resourceId: created.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return created;
    });

    await this.queueService.enqueueAuthEmail(SYSTEM_JOB_NAMES.SEND_VERIFICATION_EMAIL, {
      to: user.email,
      subject: 'Verify your SalesFlow ERP email address',
      template: 'verify-email',
      actionUrl: `${this.appConfig.webUrl}/verify-email?token=${rawToken}`,
      expiresAt: expiresAt.toISOString(),
    });

    return {
      userId: user.id,
      email: user.email,
      status: user.status,
      verificationRequired: true,
    };
  }

  async verifyEmail(rawToken: string, meta: RequestClientMeta) {
    const tokenHash = this.hasher.hashToken(rawToken);
    const now = new Date();

    const verifiedUser = await this.prisma.withSystemContext(async (tx) => {
      const record = await tx.authToken.findUnique({
        where: { tokenHash },
        include: { user: true },
      });

      if (
        !record ||
        record.type !== AuthTokenType.EMAIL_VERIFICATION ||
        record.consumedAt !== null ||
        record.expiresAt <= now
      ) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Verification token is invalid or has expired',
        });
      }

      const updatedConsumed = await tx.authToken.updateMany({
        where: { id: record.id, consumedAt: null },
        data: { consumedAt: now },
      });

      if (updatedConsumed.count !== 1) {
        throw new BadRequestException('Verification token has already been used');
      }

      const updatedUser = await tx.user.update({
        where: { id: record.userId },
        data: {
          emailVerifiedAt: record.user.emailVerifiedAt ?? now,
          status:
            record.user.status === UserStatus.PENDING_VERIFICATION
              ? UserStatus.ACTIVE
              : record.user.status,
        },
      });

      await this.auditService.record(
        {
          actorUserId: updatedUser.id,
          action: 'AUTH_EMAIL_VERIFIED',
          resourceType: 'user',
          resourceId: updatedUser.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return updatedUser;
    });

    return {
      verified: true,
      email: verifiedUser.email,
      status: verifiedUser.status,
    };
  }

  async resendVerification(emailInput: string, meta: RequestClientMeta) {
    const email = emailInput.trim().toLowerCase();
    const rawToken = this.hasher.generateOpaqueToken();
    const tokenHash = this.hasher.hashToken(rawToken);
    const expiresAt = new Date(
      Date.now() + this.appConfig.emailVerificationTtlMinutes * 60 * 1000,
    );

    const target = await this.prisma.withSystemContext(async (tx) => {
      const user = await tx.user.findFirst({
        where: { email, deletedAt: null },
      });

      if (!user || user.emailVerifiedAt !== null) {
        return null;
      }

      await tx.authToken.updateMany({
        where: {
          userId: user.id,
          type: AuthTokenType.EMAIL_VERIFICATION,
          consumedAt: null,
        },
        data: { consumedAt: new Date() },
      });

      await tx.authToken.create({
        data: {
          userId: user.id,
          type: AuthTokenType.EMAIL_VERIFICATION,
          tokenHash,
          expiresAt,
          requestedIp: meta.ipAddress,
        },
      });

      return user;
    });

    if (target) {
      await this.queueService.enqueueAuthEmail(SYSTEM_JOB_NAMES.SEND_VERIFICATION_EMAIL, {
        to: target.email,
        subject: 'Verify your SalesFlow ERP email address',
        template: 'verify-email',
        actionUrl: `${this.appConfig.webUrl}/verify-email?token=${rawToken}`,
        expiresAt: expiresAt.toISOString(),
      });
    }

    return {
      sent: true,
      message: 'If the account exists and is pending verification, an email has been queued',
    };
  }

  async login(dto: LoginDto, meta: RequestClientMeta): Promise<AuthTokenPairResponse> {
    const email = dto.email.trim().toLowerCase();
    const now = new Date();

    const user = await this.prisma.withSystemContext((tx) =>
      tx.user.findFirst({
        where: { email, deletedAt: null },
      }),
    );

    if (user?.isDemo && !this.appConfig.isDemoAuthAllowed) {
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'Demo authentication is disabled in this environment',
      });
    }

    if (!user || !user.passwordHash) {
      await this.auditService.record({
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'user',
        outcome: AuditOutcome.FAILURE,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: { reason: 'invalid_credentials' },
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.lockedUntil && user.lockedUntil > now) {
      await this.auditService.record({
        actorUserId: user.id,
        action: 'AUTH_LOGIN_LOCKED',
        resourceType: 'user',
        resourceId: user.id,
        outcome: AuditOutcome.DENIED,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
      throw new ForbiddenException('Account is temporarily locked due to repeated failed attempts');
    }

    const passwordValid = await this.hasher.verifyPassword(dto.password, user.passwordHash);
    if (!passwordValid) {
      const nextFailed = user.failedLoginCount + 1;
      const shouldLock = nextFailed >= this.appConfig.maxFailedLogins;
      const lockedUntil = shouldLock
        ? new Date(Date.now() + this.appConfig.lockoutMinutes * 60 * 1000)
        : null;

      await this.prisma.withSystemContext(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: {
            failedLoginCount: shouldLock ? 0 : nextFailed,
            lockedUntil,
          },
        });

        await this.auditService.record(
          {
            actorUserId: user.id,
            action: shouldLock ? 'AUTH_ACCOUNT_LOCKED' : 'AUTH_LOGIN_FAILED',
            resourceType: 'user',
            resourceId: user.id,
            outcome: shouldLock ? AuditOutcome.DENIED : AuditOutcome.FAILURE,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );
      });

      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.status === UserStatus.SUSPENDED || user.status === UserStatus.LOCKED) {
      throw new ForbiddenException('Account access is suspended');
    }

    if (!user.emailVerifiedAt || user.status === UserStatus.PENDING_VERIFICATION) {
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'Email address must be verified before logging in',
      });
    }

    return this.createSessionAndTokens(
      user,
      {
        deviceName: dto.deviceName,
        deviceType: dto.deviceType ?? DeviceType.WEB,
      },
      meta,
      'AUTH_LOGIN_SUCCESS',
    );
  }

  async forgotPassword(emailInput: string, meta: RequestClientMeta) {
    const email = emailInput.trim().toLowerCase();
    const rawToken = this.hasher.generateOpaqueToken();
    const tokenHash = this.hasher.hashToken(rawToken);
    const expiresAt = new Date(
      Date.now() + this.appConfig.passwordResetTtlMinutes * 60 * 1000,
    );

    const target = await this.prisma.withSystemContext(async (tx) => {
      const user = await tx.user.findFirst({
        where: { email, deletedAt: null },
      });

      if (!user || user.status === UserStatus.SUSPENDED || user.status === UserStatus.LOCKED) {
        return null;
      }

      await tx.authToken.updateMany({
        where: {
          userId: user.id,
          type: AuthTokenType.PASSWORD_RESET,
          consumedAt: null,
        },
        data: { consumedAt: new Date() },
      });

      await tx.authToken.create({
        data: {
          userId: user.id,
          type: AuthTokenType.PASSWORD_RESET,
          tokenHash,
          expiresAt,
          requestedIp: meta.ipAddress,
        },
      });

      await this.auditService.record(
        {
          actorUserId: user.id,
          action: 'AUTH_PASSWORD_RESET_REQUESTED',
          resourceType: 'user',
          resourceId: user.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return user;
    });

    if (target) {
      await this.queueService.enqueueAuthEmail(SYSTEM_JOB_NAMES.SEND_PASSWORD_RESET_EMAIL, {
        to: target.email,
        subject: 'Reset your SalesFlow ERP password',
        template: 'password-reset',
        actionUrl: `${this.appConfig.webUrl}/reset-password?token=${rawToken}`,
        expiresAt: expiresAt.toISOString(),
      });
    }

    return {
      requested: true,
      message: 'If an eligible account exists, password reset instructions have been sent',
    };
  }

  async resetPassword(dto: ResetPasswordDto, meta: RequestClientMeta) {
    const tokenHash = this.hasher.hashToken(dto.token);
    const newPasswordHash = await this.hasher.hashPassword(dto.newPassword);
    const now = new Date();

    await this.prisma.withSystemContext(async (tx) => {
      const tokenRecord = await tx.authToken.findUnique({
        where: { tokenHash },
      });

      if (
        !tokenRecord ||
        tokenRecord.type !== AuthTokenType.PASSWORD_RESET ||
        tokenRecord.consumedAt !== null ||
        tokenRecord.expiresAt <= now
      ) {
        throw new BadRequestException('Password reset token is invalid or has expired');
      }

      const targetUser = await tx.user.findUnique({
        where: { id: tokenRecord.userId },
      });

      if (
        !targetUser ||
        targetUser.deletedAt !== null ||
        targetUser.status === UserStatus.SUSPENDED ||
        targetUser.status === UserStatus.LOCKED
      ) {
        throw new ForbiddenException('Account access is suspended');
      }

      const consumed = await tx.authToken.updateMany({
        where: { id: tokenRecord.id, consumedAt: null },
        data: { consumedAt: now },
      });

      if (consumed.count !== 1) {
        throw new BadRequestException('Password reset token has already been used');
      }

      await tx.user.update({
        where: { id: tokenRecord.userId },
        data: {
          passwordHash: newPasswordHash,
          passwordChangedAt: now,
          tokenVersion: { increment: 1 },
          failedLoginCount: 0,
          lockedUntil: null,
          emailVerifiedAt: targetUser.emailVerifiedAt ?? now,
          status:
            targetUser.status === UserStatus.PENDING_VERIFICATION
              ? UserStatus.ACTIVE
              : targetUser.status,
        },
      });

      await tx.userSession.updateMany({
        where: { userId: tokenRecord.userId, revokedAt: null },
        data: {
          revokedAt: now,
          revokedReason: 'PASSWORD_RESET',
        },
      });

      await this.auditService.record(
        {
          actorUserId: tokenRecord.userId,
          action: 'AUTH_PASSWORD_RESET_COMPLETED',
          resourceType: 'user',
          resourceId: tokenRecord.userId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );
    });

    return { reset: true };
  }

  async refresh(rawRefreshToken: string, meta: RequestClientMeta): Promise<AuthTokenPairResponse> {
    const claims = await this.tokenService.verifyRefreshToken(rawRefreshToken);
    const incomingHash = this.hasher.hashToken(rawRefreshToken);
    const now = new Date();

    const outcome = await this.prisma.withSystemContext<
      | { ok: true; tokens: AuthTokenPairResponse }
      | { ok: false; message: string }
    >(async (tx) => {
      const session = await tx.userSession.findUnique({
        where: { id: claims.sid },
        include: { user: true },
      });

      if (!session || session.userId !== claims.sub || session.tokenFamilyId !== claims.fam) {
        return { ok: false, message: 'Invalid refresh session' };
      }

      if (session.revokedAt !== null || session.expiresAt <= now) {
        await this.auditService.record(
          {
            actorUserId: session.userId,
            actorSessionId: session.id,
            action: 'AUTH_REFRESH_REJECTED',
            resourceType: 'session',
            resourceId: session.id,
            outcome: AuditOutcome.DENIED,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: {
              reason: session.revokedAt ? 'session_revoked' : 'session_expired',
            },
          },
          tx,
        );
        return { ok: false, message: 'Session has expired or been revoked' };
      }

      const hashMatches = this.hasher.timingSafeEqualHex(incomingHash, session.refreshTokenHash);
      if (!hashMatches || claims.gen !== session.generation) {
        await tx.userSession.update({
          where: { id: session.id },
          data: {
            revokedAt: now,
            revokedReason: 'REFRESH_TOKEN_REUSE_DETECTED',
          },
        });

        await this.auditService.record(
          {
            actorUserId: session.userId,
            actorSessionId: session.id,
            action: 'AUTH_REFRESH_REUSE_DETECTED',
            resourceType: 'session',
            resourceId: session.id,
            outcome: AuditOutcome.DENIED,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: {
              presentedGeneration: claims.gen,
              expectedGeneration: session.generation,
            },
          },
          tx,
        );

        return { ok: false, message: 'Refresh token reuse detected; session revoked' };
      }

      if (
        session.user.deletedAt !== null ||
        session.user.status !== UserStatus.ACTIVE ||
        session.user.tokenVersion !== claims.tv ||
        (session.user.isDemo && !this.appConfig.isDemoAuthAllowed)
      ) {
        return { ok: false, message: 'User session is no longer valid' };
      }

      const nextGeneration = session.generation + 1;
      const [{ token: accessToken, expiresInSeconds }, { token: nextRefreshToken, expiresAt }] =
        await Promise.all([
          this.tokenService.signAccessToken({
            userId: session.userId,
            sessionId: session.id,
            tokenVersion: session.user.tokenVersion,
          }),
          this.tokenService.signRefreshToken({
            userId: session.userId,
            sessionId: session.id,
            familyId: session.tokenFamilyId,
            generation: nextGeneration,
            tokenVersion: session.user.tokenVersion,
          }),
        ]);

      const nextRefreshHash = this.hasher.hashToken(nextRefreshToken);
      const rotated = await tx.userSession.updateMany({
        where: {
          id: session.id,
          generation: claims.gen,
          revokedAt: null,
        },
        data: {
          generation: nextGeneration,
          refreshTokenHash: nextRefreshHash,
          expiresAt,
          lastActivityAt: now,
          ipAddress: meta.ipAddress ?? session.ipAddress,
          userAgent: meta.userAgent ?? session.userAgent,
        },
      });

      if (rotated.count !== 1) {
        await tx.userSession.update({
          where: { id: session.id },
          data: {
            revokedAt: now,
            revokedReason: 'CONCURRENT_REFRESH_CONFLICT',
          },
        });
        return { ok: false, message: 'Concurrent refresh detected; session revoked' };
      }

      await this.auditService.record(
        {
          actorUserId: session.userId,
          actorSessionId: session.id,
          action: 'AUTH_TOKEN_REFRESHED',
          resourceType: 'session',
          resourceId: session.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return {
        ok: true,
        tokens: {
          user: this.serializeUser(session.user),
          sessionId: session.id,
          accessToken,
          refreshToken: nextRefreshToken,
          expiresInSeconds,
          refreshExpiresAt: expiresAt.toISOString(),
        },
      };
    });

    if (!outcome.ok) {
      throw new UnauthorizedException(outcome.message);
    }

    return outcome.tokens;
  }

  async logout(userId: string, sessionId: string, meta: RequestClientMeta) {
    const now = new Date();
    await this.prisma.withSystemContext(async (tx) => {
      await tx.userSession.updateMany({
        where: { id: sessionId, userId, revokedAt: null },
        data: {
          revokedAt: now,
          revokedReason: 'USER_LOGOUT',
        },
      });

      await this.auditService.record(
        {
          actorUserId: userId,
          actorSessionId: sessionId,
          action: 'AUTH_LOGOUT',
          resourceType: 'session',
          resourceId: sessionId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );
    });

    return { loggedOut: true };
  }

  async beginGoogleOAuth() {
    return this.googleOAuth.createAuthorizationUrl();
  }

  async completeGoogleOAuthCallback(
    code: string,
    state: string,
    meta: RequestClientMeta,
  ): Promise<AuthTokenPairResponse> {
    const profile = await this.googleOAuth.exchangeAuthorizationCode(code, state);
    return this.upsertAndSignInGoogleUser(
      profile,
      { deviceType: DeviceType.WEB, deviceName: 'Google OAuth Web' },
      meta,
    );
  }

  async authenticateWithGoogleIdToken(
    idToken: string,
    device: { deviceName?: string; deviceType?: DeviceType },
    meta: RequestClientMeta,
  ): Promise<AuthTokenPairResponse> {
    const profile = await this.googleOAuth.verifyIdToken(idToken);
    return this.upsertAndSignInGoogleUser(profile, device, meta);
  }

  private async upsertAndSignInGoogleUser(
    profile: VerifiedGoogleProfile,
    device: { deviceName?: string; deviceType?: DeviceType },
    meta: RequestClientMeta,
  ): Promise<AuthTokenPairResponse> {
    const now = new Date();
    const pictureUrl = profile.picture?.trim().slice(0, 512) || undefined;
    const user = await this.prisma.withSystemContext(async (tx) => {
      const existingIdentity = await tx.userOAuthIdentity.findUnique({
        where: {
          provider_providerAccountId: {
            provider: OAuthProvider.GOOGLE,
            providerAccountId: profile.sub,
          },
        },
        include: { user: true },
      });

      if (existingIdentity) {
        if (
          existingIdentity.user.deletedAt !== null ||
          existingIdentity.user.status === UserStatus.SUSPENDED ||
          existingIdentity.user.status === UserStatus.LOCKED
        ) {
          throw new ForbiddenException('Account access is suspended');
        }

        const priorGooglePicture =
          existingIdentity.profile &&
          typeof existingIdentity.profile === 'object' &&
          'picture' in existingIdentity.profile &&
          typeof (existingIdentity.profile as { picture?: unknown }).picture === 'string'
            ? (existingIdentity.profile as { picture: string }).picture.trim().slice(0, 512)
            : null;
        const nextAvatarUrl =
          !existingIdentity.user.avatarUrl ||
          (priorGooglePicture && existingIdentity.user.avatarUrl === priorGooglePicture)
            ? (pictureUrl ?? existingIdentity.user.avatarUrl)
            : existingIdentity.user.avatarUrl;

        await tx.userOAuthIdentity.update({
          where: { id: existingIdentity.id },
          data: {
            email: profile.email,
            emailVerified: profile.emailVerified,
            profile: profile as unknown as Prisma.InputJsonValue,
            lastUsedAt: now,
          },
        });

        return tx.user.update({
          where: { id: existingIdentity.userId },
          data: {
            emailVerifiedAt: existingIdentity.user.emailVerifiedAt ?? now,
            status:
              existingIdentity.user.status === UserStatus.PENDING_VERIFICATION
                ? UserStatus.ACTIVE
                : existingIdentity.user.status,
            avatarUrl: nextAvatarUrl,
          },
        });
      }

      const existingUserByEmail = await tx.user.findUnique({
        where: { email: profile.email },
      });

      if (existingUserByEmail) {
        if (
          existingUserByEmail.deletedAt !== null ||
          existingUserByEmail.status === UserStatus.SUSPENDED ||
          existingUserByEmail.status === UserStatus.LOCKED
        ) {
          throw new ForbiddenException('Account access is suspended');
        }

        const existingGoogleLink = await tx.userOAuthIdentity.findFirst({
          where: {
            userId: existingUserByEmail.id,
            provider: OAuthProvider.GOOGLE,
          },
          select: { id: true, providerAccountId: true },
        });
        if (existingGoogleLink && existingGoogleLink.providerAccountId !== profile.sub) {
          throw new ConflictException({
            code: ApiErrorCode.CONFLICT,
            message: 'A different Google identity is already linked to this account',
          });
        }

        const wasUnverifiedWithPassword =
          existingUserByEmail.status === UserStatus.PENDING_VERIFICATION &&
          !existingUserByEmail.emailVerifiedAt &&
          Boolean(existingUserByEmail.passwordHash);

        if (wasUnverifiedWithPassword) {
          await tx.authToken.updateMany({
            where: {
              userId: existingUserByEmail.id,
              consumedAt: null,
            },
            data: { consumedAt: now },
          });
        }

        await tx.userOAuthIdentity.create({
          data: {
            userId: existingUserByEmail.id,
            provider: OAuthProvider.GOOGLE,
            providerAccountId: profile.sub,
            email: profile.email,
            emailVerified: profile.emailVerified,
            profile: profile as unknown as Prisma.InputJsonValue,
            lastUsedAt: now,
          },
        });

        return tx.user.update({
          where: { id: existingUserByEmail.id },
          data: {
            emailVerifiedAt: existingUserByEmail.emailVerifiedAt ?? now,
            status: UserStatus.ACTIVE,
            avatarUrl: existingUserByEmail.avatarUrl ?? pictureUrl,
            ...(wasUnverifiedWithPassword ? { passwordHash: null } : {}),
          },
        });
      }

      const firstName = (profile.givenName?.trim() || profile.name?.split(' ')[0] || 'User').slice(0, 80);
      const lastName = (
        profile.familyName?.trim() ||
        profile.name?.split(' ').slice(1).join(' ') ||
        'Account'
      ).slice(0, 80);
      const displayName = (profile.name?.trim() || `${firstName} ${lastName}`.trim()).slice(0, 120);

      return tx.user.create({
        data: {
          email: profile.email,
          firstName,
          lastName,
          displayName,
          avatarUrl: pictureUrl,
          emailVerifiedAt: now,
          status: UserStatus.ACTIVE,
          isPlatformOperator: false,
          oauthIdentities: {
            create: {
              provider: OAuthProvider.GOOGLE,
              providerAccountId: profile.sub,
              email: profile.email,
              emailVerified: profile.emailVerified,
              profile: profile as unknown as Prisma.InputJsonValue,
              lastUsedAt: now,
            },
          },
        },
      });
    });

    return this.createSessionAndTokens(user, device, meta, 'AUTH_GOOGLE_OAUTH_LOGIN');
  }

  async issueSessionForVerifiedUser(
    user: User,
    device: { deviceName?: string; deviceType?: DeviceType },
    meta: RequestClientMeta,
    auditAction: string,
    auditMetadata?: Record<string, unknown>,
  ): Promise<AuthTokenPairResponse> {
    return this.createSessionAndTokens(user, device, meta, auditAction, auditMetadata);
  }

  async bootstrapPlatformAdmin(
    actor: { userId: string; email: string; sessionId: string },
    dto: PlatformAdminBootstrapDto,
    meta: RequestClientMeta & { isHttps?: boolean },
  ) {
    if (this.appConfig.isProduction && !meta.isHttps) {
      throw new ForbiddenException('HTTPS is required to initialize Platform Super Admin');
    }

    const evaluation = this.appConfig.evaluatePlatformAdminBootstrap();
    if (!evaluation.enabled || !evaluation.secretHash) {
      await this.auditService.record({
        actorUserId: actor.userId,
        actorSessionId: actor.sessionId,
        action: 'PLATFORM_OPERATOR_BOOTSTRAP_DENIED',
        resourceType: 'user',
        resourceId: actor.userId,
        outcome: AuditOutcome.DENIED,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: { reasonCode: evaluation.reasonCode },
      });
      throw new ServiceUnavailableException({
        code: evaluation.reasonCode,
        message: 'First-time Platform Super Admin web initialization is not enabled',
      });
    }

    const providedHash = this.hasher.hashToken(dto.bootstrapSecret.trim());
    if (!this.hasher.timingSafeEqualHex(providedHash, evaluation.secretHash)) {
      await this.auditService.record({
        actorUserId: actor.userId,
        actorSessionId: actor.sessionId,
        action: 'PLATFORM_OPERATOR_BOOTSTRAP_DENIED',
        resourceType: 'user',
        resourceId: actor.userId,
        outcome: AuditOutcome.DENIED,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: { reasonCode: 'invalid_bootstrap_secret' },
      });
      throw new UnauthorizedException('Invalid Platform Super Admin bootstrap secret');
    }

    try {
      return await bootstrapFirstPlatformAdmin(this.prisma, {
        email: actor.email,
        reason: dto.reason?.trim() || 'First-time Platform Super Admin web initialization',
        source: 'web-bootstrap',
      });
    } catch (err) {
      if (err instanceof PlatformBootstrapError) {
        if (/already exists/i.test(err.message)) {
          throw new ConflictException({
            code: ApiErrorCode.CONFLICT,
            message: err.message,
          });
        }
        throw new ForbiddenException(err.message);
      }
      throw err;
    }
  }

  private async createSessionAndTokens(
    user: User,
    device: { deviceName?: string; deviceType?: DeviceType },
    meta: RequestClientMeta,
    auditAction: string,
    auditMetadata?: Record<string, unknown>,
  ): Promise<AuthTokenPairResponse> {
    const sessionId = crypto.randomUUID();
    const familyId = crypto.randomUUID();
    const now = new Date();

    const [{ token: accessToken, expiresInSeconds }, { token: refreshToken, expiresAt }] =
      await Promise.all([
        this.tokenService.signAccessToken({
          userId: user.id,
          sessionId,
          tokenVersion: user.tokenVersion,
        }),
        this.tokenService.signRefreshToken({
          userId: user.id,
          sessionId,
          familyId,
          generation: 1,
          tokenVersion: user.tokenVersion,
        }),
      ]);

    const refreshTokenHash = this.hasher.hashToken(refreshToken);

    await this.prisma.withSystemContext(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: 0,
          lockedUntil: null,
          lastLoginAt: now,
        },
      });

      await tx.userSession.create({
        data: {
          id: sessionId,
          userId: user.id,
          refreshTokenHash,
          tokenFamilyId: familyId,
          generation: 1,
          deviceName: device.deviceName,
          deviceType: device.deviceType ?? DeviceType.UNKNOWN,
          userAgent: meta.userAgent?.slice(0, 512),
          ipAddress: meta.ipAddress,
          expiresAt,
          lastActivityAt: now,
        },
      });

      await this.auditService.record(
        {
          actorUserId: user.id,
          actorSessionId: sessionId,
          action: auditAction,
          resourceType: 'session',
          resourceId: sessionId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: {
            deviceType: device.deviceType ?? DeviceType.UNKNOWN,
            ...(auditMetadata ?? {}),
          },
        },
        tx,
      );
    });

    return {
      user: this.serializeUser(user),
      sessionId,
      accessToken,
      refreshToken,
      expiresInSeconds,
      refreshExpiresAt: expiresAt.toISOString(),
    };
  }

  private serializeUser(user: User) {
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      emailVerified: Boolean(user.emailVerifiedAt),
      isPlatformOperator: Boolean(user.isPlatformOperator),
      isDemo: Boolean(user.isDemo),
    };
  }
}
