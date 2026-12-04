import { Module } from '@nestjs/common';
import { ModuleEntitlementGuard } from '../../common/guards/module-entitlement.guard';
import { AccountingModule } from '../accounting/accounting.module';
import { InventoryModule } from '../inventory/inventory.module';
import { ProcurementModule } from '../procurement/procurement.module';
import { SalesController } from './controllers/sales.controller';
import { SalesBillingService } from './services/sales-billing.service';
import { SalesFulfillmentService } from './services/sales-fulfillment.service';
import { SalesOrdersService } from './services/sales-orders.service';
import { SalesReportsService } from './services/sales-reports.service';

@Module({
  imports: [InventoryModule, ProcurementModule, AccountingModule],
  controllers: [SalesController],
  providers: [
    ModuleEntitlementGuard,
    SalesReportsService,
    SalesOrdersService,
    SalesBillingService,
    SalesFulfillmentService,
  ],
  exports: [
    SalesReportsService,
    SalesOrdersService,
    SalesBillingService,
    SalesFulfillmentService,
  ],
})
export class SalesModule {}
