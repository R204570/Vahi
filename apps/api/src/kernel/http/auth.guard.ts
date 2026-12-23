import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import type { PermissionId } from '@vahi/contracts';
import type { Request } from 'express';
import { ForbiddenError, UnauthenticatedError } from '../errors/domain-error.js';
import { AUTHZ_PORT, type AuthzPort } from '../ports/authz.port.js';
import { currentContext } from './request-context.js';

/**
 * One guard, doing authentication and authorisation in that order.
 *
 * TR-5.10 — every endpoint declares the permission it needs, and an endpoint
 * without a declaration fails a CI check. `@Public()` is the explicit opt-out,
 * so "I forgot" and "this is deliberately open" are distinguishable in review.
 */

export const PERMISSION_KEY = 'vahi:permission';
export const PUBLIC_KEY = 'vahi:public';

/** `@RequirePermission('invoice:post')` */
export const RequirePermission = (...permissions: PermissionId[]) =>
  SetMetadata(PERMISSION_KEY, permissions);

/** Deliberately unauthenticated: login, health, the marketing-facing endpoints. */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

export interface AccessTokenClaims {
  sub: string;
  org: string;
  company: string | null;
  sid: string;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    @Inject(AUTHZ_PORT) private readonly authz: AuthzPort,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const handler = context.getHandler();
    const controller = context.getClass();

    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [handler, controller]);
    const request = context.switchToHttp().getRequest<Request>();

    const token = this.extractToken(request);
    if (isPublic && !token) return true;

    if (!token) {
      throw new UnauthenticatedError();
    }

    // On a public route a credential that no longer works means "nobody", not
    // "refused". Otherwise the cookie of an ended session blocks the one request
    // that would replace it: signing in, right after a password reset.
    let claims: AccessTokenClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessTokenClaims>(token);
    } catch {
      if (isPublic) return true;
      // Expired and forged are the same answer to the caller; the log knows more.
      throw new UnauthenticatedError('Your session has expired. Please sign in again.');
    }

    const principal = await this.authz.resolvePrincipal({
      userId: claims.sub,
      organizationId: claims.org,
      companyId: claims.company,
      sessionId: claims.sid,
    });

    if (!principal) {
      if (isPublic) return true;
      // The session was revoked, the membership removed, or the practice
      // authorisation withdrawn since the token was minted (SEC-2.8).
      throw new UnauthenticatedError('That session is no longer valid.');
    }

    const ctx = currentContext();
    if (ctx) ctx.principal = principal;
    (request as Request & { principal?: unknown }).principal = principal;

    if (isPublic) return true;

    const required = this.reflector.getAllAndOverride<PermissionId[]>(PERMISSION_KEY, [
      handler,
      controller,
    ]);

    if (!required || required.length === 0) {
      // Failing closed on a missing declaration is the whole point of TR-5.10:
      // an endpoint nobody classified is not an endpoint everybody may call.
      await this.authz.recordDenial({
        principal,
        permission: '(undeclared)',
        reason: 'The endpoint declares no required permission',
        path: request.path,
      });
      throw new ForbiddenError('This endpoint is not available.');
    }

    const granted = required.some((p) =>
      this.authz.canInScope(principal, p, { companyId: principal.companyId }),
    );

    if (!granted) {
      await this.authz.recordDenial({
        principal,
        permission: required.join(' | '),
        reason: 'Principal does not hold the required permission',
        path: request.path,
      });
      throw new ForbiddenError();
    }

    return true;
  }

  /**
   * SEC-3.7 — tokens never live in localStorage or a URL. The access token
   * arrives in an HttpOnly cookie for the browser, or as a bearer token for API
   * clients holding a scoped key.
   */
  private extractToken(request: Request): string | null {
    const header = request.header('authorization');
    if (header?.startsWith('Bearer ')) return header.slice(7);

    const cookies = (request as Request & { cookies?: Record<string, string> }).cookies;
    return cookies?.[ACCESS_COOKIE] ?? cookies?.[`__Host-${ACCESS_COOKIE}`] ?? null;
  }
}

export const ACCESS_COOKIE = 'vahi_at';
export const REFRESH_COOKIE = 'vahi_rt';
export const CSRF_COOKIE = 'vahi_csrf';
