import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuditOutcome } from '@prisma/client';
import { PLATFORM_OPERATOR_ONLY_KEY } from '../../../common/decorators/platform-operator.decorator';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator';
import { PlatformOperatorGuard } from './platform-operator.guard';

describe('PlatformOperatorGuard', () => {
  const createContext = (authUser?: Record<string, unknown>) =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          authUser,
          originalUrl: '/api/v1/system/monitoring',
          url: '/api/v1/system/monitoring',
          ip: '127.0.0.1',
          headers: { 'user-agent': 'jest-test' },
          correlationId: 'req-123',
        }),
      }),
    }) as never;

  it('allows routes without @PlatformOperator metadata', async () => {
    const reflector = {
      getAllAndOverride: jest.fn((key: string) =>
        key === IS_PUBLIC_KEY ? false : key === PLATFORM_OPERATOR_ONLY_KEY ? false : undefined,
      ),
    } as unknown as Reflector;
    const auditService = { record: jest.fn() };
    const guard = new PlatformOperatorGuard(reflector, auditService as never);

    await expect(guard.canActivate(createContext({ userId: 'u1', isPlatformOperator: false }))).resolves.toBe(
      true,
    );
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('denies ordinary authenticated users with ForbiddenException and records audit log', async () => {
    const reflector = {
      getAllAndOverride: jest.fn((key: string) => key === PLATFORM_OPERATOR_ONLY_KEY),
    } as unknown as Reflector;
    const auditService = { record: jest.fn().mockResolvedValue(undefined) };
    const guard = new PlatformOperatorGuard(reflector, auditService as never);

    await expect(
      guard.canActivate(
        createContext({
          userId: 'user-regular',
          sessionId: 'sess-1',
          email: 'user@tenant.test',
          displayName: 'Regular User',
          tokenVersion: 1,
          isPlatformOperator: false,
        }),
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'user-regular',
        action: 'SYSTEM_OPERATOR_ACCESS_DENIED',
        outcome: AuditOutcome.DENIED,
      }),
    );
  });

  it('allows authenticated platform operators when isPlatformOperator === true', async () => {
    const reflector = {
      getAllAndOverride: jest.fn((key: string) => key === PLATFORM_OPERATOR_ONLY_KEY),
    } as unknown as Reflector;
    const auditService = { record: jest.fn() };
    const guard = new PlatformOperatorGuard(reflector, auditService as never);

    await expect(
      guard.canActivate(
        createContext({
          userId: 'user-ops',
          sessionId: 'sess-ops',
          email: 'ops@platform.test',
          displayName: 'Platform Operator',
          tokenVersion: 1,
          isPlatformOperator: true,
        }),
      ),
    ).resolves.toBe(true);
    expect(auditService.record).not.toHaveBeenCalled();
  });
});
