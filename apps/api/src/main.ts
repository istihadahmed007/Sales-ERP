import 'reflect-metadata';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { ProblemDetailsFilter } from './common/filters/problem-details.filter';

export async function createApiApp(options?: {
  autoInit?: boolean;
}): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    abortOnError: false,
  });
  app.useLogger(app.get(Logger));

  const configService = app.get(ConfigService);
  const webOrigin =
    configService.get<string>('WEB_ORIGIN') ?? 'http://localhost:3000';
  const appUrl = configService.get<string>('APP_URL');
  const allowedOrigins = Array.from(
    new Set([
      ...webOrigin
        .split(',')
        .map((o) => o.trim().replace(/\/+$/, ''))
        .filter(Boolean),
      ...(appUrl ? [appUrl.trim().replace(/\/+$/, '')] : []),
    ]),
  );

  app.use(helmet());
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
  });

  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.enableShutdownHooks();

  const nodeEnv = configService.get<string>('NODE_ENV') ?? 'development';
  const enableSwagger =
    nodeEnv !== 'production' ||
    configService.get<string>('ENABLE_SWAGGER') === 'true';

  if (enableSwagger) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('SalesFlow ERP API')
      .setDescription(
        'Multi-tenant enterprise ERP REST API covering CRM, Sales, Inventory, Invoicing, Payments, Email, Google Integrations, and Automation.',
      )
      .setVersion('0.1.0')
      .addBearerAuth()
      .addApiKey(
        { type: 'apiKey', name: 'X-Company-Id', in: 'header' },
        'company-id',
      )
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  if (options?.autoInit) {
    await app.init();
  }

  return app;
}

async function bootstrap(): Promise<void> {
  const app = await createApiApp({ autoInit: false });
  const configService = app.get(ConfigService);
  const port = configService.get<number>('API_PORT') ?? 4000;
  await app.listen(port);
  app.get(Logger).log(`SalesFlow API listening on port ${port}`);
}

if (require.main === module) {
  void bootstrap();
}
