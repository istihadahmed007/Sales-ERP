import { Logger } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { Job, Worker } from 'bullmq';
import {
  buildRedisConnectionOptions,
  SYSTEM_HEALTH_QUEUE,
} from '../modules/health/health.service';

export interface SystemHealthJobPayload {
  requestedAt: string;
  requestId: string | null;
}

export function createSystemHealthWorker(
  redisUrl: string,
  prisma: PrismaClient,
): Worker<SystemHealthJobPayload> {
  const logger = new Logger('SystemHealthWorker');
  const connection = {
    ...buildRedisConnectionOptions(redisUrl),
    lazyConnect: false,
    enableOfflineQueue: true,
  };

  const worker = new Worker<SystemHealthJobPayload>(
    SYSTEM_HEALTH_QUEUE,
    async (job: Job<SystemHealthJobPayload>) => {
      logger.log(
        `Processing ${job.name} job ${job.id} (requestedAt=${job.data.requestedAt})`,
      );

      await prisma.workerJobLog.create({
        data: {
          queue: SYSTEM_HEALTH_QUEUE,
          jobId: String(job.id ?? 'unknown'),
          jobName: job.name,
          status: 'COMPLETED',
          detail: `Processed request ${job.data.requestId ?? 'none'}`,
        },
      });

      return { processedAt: new Date().toISOString() };
    },
    { connection },
  );

  worker.on('failed', (job, err) => {
    logger.error(
      `Job ${job?.id ?? 'unknown'} failed on attempt ${job?.attemptsMade ?? 0}: ${err.message}`,
    );
  });

  worker.on('error', (err) => {
    logger.error(`SystemHealthWorker Redis/BullMQ error: ${err.message}`);
  });

  return worker;
}
