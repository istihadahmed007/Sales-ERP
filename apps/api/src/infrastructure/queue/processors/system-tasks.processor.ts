import { Processor, WorkerHost } from '@nestjs/bullmq';
import { QUEUE_NAMES, SYSTEM_JOB_NAMES } from '@salesflow/shared';
import { Job } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

@Processor(QUEUE_NAMES.SYSTEM_TASKS)
export class SystemTasksProcessor extends WorkerHost {
  constructor(
    @InjectPinoLogger(SystemTasksProcessor.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  async process(job: Job<Record<string, unknown>, unknown, string>): Promise<unknown> {
    this.logger.info(
      {
        jobId: job.id,
        jobName: job.name,
        attemptsMade: job.attemptsMade,
      },
      'Processing system queue job',
    );

    switch (job.name) {
      case SYSTEM_JOB_NAMES.PLATFORM_HEARTBEAT:
        return {
          acknowledged: true,
          processedAt: new Date().toISOString(),
          payload: job.data,
        };
      case SYSTEM_JOB_NAMES.TENANT_PROVISIONED:
        return {
          provisioned: true,
          processedAt: new Date().toISOString(),
          tenantId: job.data.tenantId,
        };
      default:
        this.logger.warn({ jobName: job.name }, 'Unhandled system job name');
        return { skipped: true };
    }
  }
}
