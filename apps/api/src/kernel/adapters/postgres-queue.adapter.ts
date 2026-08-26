import { randomUUID } from 'node:crypto';
import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaService } from '../db/prisma.service.js';
import type { Job, JobHandler, JobOptions, QueuePort } from '../ports/queue.port.js';

/**
 * A durable queue on PostgreSQL, for environments without Redis.
 *
 * The mechanism is `FOR UPDATE SKIP LOCKED`: each worker claims rows no other
 * worker has locked, so several workers can drain one queue without seeing the
 * same job twice and without blocking each other. It gives the same
 * at-least-once delivery, retries and dead-lettering as BullMQ, at lower
 * throughput — which is the right trade when the alternative is a second piece
 * of infrastructure to run and back up.
 *
 * Delivery is at-least-once, so handlers must be idempotent on the job id.
 * That is not a limitation of this driver; it is true of BullMQ too.
 */
@Injectable()
export class PostgresQueueAdapter implements QueuePort, OnApplicationShutdown {
  private readonly logger = new Logger(PostgresQueueAdapter.name);
  private readonly handlers = new Map<string, JobHandler<never>>();
  private readonly workerId = `${process.pid}-${randomUUID().slice(0, 8)}`;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private draining = false;

  /** Poll interval. Short enough to feel immediate, long enough to be free. */
  private readonly pollMs = 750;
  private readonly batchSize = 10;
  /** A job locked longer than this is assumed to belong to a dead worker. */
  private readonly staleLockMs = 5 * 60_000;

  constructor(private readonly prisma: PrismaService) {}

  async enqueue<T>(
    queue: string,
    name: string,
    payload: T,
    options: JobOptions = {},
  ): Promise<string> {
    if (options.uniqueKey) {
      const existing = await this.prisma.jobQueue.findFirst({
        where: {
          queue,
          name,
          completedAt: null,
          failedAt: null,
          payload: { path: ['__uniqueKey'], equals: options.uniqueKey },
        },
        select: { id: true },
      });
      if (existing) return existing.id;
    }

    const body =
      options.uniqueKey && payload && typeof payload === 'object'
        ? { ...payload, __uniqueKey: options.uniqueKey }
        : payload;

    const job = await this.prisma.jobQueue.create({
      data: {
        queue,
        name,
        payload: body as never,
        companyId: options.companyId ?? null,
        runAt: new Date(Date.now() + (options.delayMs ?? 0)),
        maxAttempts: options.maxAttempts ?? 5,
      },
      select: { id: true },
    });
    return job.id;
  }

  process<T>(queue: string, handler: JobHandler<T>): void {
    if (this.handlers.has(queue)) {
      throw new Error(`A handler is already registered for queue "${queue}"`);
    }
    this.handlers.set(queue, handler as JobHandler<never>);
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.timer = setInterval(() => void this.tick(), this.pollMs);
    this.logger.log(`Queue worker ${this.workerId} polling ${this.handlers.size} queue(s)`);
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    // Give an in-flight job a moment to finish rather than orphaning its lock.
    for (let i = 0; i < 40 && this.draining; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  async deadLettered(queue: string, limit = 50): Promise<Job[]> {
    const rows = await this.prisma.jobQueue.findMany({
      where: { queue, failedAt: { not: null } },
      orderBy: { failedAt: 'desc' },
      take: limit,
    });
    return rows.map(this.toJob);
  }

  private async tick(): Promise<void> {
    if (!this.running || this.draining) return;
    this.draining = true;
    try {
      for (const [queue, handler] of this.handlers) {
        const claimed = await this.claim(queue);
        for (const job of claimed) {
          await this.run(job, handler);
        }
      }
    } catch (error) {
      this.logger.error(`Queue tick failed: ${(error as Error).message}`);
    } finally {
      this.draining = false;
    }
  }

  /**
   * SKIP LOCKED is what makes this safe under concurrency: a row already locked
   * by another worker is passed over rather than waited on, so two workers never
   * contend and never double-deliver within a tick.
   */
  private async claim(queue: string): Promise<Job[]> {
    const staleBefore = new Date(Date.now() - this.staleLockMs);

    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        queue: string;
        name: string;
        payload: unknown;
        company_id: string | null;
        attempts: number;
        max_attempts: number;
      }>
    >`
      UPDATE ops.job_queue
         SET started_at = now(),
             locked_by  = ${this.workerId},
             locked_at  = now(),
             attempts   = attempts + 1
       WHERE id IN (
         SELECT id FROM ops.job_queue
          WHERE queue = ${queue}
            AND completed_at IS NULL
            AND failed_at IS NULL
            AND run_at <= now()
            AND (locked_at IS NULL OR locked_at < ${staleBefore})
          ORDER BY run_at
          FOR UPDATE SKIP LOCKED
          LIMIT ${this.batchSize}
       )
      RETURNING id, queue, name, payload, company_id, attempts, max_attempts`;

    return rows.map(this.toJob);
  }

  private async run(job: Job, handler: JobHandler<never>): Promise<void> {
    try {
      await handler(job as never);
      await this.prisma.jobQueue.update({
        where: { id: job.id },
        data: { completedAt: new Date(), lockedBy: null, lockedAt: null },
      });
    } catch (error) {
      const message = (error as Error).message.slice(0, 2000);
      const exhausted = job.attempts >= job.maxAttempts;

      if (exhausted) {
        // Never silently dropped — it surfaces in the admin UI (Architecture §7.3).
        await this.prisma.jobQueue.update({
          where: { id: job.id },
          data: { failedAt: new Date(), lastError: message, lockedBy: null, lockedAt: null },
        });
        this.logger.error(
          `Job ${job.name} (${job.id}) dead-lettered after ${job.attempts} attempts: ${message}`,
        );
      } else {
        // Exponential backoff, so a struggling portal is not hammered.
        const backoffMs = Math.min(2 ** job.attempts * 1000, 5 * 60_000);
        await this.prisma.jobQueue.update({
          where: { id: job.id },
          data: {
            runAt: new Date(Date.now() + backoffMs),
            lastError: message,
            startedAt: null,
            lockedBy: null,
            lockedAt: null,
          },
        });
        this.logger.warn(
          `Job ${job.name} (${job.id}) failed, retry ${job.attempts}/${job.maxAttempts} in ${backoffMs}ms`,
        );
      }
    }
  }

  private toJob = (row: {
    id: string;
    queue: string;
    name: string;
    payload: unknown;
    company_id?: string | null;
    companyId?: string | null;
    attempts: number;
    max_attempts?: number;
    maxAttempts?: number;
  }): Job => ({
    id: row.id,
    queue: row.queue,
    name: row.name,
    payload: row.payload,
    companyId: row.company_id ?? row.companyId ?? null,
    attempts: row.attempts,
    maxAttempts: row.max_attempts ?? row.maxAttempts ?? 5,
  });
}
