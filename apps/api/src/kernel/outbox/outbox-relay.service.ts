import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { PrismaService } from '../db/prisma.service.js';
import type { DomainEvent } from './outbox.service.js';

export type EventHandler = (event: PublishedEvent) => Promise<void>;

export interface PublishedEvent extends DomainEvent {
  /** Handlers are idempotent on this id — delivery is at-least-once. */
  readonly id: string;
  readonly occurredAt: Date;
}

/**
 * Polls unpublished outbox rows and hands them to registered handlers.
 *
 * With Redis this would push to a stream and let consumers pull. Without it,
 * the relay both publishes and dispatches in-process. The contract handlers see
 * is identical, so moving to a stream later changes this file and nothing else.
 *
 * A handler that keeps failing lands in the dead-letter state and stays
 * visible. It is never silently dropped — a swallowed `InvoicePosted` is a
 * missing IRN, and the customer finds out from the department.
 */
@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxRelay.name);
  private readonly handlers = new Map<string, EventHandler[]>();
  private timer: NodeJS.Timeout | null = null;
  private draining = false;
  private enabled = true;

  private readonly pollMs = 500;
  private readonly batchSize = 50;
  private readonly maxAttempts = 8;

  constructor(private readonly prisma: PrismaService) {}

  /** Subscribing twice to one event type is normal: many modules react to InvoicePosted. */
  on(eventType: string, handler: EventHandler): void {
    const existing = this.handlers.get(eventType) ?? [];
    existing.push(handler);
    this.handlers.set(eventType, existing);
  }

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.drain(), this.pollMs);
    this.logger.log(`Outbox relay started for ${this.handlers.size} event type(s)`);
  }

  async onApplicationShutdown(): Promise<void> {
    this.enabled = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async drain(): Promise<number> {
    if (!this.enabled || this.draining) return 0;
    this.draining = true;
    let handled = 0;

    try {
      // SKIP LOCKED so several API instances can share the relay duty without
      // delivering the same event twice in one pass.
      const rows = await this.prisma.$queryRaw<
        Array<{
          id: string;
          event_type: string;
          event_version: number;
          aggregate_type: string;
          aggregate_id: string;
          company_id: string | null;
          payload: unknown;
          metadata: unknown;
          occurred_at: Date;
          attempts: number;
        }>
      >`
        SELECT id, event_type, event_version, aggregate_type, aggregate_id,
               company_id, payload, metadata, occurred_at, attempts
          FROM platform.outbox_events
         WHERE published_at IS NULL
           AND dead_lettered_at IS NULL
         ORDER BY occurred_at
         FOR UPDATE SKIP LOCKED
         LIMIT ${this.batchSize}`;

      for (const row of rows) {
        const event: PublishedEvent = {
          id: row.id,
          type: row.event_type,
          version: row.event_version,
          aggregateType: row.aggregate_type,
          aggregateId: row.aggregate_id,
          companyId: row.company_id,
          payload: row.payload,
          metadata: (row.metadata ?? {}) as Record<string, unknown>,
          occurredAt: row.occurred_at,
        };

        const handlers = this.handlers.get(event.type) ?? [];
        try {
          // Sequential rather than parallel: an event's handlers often touch the
          // same rows, and a predictable order is worth more here than latency.
          for (const handler of handlers) {
            await handler(event);
          }
          await this.prisma.outboxEvent.update({
            where: { id: event.id },
            data: { publishedAt: new Date() },
          });
          handled++;
        } catch (error) {
          await this.recordFailure(event, row.attempts, error as Error);
        }
      }
    } catch (error) {
      this.logger.error(`Outbox drain failed: ${(error as Error).message}`);
    } finally {
      this.draining = false;
    }
    return handled;
  }

  private async recordFailure(
    event: PublishedEvent,
    attempts: number,
    error: Error,
  ): Promise<void> {
    const next = attempts + 1;
    const exhausted = next >= this.maxAttempts;

    await this.prisma.outboxEvent.update({
      where: { id: event.id },
      data: {
        attempts: next,
        lastError: error.message.slice(0, 2000),
        deadLetteredAt: exhausted ? new Date() : null,
      },
    });

    if (exhausted) {
      this.logger.error(
        `Event ${event.type} (${event.id}) dead-lettered after ${next} attempts: ${error.message}`,
      );
    } else {
      this.logger.warn(`Event ${event.type} (${event.id}) failed, attempt ${next}: ${error.message}`);
    }
  }

  /** Used by tests to run the relay deterministically instead of on a timer. */
  async drainNow(): Promise<number> {
    this.draining = false;
    return this.drain();
  }
}
