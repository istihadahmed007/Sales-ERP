import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { ErrorMonitoringService } from './modules/monitoring/error-monitoring.service';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const appConfig = configureApp(app);

  const logger = app.get(Logger);
  const errorMonitoring = app.get(ErrorMonitoringService);

  process.on('unhandledRejection', (reason) => {
    errorMonitoring.captureException({
      error: reason,
      source: 'UNHANDLED_REJECTION',
      severity: 'ERROR',
      statusCode: 500,
      code: 'UNHANDLED_REJECTION',
    });
    logger.error('Unhandled Promise rejection captured', undefined, 'ProcessMonitor');
  });

  process.on('uncaughtException', (error) => {
    errorMonitoring.captureException({
      error,
      source: 'UNCAUGHT_EXCEPTION',
      severity: 'FATAL',
      statusCode: 500,
      code: 'UNCAUGHT_EXCEPTION',
    });
    logger.error(`Uncaught exception: ${error.message}`, error.stack, 'ProcessMonitor');
    if (appConfig.isProduction) {
      void app.close().finally(() => process.exit(1));
    }
  });

  await app.listen(appConfig.port, appConfig.host);

  logger.log(
    `SalesFlow API listening on http://${appConfig.host}:${appConfig.port}/${appConfig.globalPrefix}/v${appConfig.defaultVersion} (${appConfig.nodeEnv})`,
    'Bootstrap',
  );
}

void bootstrap();
