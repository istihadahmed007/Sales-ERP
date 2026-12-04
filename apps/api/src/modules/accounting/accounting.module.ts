import { Module } from '@nestjs/common';
import { ModuleEntitlementGuard } from '../../common/guards/module-entitlement.guard';
import { AccountingController } from './controllers/accounting.controller';
import { AccountingJournalsService } from './services/accounting-journals.service';
import { AccountingLedgerService } from './services/accounting-ledger.service';
import { AccountingReportsService } from './services/accounting-reports.service';
import { AccountingSetupService } from './services/accounting-setup.service';
import { AccountingSubledgerService } from './services/accounting-subledger.service';

@Module({
  controllers: [AccountingController],
  providers: [
    ModuleEntitlementGuard,
    AccountingLedgerService,
    AccountingSetupService,
    AccountingJournalsService,
    AccountingSubledgerService,
    AccountingReportsService,
  ],
  exports: [
    AccountingLedgerService,
    AccountingSetupService,
    AccountingJournalsService,
    AccountingSubledgerService,
    AccountingReportsService,
  ],
})
export class AccountingModule {}
