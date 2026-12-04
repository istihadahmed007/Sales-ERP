import { Module } from '@nestjs/common';
import { ModuleEntitlementGuard } from '../../common/guards/module-entitlement.guard';
import { AccountingModule } from '../accounting/accounting.module';
import { InventoryModule } from '../inventory/inventory.module';
import { RetailController } from './controllers/retail.controller';
import { RetailOrdersService } from './services/retail-orders.service';
import { RetailPosService } from './services/retail-pos.service';

@Module({
  imports: [InventoryModule, AccountingModule],
  controllers: [RetailController],
  providers: [ModuleEntitlementGuard, RetailPosService, RetailOrdersService],
  exports: [RetailPosService, RetailOrdersService],
})
export class RetailModule {}
