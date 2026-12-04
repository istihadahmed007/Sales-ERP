import { Module } from '@nestjs/common';
import { ModuleEntitlementGuard } from '../../common/guards/module-entitlement.guard';
import { ProcurementModule } from '../procurement/procurement.module';
import { AiController } from './controllers/ai.controller';
import { AiGatewayService } from './gateway/ai-gateway.service';
import { AiCopilotService } from './services/ai-copilot.service';
import { AiGovernanceService } from './services/ai-governance.service';
import { AiToolRegistryService } from './tools/ai-tool-registry.service';

@Module({
  imports: [ProcurementModule],
  controllers: [AiController],
  providers: [
    ModuleEntitlementGuard,
    AiGatewayService,
    AiToolRegistryService,
    AiGovernanceService,
    AiCopilotService,
  ],
  exports: [
    AiGatewayService,
    AiToolRegistryService,
    AiGovernanceService,
    AiCopilotService,
  ],
})
export class AiModule {}
