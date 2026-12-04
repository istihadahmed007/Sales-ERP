import { INestApplication, VersioningType } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { API_CONSTANTS } from '@salesflow/shared';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { createGlobalValidationPipe } from './common/pipes/validation-pipe.factory';
import { AppConfigService } from './config/app-config.service';

export function configureApp(app: INestApplication): AppConfigService {
  const appConfig = app.get(AppConfigService);

  app.useLogger(app.get(Logger));
  if (appConfig.isProduction) {
    const httpInstance = app.getHttpAdapter().getInstance() as {
      set?: (setting: string, val: unknown) => void;
    };
    httpInstance.set?.('trust proxy', 1);
  }
  app.use(helmet());
  app.use(compression());
  app.use(cookieParser());

  app.enableCors({
    origin: appConfig.corsOrigins.length > 0 ? appConfig.corsOrigins : false,
    credentials: true,
    exposedHeaders: [API_CONSTANTS.HEADER_REQUEST_ID],
  });

  app.setGlobalPrefix(appConfig.globalPrefix);
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: appConfig.defaultVersion,
  });

  app.useGlobalPipes(createGlobalValidationPipe());
  app.enableShutdownHooks();

  if (appConfig.swaggerEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle(appConfig.appName)
      .setDescription(
        'SalesFlow ERP modular monolith API — authentication, multi-tenant scoped RBAC, auditing, and organization hierarchy.',
      )
      .setVersion(appConfig.appVersion)
      .addBearerAuth()
      .addApiKey(
        {
          type: 'apiKey',
          name: API_CONSTANTS.HEADER_TENANT_ID,
          in: 'header',
          description: 'Optional active tenant UUID context header',
        },
        'tenant-context',
      )
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup(`${appConfig.globalPrefix}/docs`, app, document, {
      jsonDocumentUrl: `${appConfig.globalPrefix}/docs-json`,
      swaggerOptions: {
        persistAuthorization: true,
        displayRequestDuration: true,
      },
    });
  }

  return appConfig;
}
