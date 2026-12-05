import { Queue, QueueEvents, Worker } from 'bullmq';
import Redis from 'ioredis';
import crypto from 'node:crypto';
import { resolveLiveRedisDescribe } from './helpers/live-infra-gate';

/**
 * Live Redis & BullMQ Integration Suite.
 * Runs when RUN_REDIS_INTEGRATION_TESTS=true against disposable test Redis.
 */
const describeIfRedis = resolveLiveRedisDescribe();

describeIfRedis('Redis & BullMQ Queue Retries (Live Redis)', () => {
  const redisHost = process.env.REDIS_HOST || 'localhost';
  const redisPort = Number(process.env.REDIS_PORT || 6379);
  const redisPassword = process.env.REDIS_PASSWORD || undefined;
  const redisDb = Number(process.env.REDIS_DB || 1);

  let client: Redis;

  beforeAll(async () => {
    client = new Redis({
      host: redisHost,
      port: redisPort,
      password: redisPassword,
      db: redisDb,
      maxRetriesPerRequest: 2,
    });
    await expect(client.ping()).resolves.toBe('PONG');
  });

  afterAll(async () => {
    await client?.quit();
  });

  it('supports authenticated TTL key operations and BullMQ automatic job retries', async () => {
    const testKey = `sf:live-test:${crypto.randomUUID()}`;
    await client.set(testKey, 'ok', 'PX', 5000);
    await expect(client.get(testKey)).resolves.toBe('ok');
    await client.del(testKey);

    const queueName = `sf_live_retry_${crypto.randomUUID().slice(0, 8)}`;
    const connection = {
      host: redisHost,
      port: redisPort,
      password: redisPassword,
      db: redisDb,
      maxRetriesPerRequest: null,
    };

    const queue = new Queue(queueName, { connection });
    const events = new QueueEvents(queueName, { connection });
    await events.waitUntilReady();

    let attemptsSeen = 0;
    const worker = new Worker(
      queueName,
      async () => {
        attemptsSeen += 1;
        if (attemptsSeen === 1) {
          throw new Error('Transient worker failure on attempt 1');
        }
        return { ok: true, attemptsSeen };
      },
      { connection },
    );

    try {
      const job = await queue.add(
        'retry-check',
        { probe: true },
        { attempts: 2, backoff: { type: 'fixed', delay: 100 } },
      );
      const outcome = await job.waitUntilFinished(events, 10000);
      expect(outcome).toEqual({ ok: true, attemptsSeen: 2 });
      expect(attemptsSeen).toBe(2);
    } finally {
      await worker.close();
      await events.close();
      await queue.obliterate({ force: true }).catch(() => {});
      await queue.close();
    }
  });
});
