import { Module } from '@nestjs/common';
import { CrmDashboardController } from './controllers/crm-dashboard.controller';
import { CrmEngagementController } from './controllers/crm-engagement.controller';
import { CrmLeadsController } from './controllers/crm-leads.controller';
import { CrmPartiesController } from './controllers/crm-parties.controller';
import { CrmPipelinesController } from './controllers/crm-pipelines.controller';
import { ModuleEntitlementGuard } from './guards/module-entitlement.guard';
import { CrmDashboardService } from './services/crm-dashboard.service';
import { CrmDefaultsService } from './services/crm-defaults.service';
import { CrmEngagementService } from './services/crm-engagement.service';
import { CrmLeadsService } from './services/crm-leads.service';
import { CrmPartiesService } from './services/crm-parties.service';
import { CrmPipelinesService } from './services/crm-pipelines.service';

@Module({
  controllers: [
    CrmPartiesController,
    CrmPipelinesController,
    CrmLeadsController,
    CrmEngagementController,
    CrmDashboardController,
  ],
  providers: [
    ModuleEntitlementGuard,
    CrmDefaultsService,
    CrmPartiesService,
    CrmPipelinesService,
    CrmLeadsService,
    CrmEngagementService,
    CrmDashboardService,
  ],
  exports: [
    CrmDefaultsService,
    CrmPartiesService,
    CrmPipelinesService,
    CrmLeadsService,
    CrmEngagementService,
    CrmDashboardService,
  ],
})
export class CrmModule {}
