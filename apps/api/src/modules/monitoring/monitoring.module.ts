import { Global, Module } from '@nestjs/common';
import { ErrorMonitoringService } from './error-monitoring.service';
import { HttpTelemetryInterceptor } from './http-telemetry.interceptor';

@Global()
@Module({
  providers: [ErrorMonitoringService, HttpTelemetryInterceptor],
  exports: [ErrorMonitoringService, HttpTelemetryInterceptor],
})
export class MonitoringModule {}
