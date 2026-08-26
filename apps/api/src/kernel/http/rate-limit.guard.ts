import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { DomainError } from '../errors/domain-error.js';
import { PROBLEM_TYPES } from '@vahi/contracts';
import { CACHE_PORT, type CachePort } from '../ports/cache.port.js';
import { currentPrincipal } from './request-context.js';

/**
 * TR-5.7 and SEC-5.10 — limits per (tenant, user, endpoint class), reported
 * through `RateLimit-*` headers.
 *
 * Per-account lockout already exists in AuthService, and it is not enough on
 * its own: credential stuffing spreads one attempt across ten thousand
 * accounts, so no single account ever reaches its threshold. That attack is
 * bounded by a per-IP limit on the login endpoint, which is what this adds.
 */

export const RATE_LIMIT_KEY = 'vahi:rate-limit';

export interface RateLimitPolicy {
  readonly limit: number;
  readonly windowSeconds: number;
  /** Count against the caller's address rather than their identity. */
  readonly byIp?: boolean;
}

export const RateLimit = (policy: RateLimitPolicy) => SetMetadata(RATE_LIMIT_KEY, policy);

/**
 * Sensible classes, so most endpoints need no annotation at all.
 *
 * Writes are capped far below reads because a write costs a SERIALIZABLE
 * transaction and a gapless number, and because "how fast can one tenant create
 * invoices" is a business-abuse question rather than a capacity one.
 */
export const RATE_LIMITS = {
  /** Login, register, refresh, OTP. Counted per IP — the account is not known yet. */
  auth: { limit: 20, windowSeconds: 300, byIp: true } satisfies RateLimitPolicy,
  /** Anything that writes. */
  mutation: { limit: 120, windowSeconds: 60 } satisfies RateLimitPolicy,
  /** Reads. Generous: a dense screen makes several calls at once. */
  read: { limit: 600, windowSeconds: 60 } satisfies RateLimitPolicy,
} as const;

class RateLimitedError extends DomainError {
  constructor(retryAfterSeconds: number) {
    super(
      `Too many requests. Try again in ${retryAfterSeconds} second${retryAfterSeconds === 1 ? '' : 's'}.`,
      'Too many requests',
      429,
      PROBLEM_TYPES.rateLimited,
    );
  }
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(CACHE_PORT) private readonly cache: CachePort,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();

    const declared = this.reflector.getAllAndOverride<RateLimitPolicy>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const policy =
      declared ??
      (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)
        ? RATE_LIMITS.mutation
        : RATE_LIMITS.read);

    const principal = currentPrincipal();

    /**
     * Identity first, address second. Counting everyone behind one office NAT
     * as a single caller would throttle a whole firm because one person was
     * busy; counting by IP is right only where there is no identity yet.
     */
    const subject =
      policy.byIp || !principal
        ? `ip:${request.ip ?? 'unknown'}`
        : `user:${principal.userId}`;

    const namespace = {
      name: 'ratelimit',
      companyId: policy.byIp ? null : (principal?.companyId ?? null),
    };
    const bucket = `${subject}:${request.method}:${request.route?.path ?? request.path}`;

    const count = await this.cache.increment(namespace, bucket, policy.windowSeconds);
    const remaining = Math.max(0, policy.limit - count);

    // TR-5.7 — tell the caller where they stand, so a well-behaved client can
    // back off before being refused.
    response.setHeader('RateLimit-Limit', String(policy.limit));
    response.setHeader('RateLimit-Remaining', String(remaining));
    response.setHeader('RateLimit-Policy', `${policy.limit};w=${policy.windowSeconds}`);

    if (count > policy.limit) {
      response.setHeader('Retry-After', String(policy.windowSeconds));
      throw new RateLimitedError(policy.windowSeconds);
    }

    return true;
  }
}
