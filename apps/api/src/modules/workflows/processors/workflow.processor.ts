import { Processor, WorkerHost } from '@nestjs/bullmq';
import { QUEUE_NAMES } from '@salesflow/shared';
import { Job } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { WorkflowEngineService } from '../services/workflow-engine.service';

@Processor(QUEUE_NAMES.WORKFLOW_AUTOMATION)
export class WorkflowAutomationProcessor extends WorkerHost {
  constructor(
    @InjectPinoLogger(WorkflowAutomationProcessor.name)
    private readonly logger: PinoLogger,
    private readonly engineService: WorkflowEngineService,
  ) {
    super();
  }

  async process(
    job: Job<{ tenantId?: string; executionId?: string; stepExecutionId?: string }, unknown, string>,
  ): Promise<unknown> {
    this.logger.debug(
      { jobId: job.id, name: job.name, tenantId: job.data?.tenantId },
      'Processing delayed/scheduled workflow automation job',
    );
    return this.engineService.processDueSteps(job.data?.tenantId);
  }
}
