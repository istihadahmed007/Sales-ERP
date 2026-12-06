import { MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { API_CONSTANTS, SENSITIVE_LOG_FIELDS, generateCorrelationId } from '@salesflow/shared';
import { IncomingMessage } from 'node:http';
import { LoggerModule } from 'nestjs-pino';
import { RequestWithContext } from './common/decorators/tenant-context.decorator';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response-envelope.interceptor';
import { CorrelationIdMiddleware } from './common/middleware/correlation-id.middleware';
import { AppConfigModule } from './config/app-config.module';
import { AppConfigService } from './config/app-config.service';
import { ValidatedEnv } from './config/env.schema';
import { DatabaseModule } from './infrastructure/database/database.module';
import { QueueModule } from './infrastructure/queue/queue.module';
import { RedisModule } from './infrastructure/redis/redis.module';
import { AuditModule } from './modules/audit/audit.module';
import { AccountingModule } from './modules/accounting/accounting.module';
import { AiModule } from './modules/ai/ai.module';
import { MonitoringModule } from './modules/monitoring/monitoring.module';
import { HttpTelemetryInterceptor } from './modules/monitoring/http-telemetry.interceptor';
import { AuthModule } from './modules/auth/auth.module';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard';
import { PlatformOperatorGuard } from './modules/auth/guards/platform-operator.guard';
import { BusinessModulesModule } from './modules/business-modules/business-modules.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { CrmModule } from './modules/crm/crm.module';
import { DomainEventsModule } from './modules/domain-events/domain-events.module';
import { HealthModule } from './modules/health/health.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { ProcurementModule } from './modules/procurement/procurement.module';
import { PermissionsGuard } from './modules/rbac/guards/permissions.guard';
import { RbacModule } from './modules/rbac/rbac.module';
import { RetailModule } from './modules/retail/retail.module';
import { SalesModule } from './modules/sales/sales.module';
import { SystemModule } from './modules/system/system.module';
import { PlatformAdminModule } from './modules/platform-admin/platform-admin.module';
import { TenancyModule } from './modules/tenancy/tenancy.module';
import { TravelModule } from './modules/travel/travel.module';
import { WorkflowsModule } from './modules/workflows/workflows.module';

@Module({
  imports: [
    AppConfigModule,
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<ValidatedEnv, true>) => [
        {
          ttl: config.get('AUTH_RATE_LIMIT_TTL_MS', { infer: true }),
          limit: config.get('AUTH_RATE_LIMIT_MAX', { infer: true }) * 5,
        },
      ],
    }),
    LoggerModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (appConfig: AppConfigService) => ({
        pinoHttp: {
          enabled: appConfig.logLevel !== 'silent',
          level: appConfig.logLevel,
          genReqId: (req: IncomingMessage) => {
            const ctxReq = req as unknown as RequestWithContext;
            return (
              ctxReq.correlationId ||
              (req.headers[API_CONSTANTS.HEADER_REQUEST_ID] as string | undefined) ||
              generateCorrelationId()
            );
          },
            redact: {
              paths: [
                'req.headers.authorization',
                'req.headers.cookie',
                'req.headers["x-api-key"]',
                'res.headers["set-cookie"]',
                ...SENSITIVE_LOG_FIELDS.map((field) => `req.body.${field}`),
              ],
              censor: '[REDACTED]',
            },
            serializers: {
              req: (req: { id?: unknown; method?: string; url?: string }) => ({
                id: req.id,
                method: req.method,
                url: typeof req.url === 'string' ? req.url.split('?')[0] : req.url,
              }),
            },
          customProps: (req: IncomingMessage) => {
            const ctxReq = req as unknown as RequestWithContext;
            return {
              requestId: ctxReq.correlationId,
              userId: ctxReq.authUser?.userId,
              tenantId: ctxReq.tenantContext?.tenantId,
              companyId: ctxReq.tenantContext?.companyId,
              branchId: ctxReq.tenantContext?.branchId,
            };
          },
          transport:
            appConfig.logPretty && !appConfig.isProduction
              ? {
                  target: 'pino-pretty',
                  options: {
                    colorize: true,
                    singleLine: true,
                    translateTime: 'SYS:standard',
                  },
                }
              : undefined,
        },
      }),
    }),
    DatabaseModule,
    RedisModule,
    MonitoringModule,
    QueueModule.register(),
    AuditModule,
    AuthModule,
    RbacModule,
    HealthModule,
    SystemModule,
    PlatformAdminModule,
    TenancyModule,
    BusinessModulesModule,
    DomainEventsModule,
    NotificationsModule,
    CrmModule,
    CatalogModule,
    InventoryModule,
    ProcurementModule,
    AccountingModule,
    SalesModule,
    WorkflowsModule,
    RetailModule,
    TravelModule,
    AiModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionsGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PlatformOperatorGuard,
    },
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: HttpTelemetryInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ResponseEnvelopeInterceptor,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes({
      path: '{*path}',
      method: RequestMethod.ALL,
    });
  }
}
