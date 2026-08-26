/**
 * Background work, stated as a port.
 *
 * The target stack is Redis + BullMQ. It is not available in this environment,
 * so the default driver is PostgreSQL with `FOR UPDATE SKIP LOCKED` — the same
 * durability guarantees, lower throughput, and no new infrastructure. Swapping
 * to BullMQ is a provider change in one module (MOD-7), because nothing above
 * this interface knows which one is running.
 */
export interface JobOptions {
  /** Delay before the job becomes eligible to run. */
  readonly delayMs?: number;
  readonly maxAttempts?: number;
  /** Tenant namespacing (SEC-4.6) — queue payloads never cross tenants. */
  readonly companyId?: string | null;
  /** Deduplication key: enqueueing the same key twice is a no-op while pending. */
  readonly uniqueKey?: string;
}

export interface Job<T = unknown> {
  readonly id: string;
  readonly queue: string;
  readonly name: string;
  readonly payload: T;
  readonly companyId: string | null;
  readonly attempts: number;
  readonly maxAttempts: number;
}

export type JobHandler<T = unknown> = (job: Job<T>) => Promise<void>;

export interface QueuePort {
  enqueue<T>(queue: string, name: string, payload: T, options?: JobOptions): Promise<string>;
  /** Register a handler. Handlers must be idempotent — delivery is at-least-once. */
  process<T>(queue: string, handler: JobHandler<T>): void;
  /** Jobs that exhausted their attempts. Visible in the admin UI, never dropped. */
  deadLettered(queue: string, limit?: number): Promise<Job[]>;
  start(): Promise<void>;
  stop(): Promise<void>;
}

export const QUEUE_PORT = Symbol('QUEUE_PORT');
