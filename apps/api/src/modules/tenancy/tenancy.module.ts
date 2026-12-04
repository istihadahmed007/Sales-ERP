import { Module } from '@nestjs/common';
import { BranchesController } from './controllers/branches.controller';
import { CompaniesController } from './controllers/companies.controller';
import { TenantsController } from './controllers/tenants.controller';
import { BranchesService } from './services/branches.service';
import { CompaniesService } from './services/companies.service';
import { TenantsService } from './services/tenants.service';

@Module({
  controllers: [TenantsController, CompaniesController, BranchesController],
  providers: [TenantsService, CompaniesService, BranchesService],
  exports: [TenantsService, CompaniesService, BranchesService],
})
export class TenancyModule {}
