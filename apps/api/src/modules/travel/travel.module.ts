import { Module } from '@nestjs/common';
import { ModuleEntitlementGuard } from '../../common/guards/module-entitlement.guard';
import { AccountingModule } from '../accounting/accounting.module';
import { CrmModule } from '../crm/crm.module';
import { TravelController } from './controllers/travel.controller';
import { TravelBookingsService } from './services/travel-bookings.service';
import { TravelOperationsService } from './services/travel-operations.service';
import { TravelPipelineService } from './services/travel-pipeline.service';

@Module({
  imports: [CrmModule, AccountingModule],
  controllers: [TravelController],
  providers: [
    ModuleEntitlementGuard,
    TravelPipelineService,
    TravelBookingsService,
    TravelOperationsService,
  ],
  exports: [TravelPipelineService, TravelBookingsService, TravelOperationsService],
})
export class TravelModule {}
