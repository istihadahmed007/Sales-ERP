import { Module } from '@nestjs/common';
import { ContactsModule } from '../contacts/contacts.module';
import { HealthModule } from '../health/health.module';
import { IntegrationsController } from './integrations.controller';
import { IntegrationsService } from './integrations.service';

@Module({
  imports: [ContactsModule, HealthModule],
  controllers: [IntegrationsController],
  providers: [IntegrationsService],
  exports: [IntegrationsService],
})
export class IntegrationsModule {}
