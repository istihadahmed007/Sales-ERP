import { Module } from '@nestjs/common';
import { ModuleEntitlementGuard } from '../../common/guards/module-entitlement.guard';
import { InventoryModule } from '../inventory/inventory.module';
import { ProcurementController } from './controllers/procurement.controller';
import { ProcurementService } from './services/procurement.service';

@Module({
  imports: [InventoryModule],
  controllers: [ProcurementController],
  providers: [ModuleEntitlementGuard, ProcurementService],
  exports: [ProcurementService],
})
export class ProcurementModule {}
