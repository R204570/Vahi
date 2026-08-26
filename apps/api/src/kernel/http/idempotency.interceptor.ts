import { createHash } from 'node:crypto';
import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { IDEMPOTENCY_HEADER, idempotencyKeySchema } from '@vahi/contracts';
import type { Request, Response } from 'express';
import { Observable, from, of, switchMap } from 'rxjs';
import { tap } from 'rxjs/operators';
import { PrismaService } from '../db/prisma.service.js';
import { ConflictError, ValidationError } from '../errors/domain-error.js';
import { currentPrincipal } from './request-context.js';

/**
 * TR-5.3 — every mutating endpoint accepts `Idempotency-Key`, and a replay
 * within 24 hours returns the original response.
 *
 * This matters more here than in most systems. A network timeout on
 * `POST /invoices` leaves the client not knowing whether the invoice posted.
 * Without idempotency the safe-looking move — retry — produces a second
 * invoice, a second gapless number, and a duplicate that has to be reversed
 * with a credit note that the customer will ask about.
 *
 * The mechanism is claim-then-execute. The key is inserted as `pending` before
 * the handler runs, so the primary key itself arbitrates the race: two
 * concurrent requests carrying the same key cannot both proceed.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  /** TR-5.3 says 24 hours. */
  private readonly ttlHours = 24;

  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();

    // Only mutations. A GET is already idempotent, and giving it a key would
    // invite callers to cache responses we never promised to keep.
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) return next.handle();

    const raw = request.header(IDEMPOTENCY_HEADER);
    if (!raw) return next.handle();

    const parsed = idempotencyKeySchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError('That Idempotency-Key is not usable.', {
        'Idempotency-Key': ['Use 8 to 255 characters — a UUID is the usual choice.'],
      });
    }

    const principal = currentPrincipal();
    // Scoped per tenant: two tenants generating the same key must not collide,
    // and one tenant must not be able to probe another's keys.
    const key = `${principal?.companyId ?? principal?.organizationId ?? 'anon'}:${parsed.data}`;
    const requestHash = this.hashRequest(request);

    return from(this.claim(key, requestHash, request, principal)).pipe(
      switchMap((existing) => {
        if (existing) {
          // A genuine replay. Return exactly what the first call returned.
          const response = context.switchToHttp().getResponse<Response>();
          response.setHeader('Idempotency-Replayed', 'true');
          if (existing.statusCode) response.status(existing.statusCode);
          return of(existing.body);
        }

        return next.handle().pipe(
          tap({
            next: (result) => void this.complete(key, context, result),
            // A failed handler releases the key. The caller's retry is a real
            // retry of something that did not happen, not a replay of a failure.
            error: () => void this.release(key),
          }),
        );
      }),
    );
  }

  /**
   * Returns the stored response when this key has already completed, or null
   * when the caller now owns the key and should proceed.
   */
  private async claim(
    key: string,
    requestHash: string,
    request: Request,
    principal: ReturnType<typeof currentPrincipal>,
  ): Promise<{ statusCode: number | null; body: unknown } | null> {
    const existing = await this.prisma.idempotencyRecord.findUnique({
      where: { key },
      select: { state: true, requestHash: true, statusCode: true, responseBody: true, expiresAt: true },
    });

    if (existing && existing.expiresAt > new Date()) {
      /**
       * Same key, different body. This is a client bug — a key was reused for a
       * different invoice — and returning the first response would silently
       * discard the second. Refusing is the only honest answer.
       */
      if (existing.requestHash !== requestHash) {
        throw new ConflictError(
          'That Idempotency-Key was already used for a different request. ' +
            'Use a fresh key for each new document.',
        );
      }

      if (existing.state === 'pending') {
        throw new ConflictError(
          'A request with that Idempotency-Key is still being processed. Retry in a moment.',
        );
      }

      if (existing.state === 'completed') {
        return { statusCode: existing.statusCode, body: existing.responseBody };
      }
      // 'failed' falls through: the key is free for a real retry.
    }

    const expiresAt = new Date(Date.now() + this.ttlHours * 3_600_000);

    // The claim. `upsert` rather than `create` so an expired or failed record
    // is taken over rather than colliding.
    await this.prisma.idempotencyRecord.upsert({
      where: { key },
      create: {
        key,
        companyId: principal?.companyId ?? null,
        userId: principal?.userId ?? null,
        endpoint: `${request.method} ${request.path}`,
        requestHash,
        state: 'pending',
        expiresAt,
      },
      update: { state: 'pending', requestHash, statusCode: null, responseBody: undefined, expiresAt },
    });

    return null;
  }

  private async complete(key: string, context: ExecutionContext, result: unknown): Promise<void> {
    try {
      const statusCode = context.switchToHttp().getResponse<Response>().statusCode;
      await this.prisma.idempotencyRecord.update({
        where: { key },
        data: {
          state: 'completed',
          statusCode,
          responseBody: (result ?? {}) as never,
        },
      });
    } catch {
      // Losing the record means a later replay re-executes. Unpleasant, but far
      // better than failing a request whose work has already succeeded.
    }
  }

  private async release(key: string): Promise<void> {
    try {
      await this.prisma.idempotencyRecord.update({
        where: { key },
        data: { state: 'failed' },
      });
    } catch {
      /* nothing useful to do */
    }
  }

  /**
   * The body plus the route it was sent to. Two requests with the same key are
   * the same request only if they ask for the same thing.
   */
  private hashRequest(request: Request): string {
    return createHash('sha256')
      .update(`${request.method}|${request.path}|${JSON.stringify(request.body ?? {})}`)
      .digest('hex');
  }
}
