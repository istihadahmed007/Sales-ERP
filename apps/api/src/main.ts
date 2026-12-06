import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { AppConfigService } from './config/app-config.service';
import { ErrorMonitoringService } from './modules/monitoring/error-monitoring.service';

let processMonitorsRegistered = false;

function registerProcessMonitors(app: INestApplication, appConfig: AppConfigService): void {
  if (processMonitorsRegistered) {
    return;
  }
  processMonitorsRegistered = true;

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
    if (appConfig.isProduction && !process.env.VERCEL) {
      void app.close().finally(() => process.exit(1));
    }
  });
}

type ExpressRequestHandler = (req: IncomingMessage, res: ServerResponse) => void;
let vercelHandlerPromise: Promise<ExpressRequestHandler> | null = null;

async function getVercelHandler(): Promise<ExpressRequestHandler> {
  if (!vercelHandlerPromise) {
    vercelHandlerPromise = (async () => {
      const app = await NestFactory.create(AppModule, { bufferLogs: true });
      const appConfig = configureApp(app);
      registerProcessMonitors(app, appConfig);
      await app.init();
      return app.getHttpAdapter().getInstance() as ExpressRequestHandler;
    })().catch((err) => {
      vercelHandlerPromise = null;
      throw err;
    });
  }
  return vercelHandlerPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const expressHandler = await getVercelHandler();
  expressHandler(req, res);
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const appConfig = configureApp(app);
  registerProcessMonitors(app, appConfig);

  const logger = app.get(Logger);
  const rawPort = process.env.PORT;
  const numericPort = rawPort ? Number(rawPort) || appConfig.port : appConfig.port;
  await app.listen(numericPort, appConfig.host);

  logger.log(
    `SalesFlow API listening on http://${appConfig.host}:${rawPort || appConfig.port}/${appConfig.globalPrefix}/v${appConfig.defaultVersion} (${appConfig.nodeEnv})`,
    'Bootstrap',
  );
}

if (!process.env.VERCEL) {
  void bootstrap();
}
