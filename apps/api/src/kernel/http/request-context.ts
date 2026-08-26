import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { Principal } from '@vahi/contracts';
import type { NextFunction, Request, Response } from 'express';

/**
 * Per-request state, carried without threading it through every signature.
 *
 * The principal lives here rather than on the request object because the audit
 * writer, the repositories and the outbox all need it, and passing it by hand
 * through six layers guarantees that one path eventually forgets — which, for
 * an audit trail, means a record with no actor.
 */
export interface RequestContext {
  readonly traceId: string;
  readonly requestId: string;
  readonly ip: string | undefined;
  readonly userAgent: string | undefined;
  readonly method: string;
  readonly path: string;
  principal: Principal | null;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function currentContext(): RequestContext | undefined {
  return storage.getStore();
}

export function currentPrincipal(): Principal | null {
  return storage.getStore()?.principal ?? null;
}

/** For code that must have a principal — throws rather than writing a null actor. */
export function requirePrincipal(): Principal {
  const principal = currentPrincipal();
  if (!principal) {
    throw new Error('No principal in scope. This code path must run inside an authenticated request.');
  }
  return principal;
}

export function runWithContext<T>(context: RequestContext, fn: () => T): T {
  return storage.run(context, fn);
}

@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    // TR-5.6 — honour an inbound W3C traceparent so a trace spans the browser,
    // the API and the database; mint one when there is none.
    const traceparent = req.header('traceparent');
    const traceId = traceparent?.split('-')[1] ?? randomUUID().replace(/-/g, '');
    const requestId = randomUUID();

    const context: RequestContext = {
      traceId,
      requestId,
      ip: req.ip,
      userAgent: req.header('user-agent'),
      method: req.method,
      path: req.path,
      principal: null,
    };

    (req as Request & { traceId: string }).traceId = traceId;
    res.setHeader('traceparent', `00-${traceId}-${requestId.replace(/-/g, '').slice(0, 16)}-01`);

    runWithContext(context, () => next());
  }
}
