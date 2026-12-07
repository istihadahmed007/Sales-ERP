import { Module } from '@nestjs/common';
import { IntegrationsModule } from '../integrations/integrations.module';
import { EmailController } from './email.controller';
import { EmailService } from './email.service';
import { PdfService } from './pdf.service';

@Module({
  imports: [IntegrationsModule],
  controllers: [EmailController],
  providers: [EmailService, PdfService],
  exports: [EmailService, PdfService],
})
export class EmailModule {}
