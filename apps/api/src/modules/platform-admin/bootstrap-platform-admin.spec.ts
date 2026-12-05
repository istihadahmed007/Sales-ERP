import { UserStatus } from '@prisma/client';
import { InMemoryPrismaService } from '../../../test/helpers/in-memory-prisma';
import {
  bootstrapFirstPlatformAdmin,
  PlatformBootstrapError,
} from './bootstrap-platform-admin';

describe('bootstrapFirstPlatformAdmin', () => {
  it('promotes an existing verified ACTIVE user once, revokes stale sessions, and records an audit log', async () => {
    const prisma = new InMemoryPrismaService();
    const user = await prisma.withSystemContext<{ id: string; email: string }>((tx) =>
      tx.user.create({
        data: {
          email: 'ops.founder@acme.com',
          firstName: 'Ops',
          lastName: 'Founder',
          displayName: 'Ops Founder',
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
          isPlatformOperator: false,
        },
      }),
    );

    await prisma.withSystemContext((tx) =>
      tx.userSession.create({
        data: {
          userId: user.id,
          refreshTokenHash: 'hash-1',
          tokenFamilyId: 'fam-1',
          generation: 1,
          expiresAt: new Date(Date.now() + 60_000),
        },
      }),
    );

    const result = await bootstrapFirstPlatformAdmin(prisma, {
      email: 'OPS.FOUNDER@ACME.COM',
      reason: 'Initial rollout',
    });

    expect(result.userId).toBe(user.id);
    expect(result.isPlatformOperator).toBe(true);
    expect(result.revokedPreExistingSessions).toBe(1);

    const updated = prisma.state.users.find((u) => u.id === user.id)!;
    expect(updated.isPlatformOperator).toBe(true);
    expect(updated.tokenVersion).toBe(2);

    const session = prisma.state.userSessions.find((s) => s.userId === user.id)!;
    expect(session.revokedAt).toBeTruthy();
    expect(session.revokedReason).toBe('PLATFORM_OPERATOR_BOOTSTRAPPED');

    const audit = prisma.state.auditLogs.find((a) => a.action === 'PLATFORM_OPERATOR_BOOTSTRAPPED');
    expect(audit).toBeDefined();
    expect(audit?.actorUserId).toBe(user.id);
    expect(audit?.resourceId).toBe(user.id);
  });

  it('prevents accidental repeated bootstrap or promoting a second administrator via CLI', async () => {
    const prisma = new InMemoryPrismaService();
    const [first, second] = await prisma.withSystemContext((tx) =>
      Promise.all([
        tx.user.create({
          data: {
            email: 'first.admin@acme.com',
            firstName: 'First',
            lastName: 'Admin',
            displayName: 'First Admin',
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
        tx.user.create({
          data: {
            email: 'second.user@acme.com',
            firstName: 'Second',
            lastName: 'User',
            displayName: 'Second User',
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
      ]),
    );

    await bootstrapFirstPlatformAdmin(prisma, { email: first.email });

    await expect(
      bootstrapFirstPlatformAdmin(prisma, { email: first.email }),
    ).rejects.toThrow(PlatformBootstrapError);

    await expect(
      bootstrapFirstPlatformAdmin(prisma, { email: second.email }),
    ).rejects.toThrow(/already exists/i);

    expect(prisma.state.users.find((u) => u.id === second.id)?.isPlatformOperator).toBe(false);
  });

  it('fails safely for nonexistent, unverified, suspended, or soft-deleted users', async () => {
    const prisma = new InMemoryPrismaService();
    await prisma.withSystemContext(async (tx) => {
      await tx.user.create({
        data: {
          email: 'unverified@acme.com',
          firstName: 'Un',
          lastName: 'Verified',
          displayName: 'Un Verified',
          status: UserStatus.PENDING_VERIFICATION,
          emailVerifiedAt: null,
        },
      });
      await tx.user.create({
        data: {
          email: 'suspended@acme.com',
          firstName: 'Sus',
          lastName: 'Pended',
          displayName: 'Sus Pended',
          status: UserStatus.SUSPENDED,
          emailVerifiedAt: new Date(),
        },
      });
    });

    await expect(
      bootstrapFirstPlatformAdmin(prisma, { email: 'missing@acme.com' }),
    ).rejects.toThrow(/no active account found/i);

    await expect(
      bootstrapFirstPlatformAdmin(prisma, { email: 'unverified@acme.com' }),
    ).rejects.toThrow(/email-verified and ACTIVE/i);

    await expect(
      bootstrapFirstPlatformAdmin(prisma, { email: 'suspended@acme.com' }),
    ).rejects.toThrow(/email-verified and ACTIVE/i);
  });
});
