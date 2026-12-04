import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { EnqueueSystemPingInput } from '@salesflow/contracts';
import { QUEUE_NAMES, SYSTEM_JOB_NAMES } from '@salesflow/shared';
import { Queue } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AuthMailJobPayload } from './processors/auth-mailer.processor';

@Injectable()
export class QueueService implements OnModuleInit, OnModuleDestroy {
  constructor(
    @InjectPinoLogger(QueueService.name)
    private readonly logger: PinoLogger,
    @InjectQueue(QUEUE_NAMES.SYSTEM_TASKS)
    private readonly systemTasksQueue: Queue,
    @InjectQueue(QUEUE_NAMES.AUTH_MAILER)
    private readonly authMailerQueue: Queue,
    @InjectQueue(QUEUE_NAMES.DOMAIN_EVENTS)
    private readonly domainEventsQueue: Queue,
    @InjectQueue(QUEUE_NAMES.WORKFLOW_AUTOMATION)
    private readonly workflowQueue: Queue,
  ) {}

  onModuleInit(): void {
    this.systemTasksQueue.on('error', (error) => {
      this.logger.warn({ err: error.message }, 'BullMQ system-tasks queue error');
    });
    this.authMailerQueue.on('error', (error) => {
      this.logger.warn({ err: error.message }, 'BullMQ auth-mailer queue error');
    });
    this.domainEventsQueue.on('error', (error) => {
      this.logger.warn({ err: error.message }, 'BullMQ domain-events queue error');
    });
    this.workflowQueue.on('error', (error) => {
      this.logger.warn({ err: error.message }, 'BullMQ workflow-automation queue error');
    });
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled([
      this.systemTasksQueue.close(),
      this.authMailerQueue.close(),
      this.domainEventsQueue.close(),
      this.workflowQueue.close(),
    ]);
  }

  async enqueuePing(input: EnqueueSystemPingInput) {
    const job = await this.systemTasksQueue.add(
      SYSTEM_JOB_NAMES.PLATFORM_HEARTBEAT,
      {
        message: input.message,
        requestedBy: input.requestedBy ?? 'api',
        enqueuedAt: new Date().toISOString(),
      },
      {
        removeOnComplete: 50,
        removeOnFail: 100,
      },
    );

    return {
      jobId: job.id,
      queue: QUEUE_NAMES.SYSTEM_TASKS,
      name: job.name,
    };
  }

  async enqueueTenantProvisioned(tenantId: string, slug: string) {
    const job = await this.systemTasksQueue.add(
      SYSTEM_JOB_NAMES.TENANT_PROVISIONED,
      { tenantId, slug },
      {
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    );
    return { jobId: job.id };
  }

  async enqueueAuthEmail(jobName: string, payload: AuthMailJobPayload): Promise<{ jobId?: string }> {
    try {
      const job = await Promise.race([
        this.authMailerQueue.add(jobName, payload, {
          removeOnComplete: 200,
          removeOnFail: 200,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Auth mailer enqueue timed out')), 750),
        ),
      ]);
      return { jobId: job.id };
    } catch (error) {
      this.logger.warn(
        {
          jobName,
          template: payload.template,
          err: error instanceof Error ? error.message : error,
        },
        'Auth email enqueue skipped (Redis queue unavailable)',
      );
      return {};
    }
  }

  async enqueueDomainEvent(payload: {
    eventId: string;
    tenantId: string;
    companyId: string;
    eventName: string;
    aggregateType: string;
    aggregateId: string;
  }): Promise<{ jobId?: string }> {
    try {
      const job = await Promise.race([
        this.domainEventsQueue.add(SYSTEM_JOB_NAMES.DOMAIN_EVENT_PUBLISH, payload, {
          removeOnComplete: 500,
          removeOnFail: 200,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Domain event enqueue timed out')), 500),
        ),
      ]);
      return { jobId: job.id };
    } catch (error) {
      this.logger.warn(
        {
          eventName: payload.eventName,
          eventId: payload.eventId,
          err: error instanceof Error ? error.message : error,
        },
        'Domain event Redis enqueue skipped (stored durably in outbox table)',
      );
      return {};
    }
  }

  async enqueueWorkflowStep(
    payload: {
      tenantId: string;
      executionId: string;
      stepExecutionId?: string;
    },
    delayMs = 0,
  ): Promise<{ jobId?: string }> {
    try {
      const job = await Promise.race([
        this.workflowQueue.add(SYSTEM_JOB_NAMES.WORKFLOW_STEP_EXECUTE, payload, {
          delay: Math.max(0, delayMs),
          removeOnComplete: 500,
          removeOnFail: 200,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Workflow step enqueue timed out')), 500),
        ),
      ]);
      return { jobId: job.id };
    } catch {
      return {};
    }
  }

  async getSystemQueueMetrics() {
    const counts = await this.systemTasksQueue.getJobCounts(
      'waiting',
      'active',
      'completed',
      'failed',
      'delayed',
    );
    return {
      queue: QUEUE_NAMES.SYSTEM_TASKS,
      counts,
    };
  }
}
