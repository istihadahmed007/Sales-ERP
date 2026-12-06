import { BullModule } from '@nestjs/bullmq';
import { DynamicModule, Global, Module, Provider } from '@nestjs/common';
import { QUEUE_NAMES } from '@salesflow/shared';
import { AppConfigService } from '../../config/app-config.service';
import { AuthMailerProcessor } from './processors/auth-mailer.processor';
import { SystemTasksProcessor } from './processors/system-tasks.processor';
import { QueueService } from './queue.service';

@Global()
@Module({})
export class QueueModule {
  static register(): DynamicModule {
    const workerEnabled = process.env.VERCEL
      ? process.env.WORKER_ENABLED === 'true'
      : process.env.WORKER_ENABLED !== 'false';
    const providers: Provider[] = [QueueService];
    if (workerEnabled && process.env.NODE_ENV !== 'test') {
      providers.push(SystemTasksProcessor, AuthMailerProcessor);
    }

    return {
      module: QueueModule,
      imports: [
        BullModule.forRootAsync({
          inject: [AppConfigService],
          useFactory: (appConfig: AppConfigService) => {
            const unconfiguredOnVercel = Boolean(process.env.VERCEL) && !appConfig.isRedisConfigured;
            return {
              prefix: appConfig.bullmqPrefix,
              connection: {
                host: appConfig.redisHost,
                port: appConfig.redisPort,
                ...(appConfig.redisUsername ? { username: appConfig.redisUsername } : {}),
                password: appConfig.redisPassword,
                db: appConfig.redisDb,
                ...(appConfig.redisTls ? { tls: {} } : {}),
                lazyConnect: true,
                connectTimeout: process.env.VERCEL ? 2000 : 10000,
                enableOfflineQueue: !unconfiguredOnVercel,
                maxRetriesPerRequest: unconfiguredOnVercel
                  ? 0
                  : !workerEnabled && process.env.VERCEL
                    ? 1
                    : null,
                enableReadyCheck: false,
                retryStrategy: appConfig.isTest
                  ? () => null
                  : (!workerEnabled && process.env.VERCEL) || unconfiguredOnVercel
                    ? () => null
                    : (times: number) => Math.min(times * 250, 3000),
              },
              defaultJobOptions: {
                attempts: 3,
                backoff: {
                  type: 'exponential',
                  delay: 1000,
                },
              },
            };
          },
        }),
        BullModule.registerQueue(
          { name: QUEUE_NAMES.SYSTEM_TASKS },
          { name: QUEUE_NAMES.AUTH_MAILER },
          { name: QUEUE_NAMES.DOMAIN_EVENTS },
          { name: QUEUE_NAMES.WORKFLOW_AUTOMATION },
        ),
      ],
      providers,
      exports: [BullModule, QueueService],
    };
  }
}
