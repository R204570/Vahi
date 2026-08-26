import {
  type CallHandler,
  type ExecutionContext,
  Inject,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { tap } from 'rxjs/operators';
import type { Observable } from 'rxjs';
import { AUDITED_METHODS, AUDIT_PORT, type AuditPort } from '../ports/audit.port.js';
import { PERMISSION_KEY } from './auth.guard.js';

/**
 * SEC-7.1 — every mutating request writes an audit record.
 *
 * Doing this in an interceptor rather than in each use case is the difference
 * between a trail that is complete and one that covers whatever the author
 * remembered. The permission already declared on every route (TR-5.10) supplies
 * the action name, so a new endpoint is audited the moment it exists, with no
 * extra step for anyone to skip.
 *
 * Use cases may still record richer entries themselves — posting writes the
 * financial after-state, which no interceptor could know. Those are additions,
 * not replacements.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AUDIT_PORT) private readonly audit: AuditPort,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();

    if (!AUDITED_METHODS.has(request.method)) return next.handle();

    const permissions = this.reflector.getAllAndOverride<string[]>(PERMISSION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    /**
     * Only routes that declare a permission are recorded here.
     *
     * A route without one is `@Public()` — registration, login, logout, refresh.
     * Those happen before a principal exists, so this interceptor cannot say who
     * did them, and the controllers already write their own records with the
     * actor supplied explicitly. Recording them here as well produced two rows
     * per event, the second named `post:/api/v1/auth/register`, which is both a
     * duplicate and a worse description than the one beside it.
     */
    if (!permissions || permissions.length === 0) return next.handle();

    // The declared permission is the most accurate name for what happened:
    // `invoice:post` says more than `POST /api/v1/invoices`.
    const action = permissions[0]!;
    const [entityType] = action.split(':');

    return next.handle().pipe(
      tap({
        next: (result) => {
          // Only successful requests. A rejected one is either a validation
          // failure, which is noise, or a denial, which the guard already
          // recorded with the reason it was refused.
          void this.audit.record({
            action,
            entityType: entityType ?? 'request',
            entityId: this.entityIdOf(result, request),
            after: this.summarise(result),
          });
        },
      }),
    );
  }

  private entityIdOf(result: unknown, request: Request): string | null {
    if (result && typeof result === 'object') {
      const record = result as Record<string, unknown>;
      for (const key of ['id', 'companyId', 'voucherId']) {
        if (typeof record[key] === 'string') return record[key] as string;
      }
    }
    return (request.params?.id as string | undefined) ?? null;
  }

  /**
   * Records what the operation produced, not the whole response. A list
   * endpoint's 200 rows are not evidence of a change, and storing them would
   * make the audit log larger than the ledger it describes.
   */
  private summarise(result: unknown): unknown {
    if (!result || typeof result !== 'object') return null;
    if (Array.isArray(result)) return { count: result.length };

    const record = result as Record<string, unknown>;
    if (Array.isArray(record.items)) return { count: (record.items as unknown[]).length };

    const summary: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) {
      if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
        summary[key] = value;
      }
    }
    return Object.keys(summary).length > 0 ? summary : null;
  }
}
