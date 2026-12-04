import { Module } from '@nestjs/common';
import { ModuleEntitlementGuard } from '../../common/guards/module-entitlement.guard';
import { CatalogController } from './controllers/catalog.controller';
import { CatalogService } from './services/catalog.service';

@Module({
  controllers: [CatalogController],
  providers: [ModuleEntitlementGuard, CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
