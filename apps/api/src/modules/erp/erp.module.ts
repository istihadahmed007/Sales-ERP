import { Module } from '@nestjs/common';
import { AutomationModule } from '../automation/automation.module';
import { ContactsModule } from '../contacts/contacts.module';
import { EmailModule } from '../email/email.module';
import { ErpController } from './erp.controller';
import { ErpCrmService } from './erp-crm.service';
import { ErpSalesService } from './erp-sales.service';
import { ErpWorkspaceService } from './erp-workspace.service';

@Module({
  imports: [ContactsModule, EmailModule, AutomationModule],
  controllers: [ErpController],
  providers: [ErpWorkspaceService, ErpCrmService, ErpSalesService],
  exports: [ErpWorkspaceService, ErpCrmService, ErpSalesService],
})
export class ErpModule {}
