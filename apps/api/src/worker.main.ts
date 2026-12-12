import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { validateEnv } from './config/env.validation';
import { PrismaService } from './modules/prisma/prisma.service';
import { createSystemHealthWorker } from './workers/system-health.processor';

function loadLocalEnv(): void {
  const candidates = [
    resolve(process.cwd(), '../../.env.local'),
    resolve(process.cwd(), '../../.env'),
    resolve(process.cwd(), '.env.local'),
    resolve(process.cwd(), '.env'),
  ];
  for (const filePath of candidates) {
    if (existsSync(filePath) && typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(filePath);
      for (const key of ['DATABASE_URL', 'DIRECT_URL', 'REDIS_URL']) {
        if (process.env[key] === '') {
          delete process.env[key];
        }
      }
    }
  }
}

async function bootstrapWorker(): Promise<void> {
  loadLocalEnv();
  const env = validateEnv(process.env);
  const logger = new Logger('SalesFlowWorker');

  if (!env.REDIS_URL) {
    logger.error('Cannot start BullMQ worker: REDIS_URL is not configured.');
    process.exit(1);
  }
  if (!env.DATABASE_URL) {
    logger.error('Cannot start BullMQ worker: DATABASE_URL is not configured.');
    process.exit(1);
  }

  // Dedicated worker process always enables workers & scheduler unless explicitly disabled
  process.env.ENABLE_WORKERS = process.env.ENABLE_WORKERS ?? 'true';
  process.env.ENABLE_SCHEDULER = process.env.ENABLE_SCHEDULER ?? 'true';

  const appContext = await NestFactory.createApplicationContext(AppModule, {
    logger: ['log', 'warn', 'error'],
  });
  const prisma = appContext.get(PrismaService);

  const healthWorker = createSystemHealthWorker(env.REDIS_URL, prisma);
  logger.log(
    'SalesFlow BullMQ workers connected (system-health, email-dispatch, automation-engine).',
  );

  const shutdown = async () => {
    logger.log('Shutting down worker gracefully...');
    await healthWorker.close();
    await appContext.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

void bootstrapWorker();
