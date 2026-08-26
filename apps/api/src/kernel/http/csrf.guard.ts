import { type CanActivate, type ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ForbiddenError } from '../errors/domain-error.js';
import { ACCESS_COOKIE, CSRF_COOKIE } from './auth.guard.js';

/**
 * SEC-3.5 — double-submit CSRF, on cookie-authenticated mutations only.
 *
 * The distinction matters. A browser attaches cookies to a cross-site form post
 * automatically, which is the whole attack; it does not attach an
 * `Authorization` header. So a request authenticated by a bearer token is not
 * forgeable this way and does not need the check, while a request
 * authenticated by our session cookie does.
 *
 * `SameSite=Lax` on the session cookie already blocks the common case. This is
 * the second layer, for the cases Lax does not cover — a top-level POST from a
 * form on another origin, and browsers that treat Lax loosely.
 */

export const CSRF_EXEMPT_KEY = 'vahi:csrf-exempt';

/**
 * Login and refresh are exempt: they establish the session rather than acting
 * on one, so there is no authority for an attacker to ride. Forging a login for
 * someone gains nothing — the response cookies land in their browser, not yours.
 */
export const CsrfExempt = () => SetMetadata(CSRF_EXEMPT_KEY, true);

const CSRF_HEADER = 'x-csrf-token';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();

    if (SAFE_METHODS.has(request.method)) return true;

    const exempt = this.reflector.getAllAndOverride<boolean>(CSRF_EXEMPT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (exempt) return true;

    // A bearer token is not sent automatically by a browser, so this request
    // could not have been forged by another origin.
    if (request.header('authorization')?.startsWith('Bearer ')) return true;

    const cookies = (request as Request & { cookies?: Record<string, string> }).cookies ?? {};
    const sessionCookie = cookies[ACCESS_COOKIE] ?? cookies[`__Host-${ACCESS_COOKIE}`];

    // No session cookie means no ambient authority to abuse.
    if (!sessionCookie) return true;

    const cookieToken = cookies[CSRF_COOKIE] ?? cookies[`__Host-${CSRF_COOKIE}`];
    const headerToken = request.header(CSRF_HEADER);

    if (!cookieToken || !headerToken || !timingSafeStringEqual(cookieToken, headerToken)) {
      // Deliberately vague to the caller. The browser console will show the
      // missing header; an attacker learns nothing about why it failed.
      throw new ForbiddenError('That request could not be verified. Please reload and try again.');
    }

    return true;
  }
}

/** Constant-time, so a wrong token cannot be discovered a character at a time. */
function timingSafeStringEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
