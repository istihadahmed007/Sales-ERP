import { Processor, WorkerHost } from '@nestjs/bullmq';
import { QUEUE_NAMES, SYSTEM_JOB_NAMES } from '@salesflow/shared';
import { Job } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

export interface AuthMailJobPayload {
  to: string;
  subject: string;
  template: 'verify-email' | 'password-reset' | 'tenant-invitation';
  actionUrl: string;
  expiresAt: string;
  metadata?: Record<string, unknown>;
}

@Processor(QUEUE_NAMES.AUTH_MAILER)
export class AuthMailerProcessor extends WorkerHost {
  constructor(
    @InjectPinoLogger(AuthMailerProcessor.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  async process(job: Job<AuthMailJobPayload, unknown, string>): Promise<unknown> {
    // Never log raw actionUrl/tokens; log redacted delivery telemetry only.
    this.logger.info(
      {
        jobId: job.id,
        jobName: job.name,
        template: job.data.template,
        recipientDomain: job.data.to.split('@')[1] ?? 'unknown',
        expiresAt: job.data.expiresAt,
      },
      'Processed authentication mailer job',
    );

    switch (job.name) {
      case SYSTEM_JOB_NAMES.SEND_VERIFICATION_EMAIL:
      case SYSTEM_JOB_NAMES.SEND_PASSWORD_RESET_EMAIL:
      case SYSTEM_JOB_NAMES.SEND_INVITATION_EMAIL:
        return {
          dispatched: true,
          processedAt: new Date().toISOString(),
          template: job.data.template,
        };
      default:
        this.logger.warn({ jobName: job.name }, 'Unhandled auth mailer job name');
        return { skipped: true };
    }
  }
}
