import { Injectable, Optional } from '@nestjs/common';
import { DomainEventStatus, Prisma } from '@prisma/client';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { QueueService } from '../../infrastructure/queue/queue.service';

export interface PublishDomainEventInput {
  tenantId: string;
  companyId: string;
  branchId?: string | null;
  aggregateType: string;
  aggregateId: string;
  eventName: string;
  eventVersion?: string;
  correlationId?: string;
  idempotencyKey?: string;
  payload: Record<string, unknown>;
}

export interface DispatchedDomainEventPayload {
  id: string;
  tenantId: string;
  companyId: string;
  branchId?: string | null;
  eventName: string;
  aggregateType: string;
  aggregateId: string;
  payload?: Record<string, unknown>;
}

@Injectable()
export class DomainEventsService {
  private readonly eventListeners: Array<
    (event: DispatchedDomainEventPayload) => Promise<void>
  > = [];

  constructor(
    private readonly prisma: PrismaService,
    @InjectPinoLogger(DomainEventsService.name)
    private readonly logger: PinoLogger,
    @Optional()
    private readonly queueService?: QueueService,
  ) {}

  registerEventListener(
    listener: (event: DispatchedDomainEventPayload) => Promise<void>,
  ): void {
    this.eventListeners.push(listener);
  }

  /**
   * Persists a domain event inside the caller's transactional DB context (`tx`)
   * so downstream Accounting and Sales modules never observe uncommitted inventory changes.
   */
  async recordInTransaction(
    tx: Prisma.TransactionClient,
    input: PublishDomainEventInput,
  ) {
    const event = await tx.domainEvent.create({
      data: {
        tenantId: input.tenantId,
        companyId: input.companyId,
        branchId: input.branchId ?? null,
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        eventName: input.eventName,
        eventVersion: input.eventVersion ?? '1.0',
        correlationId: input.correlationId ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        payload: input.payload as Prisma.InputJsonValue,
        status: DomainEventStatus.PENDING,
      },
    });

    this.logger.debug(
      {
        eventId: event.id,
        eventName: event.eventName,
        tenantId: input.tenantId,
        companyId: input.companyId,
      },
      'Recorded transactional domain event',
    );

    return event;
  }

  /**
   * Best-effort dispatch of a committed domain event to BullMQ (`domain-events` queue).
   * Safe no-op when Redis is unavailable; event remains durable in `domain_events`.
   */
  async dispatchCommittedEvent(event: {
    id: string;
    tenantId: string;
    companyId: string;
    branchId?: string | null;
    eventName: string;
    aggregateType: string;
    aggregateId: string;
    payload?: Prisma.JsonValue | Record<string, unknown> | null;
  }): Promise<void> {
    if (this.eventListeners.length > 0) {
      let resolvedPayload: Record<string, unknown> | undefined =
        event.payload && typeof event.payload === 'object' && !Array.isArray(event.payload)
          ? (event.payload as Record<string, unknown>)
          : undefined;
      let resolvedBranchId = event.branchId ?? null;
      if (!resolvedPayload) {
        try {
          const row = await this.prisma.withSystemContext((tx) =>
            tx.domainEvent.findUnique({ where: { id: event.id } }),
          );
          if (row && row.payload && typeof row.payload === 'object') {
            resolvedPayload = row.payload as Record<string, unknown>;
            resolvedBranchId = row.branchId ?? resolvedBranchId;
          }
        } catch {
          resolvedPayload = {};
        }
      }

      const fullEvent: DispatchedDomainEventPayload = {
        id: event.id,
        tenantId: event.tenantId,
        companyId: event.companyId,
        branchId: resolvedBranchId,
        eventName: event.eventName,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
        payload: resolvedPayload ?? {},
      };

      for (const listener of this.eventListeners) {
        try {
          await listener(fullEvent);
        } catch (err) {
          this.logger.warn(
            {
              eventId: event.id,
              eventName: event.eventName,
              err: err instanceof Error ? err.message : String(err),
            },
            'In-process domain event listener error',
          );
        }
      }
    }

    if (process.env.NODE_ENV === 'test' && !this.queueService?.enqueueDomainEvent) {
      return;
    }

    const result = await this.queueService?.enqueueDomainEvent?.({
      eventId: event.id,
      tenantId: event.tenantId,
      companyId: event.companyId,
      eventName: event.eventName,
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
    });

    if (result?.jobId) {
      await this.prisma
        .withSystemContext((tx) =>
          tx.domainEvent.update({
            where: { id: event.id },
            data: { status: DomainEventStatus.PUBLISHED, publishedAt: new Date() },
          }),
        )
        .catch(() => undefined);
    }
  }
}
