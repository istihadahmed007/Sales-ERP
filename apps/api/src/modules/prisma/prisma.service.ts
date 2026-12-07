import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);
  private readonly configured: boolean;

  constructor(configService: ConfigService) {
    const dbUrl = configService.get<string>('DATABASE_URL');
    super(dbUrl ? { datasources: { db: { url: dbUrl } } } : undefined);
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
