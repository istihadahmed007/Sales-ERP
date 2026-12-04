import { Module } from '@nestjs/common';
import { WorkflowsController } from './controllers/workflows.controller';
import { WorkflowAutomationProcessor } from './processors/workflow.processor';
import { WorkflowChannelsService } from './services/workflow-channels.service';
import { WorkflowEngineService } from './services/workflow-engine.service';
import { WorkflowTemplatesService } from './services/workflow-templates.service';

const extraProviders =
  process.env.WORKER_ENABLED !== 'false' && process.env.NODE_ENV !== 'test'
    ? [WorkflowAutomationProcessor]
    : [];

@Module({
  controllers: [WorkflowsController],
  providers: [
    WorkflowTemplatesService,
    WorkflowChannelsService,
    WorkflowEngineService,
    ...extraProviders,
  ],
  exports: [WorkflowTemplatesService, WorkflowChannelsService, WorkflowEngineService],
})
export class WorkflowsModule {}
