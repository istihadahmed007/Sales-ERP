import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AppConfigService } from '../../config/app-config.service';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly client: Redis;
  private readonly configured: boolean;

  constructor(
    @InjectPinoLogger(RedisService.name)
    private readonly logger: PinoLogger,
    private readonly appConfig: AppConfigService,
  ) {
    const explicitConfigured =
      this.appConfig.isRedisConfigured ??
      Boolean(
        this.appConfig.redisUrl?.trim() ||
          this.appConfig.redisPassword?.trim() ||
          (this.appConfig.redisHost?.trim() && this.appConfig.redisHost.trim() !== 'localhost'),
      );
    this.configured = !process.env.VERCEL || explicitConfigured;

    this.client = new Redis({
      host: this.appConfig.redisHost,
      port: this.appConfig.redisPort,
      ...(this.appConfig.redisUsername ? { username: this.appConfig.redisUsername } : {}),
      password: this.appConfig.redisPassword,
      db: this.appConfig.redisDb,
      ...(this.appConfig.redisTls ? { tls: {} } : {}),
      lazyConnect: true,
      connectTimeout: process.env.VERCEL ? 2500 : 10000,
      enableOfflineQueue: this.configured,
      maxRetriesPerRequest: this.configured ? 2 : 0,
      retryStrategy: this.configured ? (times) => Math.min(times * 250, 3000) : () => null,
    });

    this.client.on('error', (err) => {
      this.logger.warn({ err: err.message }, 'Redis client connection error');
    });

    this.client.on('ready', () => {
      this.logger.info('Redis client ready');
    });
  }

  async onModuleInit(): Promise<void> {
    if (process.env.VERCEL) {
      return;
    }
    try {
      await this.client.connect();
    } catch (error) {
      this.logger.warn(
        { err: error instanceof Error ? error.message : error },
        'Initial Redis connection failed; readiness probe will report down until reachable',
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }

  getClient(): Redis {
    return this.client;
  }

  async ping(): Promise<string> {
    if (!this.configured) {
      throw new Error('Redis is not configured in this Vercel environment');
    }
    if (
      this.client.status === 'wait' ||
      this.client.status === 'close' ||
      this.client.status === 'end'
    ) {
      await this.client.connect();
    }
    return this.client.ping();
  }
}
