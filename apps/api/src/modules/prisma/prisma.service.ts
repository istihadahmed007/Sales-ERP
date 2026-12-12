import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, PrismaClient } from '@prisma/client';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);
  private readonly configured: boolean;

  constructor(configService: ConfigService) {
    const dbUrl = configService.get<string>('DATABASE_URL');
    super({
      ...(dbUrl ? { datasources: { db: { url: dbUrl } } } : {}),
      transactionOptions: {
        maxWait: 10_000,
        timeout: 15_000,
      },
    });
    this.configured = Boolean(dbUrl);
  }

  isConfigured(): boolean {
    return this.configured;
  }

  async onModuleInit(): Promise<void> {
    if (!this.configured) {
      this.logger.warn(
        'DATABASE_URL is not configured; PostgreSQL queries will report unconfigured until provided.',
      );
      return;
    }
    try {
      await this.$connect();
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.error(`Initial Prisma connection failed: ${msg}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.configured) {
      await this.$disconnect();
    }
  }

  /**
   * Executes a callback inside a PostgreSQL transaction scoped to the `authenticated`
   * role with `request.jwt.claim.sub` set to `userId` so Row Level Security policies
   * are actively enforced at the database engine level.
   */
  async withUserRlsContext<T>(
    userId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    if (!UUID_RE.test(userId)) {
      throw new Error('Invalid user UUID for RLS execution context.');
    }
    return this.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE authenticated`);
      await tx.$executeRaw`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
      await tx.$executeRaw`SELECT set_config('request.jwt.claims', ${JSON.stringify({ sub: userId, role: 'authenticated' })}, true)`;
      return fn(tx);
    });
  }

  async ping(): Promise<{ ok: boolean; latencyMs: number | null; detail: string }> {
    if (!this.configured) {
      return {
        ok: false,
        latencyMs: null,
        detail: 'DATABASE_URL is not configured.',
      };
    }
    const start = performance.now();
    try {
      await this.$queryRaw`SELECT 1`;
      return {
        ok: true,
        latencyMs: Math.round(performance.now() - start),
        detail: 'PostgreSQL connection healthy.',
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Database ping failed';
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - start),
        detail: msg,
      };
    }
  }
}
