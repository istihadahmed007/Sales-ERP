import { Module } from '@nestjs/common';
import { ModuleEntitlementGuard } from '../../common/guards/module-entitlement.guard';
import { InventoryController } from './controllers/inventory.controller';
import { InventoryService } from './services/inventory.service';
import { StockLedgerService } from './services/stock-ledger.service';

@Module({
  controllers: [InventoryController],
  providers: [ModuleEntitlementGuard, StockLedgerService, InventoryService],
  exports: [StockLedgerService, InventoryService],
})
export class InventoryModule {}
