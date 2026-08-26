import { z } from 'zod';

/**
 * The shared HTTP contract: RFC 9457 problems (TR-5.5) and keyset pagination
 * (TR-5.4). OFFSET pagination is not offered here, deliberately — a type that
 * does not exist cannot be used on tenant data.
 */

export const PROBLEM_BASE = 'https://vahi.app/problems';

export const PROBLEM_TYPES = {
  validation: `${PROBLEM_BASE}/validation-failed`,
  unauthenticated: `${PROBLEM_BASE}/unauthenticated`,
  forbidden: `${PROBLEM_BASE}/forbidden`,
  notFound: `${PROBLEM_BASE}/not-found`,
  conflict: `${PROBLEM_BASE}/conflict`,
  periodLocked: `${PROBLEM_BASE}/period-locked`,
  unbalanced: `${PROBLEM_BASE}/unbalanced-voucher`,
  immutable: `${PROBLEM_BASE}/posted-document-immutable`,
  approvalRequired: `${PROBLEM_BASE}/approval-required`,
  entitlement: `${PROBLEM_BASE}/plan-limit-reached`,
  rateLimited: `${PROBLEM_BASE}/rate-limited`,
  upstream: `${PROBLEM_BASE}/upstream-unavailable`,
  internal: `${PROBLEM_BASE}/internal-error`,
} as const;

export type ProblemType = (typeof PROBLEM_TYPES)[keyof typeof PROBLEM_TYPES];

/**
 * SEC-5.9 — the client gets a generic, stable shape. Detail goes to logs against
 * the correlation id. `errors` carries only field-level validation feedback,
 * never internal identifiers, SQL or the existence of another tenant's record.
 */
export interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  traceId?: string;
  errors?: Record<string, string[]>;
}

export const problemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
  instance: z.string().optional(),
  traceId: z.string().optional(),
  errors: z.record(z.array(z.string())).optional(),
});

/** Keyset pagination. The cursor is opaque to the client by design. */
export const pageQuerySchema = z.object({
  cursor: z.string().max(512).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  direction: z.enum(['forward', 'backward']).default('forward'),
});

export type PageQuery = z.infer<typeof pageQuerySchema>;

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
  prevCursor: string | null;
  /** Present only where it is cheap to know. Never a COUNT(*) over tenant data. */
  totalEstimate?: number;
}

export function pageSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({
    items: z.array(item),
    nextCursor: z.string().nullable(),
    prevCursor: z.string().nullable(),
    totalEstimate: z.number().int().optional(),
  });
}

/** TR-5.3 — every mutating endpoint accepts this; replays within 24 h return the original. */
export const IDEMPOTENCY_HEADER = 'idempotency-key';
export const idempotencyKeySchema = z.string().min(8).max(255);

export const sortDirectionSchema = z.enum(['asc', 'desc']).default('desc');
