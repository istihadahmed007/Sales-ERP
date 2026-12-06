import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AppConfigService } from '../../config/app-config.service';

export interface RlsExecutionContext {
  userId?: string | null;
  tenantId?: string | null;
  companyId?: string | null;
  branchId?: string | null;
  bypass?: boolean;
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(
    @InjectPinoLogger(PrismaService.name)
    private readonly logger: PinoLogger,
    private readonly appConfig: AppConfigService,
  ) {
    super({
      datasources: {
        db: {
          url: appConfig.databaseUrl,
        },
      },
      log:
        appConfig.nodeEnv === 'development'
          ? [
              { emit: 'event', level: 'warn' },
              { emit: 'event', level: 'error' },
            ]
          : [{ emit: 'event', level: 'error' }],
    });
  }

  async onModuleInit(): Promise<void> {
    if (process.env.VERCEL) {
      return;
    }
    try {
      await this.$connect();
      this.logger.info('PostgreSQL connection established via Prisma');
    } catch (error) {
      this.logger.error(
        { err: error },
        'Initial PostgreSQL connection failed; readiness probe will report degraded until reachable',
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
    this.logger.info('PostgreSQL connection closed');
  }

  async ping(): Promise<boolean> {
    await this.$queryRaw`SELECT 1`;
    return true;
  }

  /**
   * Executes database work inside a transaction with PostgreSQL Row-Level Security
   * enforced via `SET LOCAL ROLE salesflow_app` and transaction-scoped `set_config` context.
   */
  async withRlsContext<T>(
    ctx: RlsExecutionContext,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { maxWait?: number; timeout?: number },
  ): Promise<T> {
    const txOptions = {
      maxWait: options?.maxWait ?? 10000,
      timeout: options?.timeout ?? 15000,
    };

    return this.$transaction(
      async (tx) => {
        if (this.appConfig.rlsEnabled) {
          await tx.$executeRawUnsafe('SET LOCAL ROLE salesflow_app');
          await tx.$executeRaw`
            SELECT
              set_config('app.current_user_id', ${ctx.userId ?? ''}, true),
              set_config('app.current_tenant_id', ${ctx.tenantId ?? ''}, true),
              set_config('app.current_company_id', ${ctx.companyId ?? ''}, true),
              set_config('app.current_branch_id', ${ctx.branchId ?? ''}, true),
              set_config('app.rls_bypass', ${ctx.bypass ? 'on' : 'off'}, true)
          `;
        }
        return fn(tx);
      },
      txOptions,
    );
  }

  /**
   * Trusted system context for unauthenticated identity lookups (login, verification, reset).
   */
  async withSystemContext<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { maxWait?: number; timeout?: number },
  ): Promise<T> {
    return this.withRlsContext({ bypass: true }, fn, options);
  }
}
