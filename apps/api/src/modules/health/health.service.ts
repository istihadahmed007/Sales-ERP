import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  DependencyHealth,
  HealthStatusResponse,
  WorkerPingResponse,
} from '@salesflow/shared-types';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { PrismaService } from '../prisma/prisma.service';

export const SYSTEM_HEALTH_QUEUE = 'system-health';

export function buildRedisConnectionOptions(redisUrl: string) {
  const parsed = new URL(redisUrl);
  const useTls = parsed.protocol === 'rediss:';
  return {
    host: parsed.hostname,
    port: Number(parsed.port || (useTls ? 6380 : 6379)),
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    db: parsed.pathname && parsed.pathname.length > 1
      ? Number(parsed.pathname.slice(1)) || 0
      : 0,
    ...(useTls ? { tls: {} } : {}),
    maxRetriesPerRequest: null as null,
    lazyConnect: true,
    enableOfflineQueue: false,
  };
}

@Injectable()
export class HealthService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HealthService.name);
  private redisClient: Redis | null = null;
  private healthQueue: Queue | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  onModuleInit(): void {
    const redisUrl = this.configService.get<string>('REDIS_URL');
    if (!redisUrl) {
      this.logger.warn(
        'REDIS_URL is not configured; Redis and BullMQ health checks will report unconfigured.',
      );
      return;
    }

    const opts = buildRedisConnectionOptions(redisUrl);
    this.redisClient = new Redis(opts);
    this.redisClient.on('error', (err) => {
      this.logger.warn(`Redis connection error: ${err.message}`);
    });
    this.healthQueue = new Queue(SYSTEM_HEALTH_QUEUE, {
      connection: opts,
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.healthQueue) {
      await this.healthQueue.close();
    }
    if (this.redisClient) {
      await this.redisClient.quit().catch(() => {
        this.redisClient?.disconnect();
      });
    }
  }

  async checkRedis(): Promise<DependencyHealth> {
    if (!this.redisClient) {
      return {
        status: 'unconfigured',
        latencyMs: null,
        detail: 'REDIS_URL is not configured.',
      };
    }

    const start = performance.now();
    try {
      if (this.redisClient.status === 'wait') {
        await this.redisClient.connect();
      }
      const pong = await this.redisClient.ping();
      return {
        status: pong === 'PONG' ? 'up' : 'down',
        latencyMs: Math.round(performance.now() - start),
        detail: pong === 'PONG' ? 'Redis connection healthy.' : `Unexpected reply: ${pong}`,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Redis ping failed';
      return {
        status: 'down',
        latencyMs: Math.round(performance.now() - start),
        detail: msg,
      };
    }
  }

  async getHealth(): Promise<HealthStatusResponse> {
    const [pgPing, redisHealth] = await Promise.all([
      this.prisma.ping(),
      this.checkRedis(),
    ]);

    const postgresHealth: DependencyHealth = {
      status: !this.prisma.isConfigured()
        ? 'unconfigured'
        : pgPing.ok
          ? 'up'
          : 'down',
      latencyMs: pgPing.latencyMs,
      detail: pgPing.detail,
    };

    const allHealthy =
      postgresHealth.status === 'up' && redisHealth.status === 'up';

    return {
      status: allHealthy ? 'ok' : 'degraded',
      service: 'salesflow-api',
      version: '0.1.0',
      environment: this.configService.get<string>('NODE_ENV') ?? 'development',
      timestamp: new Date().toISOString(),
      dependencies: {
        postgres: postgresHealth,
        redis: redisHealth,
      },
    };
  }

  async enqueueWorkerPing(requestId?: string): Promise<WorkerPingResponse> {
    if (!this.healthQueue) {
      throw new ServiceUnavailableException({
        type: 'https://salesflow.erp/errors/redis-unconfigured',
        title: 'Queue Service Unavailable',
        detail:
          'REDIS_URL is not configured. Connect a Redis instance before dispatching BullMQ worker jobs.',
      });
    }

    const requestedAt = new Date().toISOString();
    const job = await this.healthQueue.add(
      'worker-ping',
      { requestedAt, requestId: requestId ?? null },
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 50,
        removeOnFail: 50,
      },
    );

    return {
      queued: true,
      jobId: String(job.id ?? ''),
      queue: SYSTEM_HEALTH_QUEUE,
      requestedAt,
    };
  }
}
