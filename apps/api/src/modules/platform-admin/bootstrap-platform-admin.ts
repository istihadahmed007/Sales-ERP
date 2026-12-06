import { AuditOutcome, Prisma, PrismaClient, UserStatus } from '@prisma/client';
import os from 'node:os';

export interface BootstrapPlatformAdminInput {
  email: string;
  reason?: string;
  source?: 'trusted-cli' | 'web-bootstrap';
}

export interface BootstrapPlatformAdminResult {
  userId: string;
  email: string;
  displayName: string;
  isPlatformOperator: true;
  revokedPreExistingSessions: number;
  bootstrappedAt: string;
}

export class PlatformBootstrapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlatformBootstrapError';
  }
}

type BootstrapQueryableClient =
  | PrismaClient
  | {
      withSystemContext: <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) => Promise<T>;
    };

async function runInTrustedBootstrapTx<T>(
  client: BootstrapQueryableClient,
  fn: (tx: Prisma.TransactionClient, isPostgres: boolean) => Promise<T>,
): Promise<T> {
  if ('withSystemContext' in client && typeof client.withSystemContext === 'function') {
    return client.withSystemContext((tx) => fn(tx, false));
  }

  return (client as PrismaClient).$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.rls_bypass', 'on', true)`;
    // Serialize concurrent one-time bootstrap runs on a fixed advisory lock ID.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7420911)`;
    return fn(tx, true);
  });
}

export async function bootstrapFirstPlatformAdmin(
  client: BootstrapQueryableClient,
  input: BootstrapPlatformAdminInput,
): Promise<BootstrapPlatformAdminResult> {
  const normalizedEmail = (input.email ?? '').trim().toLowerCase();
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new PlatformBootstrapError('A valid --email address is required to bootstrap a Platform Super Admin');
  }

  return runInTrustedBootstrapTx(client, async (tx) => {
    const existingOperatorCount = await tx.user.count({
      where: {
        deletedAt: null,
        isPlatformOperator: true,
      },
    });

    if (existingOperatorCount > 0) {
      throw new PlatformBootstrapError(
        'Bootstrap refused: a Platform Super Admin already exists. Subsequent administrator changes must be performed by an authorized administrator.',
      );
    }

    const target = await tx.user.findFirst({
      where: {
        email: normalizedEmail,
        deletedAt: null,
      },
      select: {
        id: true,
        email: true,
        displayName: true,
        status: true,
        emailVerifiedAt: true,
        isPlatformOperator: true,
      },
    });

    if (!target) {
      throw new PlatformBootstrapError(
        `Bootstrap failed: no active account found for '${normalizedEmail}'. Register and verify the user first.`,
      );
    }

    if (!target.emailVerifiedAt || target.status !== UserStatus.ACTIVE) {
      throw new PlatformBootstrapError(
        `Bootstrap failed: target account '${target.email}' must be email-verified and ACTIVE (current status: ${target.status}).`,
      );
    }

    const now = new Date();
    const updatedCount = await tx.user.updateMany({
      where: {
        id: target.id,
        deletedAt: null,
        status: UserStatus.ACTIVE,
        isPlatformOperator: false,
      },
      data: {
        isPlatformOperator: true,
        tokenVersion: { increment: 1 },
      },
    });

    if (updatedCount.count !== 1) {
      throw new PlatformBootstrapError(
        'Bootstrap refused: user state changed concurrently before promotion completed.',
      );
    }

    const revoked = await tx.userSession.updateMany({
      where: {
        userId: target.id,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
        revokedReason: 'PLATFORM_OPERATOR_BOOTSTRAPPED',
      },
    });

    await tx.auditLog.create({
      data: {
        actor: { connect: { id: target.id } },
        action: 'PLATFORM_OPERATOR_BOOTSTRAPPED',
        resourceType: 'user',
        resourceId: target.id,
        outcome: AuditOutcome.SUCCESS,
        metadata: {
          source: input.source ?? 'trusted-cli',
          host: os.hostname(),
          reason: input.reason?.trim() || 'Initial Platform Super Admin CLI bootstrap',
          targetEmail: target.email,
          previousIsPlatformOperator: false,
          newIsPlatformOperator: true,
          revokedPreExistingSessions: revoked.count,
        },
      },
    });

    return {
      userId: target.id,
      email: target.email,
      displayName: target.displayName,
      isPlatformOperator: true,
      revokedPreExistingSessions: revoked.count,
      bootstrappedAt: now.toISOString(),
    };
  });
}
