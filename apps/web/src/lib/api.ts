import type { Problem } from '@vahi/contracts';

/**
 * The one way the browser talks to the API.
 *
 * Everything the server now enforces has a counterpart here, because a client
 * that does not hold up its half turns every guard into a 403 the user cannot
 * act on:
 *
 *   - the session lives in an HttpOnly cookie, so `credentials: 'include'` and
 *     never a token in localStorage (SEC-3.7)
 *   - the CSRF token is read from its readable cookie and echoed in a header
 *     (SEC-3.5) — a browser attaches the session cookie by itself, and the fact
 *     that another origin cannot read this one is the whole defence
 *   - mutations carry an `Idempotency-Key`, so a retry after a timeout returns
 *     the original invoice instead of posting a second one (TR-5.3)
 *   - a 401 refreshes once and replays, so a fifteen-minute access token does
 *     not throw the user back to the sign-in screen mid-invoice
 */

const BASE = '/api/v1';

export class ApiError extends Error {
  constructor(
    readonly problem: Problem,
    readonly status: number,
  ) {
    super(problem.detail ?? problem.title);
    this.name = 'ApiError';
  }

  /** Field-level messages, ready to hand to react-hook-form. */
  get fieldErrors(): Record<string, string[]> {
    return this.problem.errors ?? {};
  }

  get isUnauthenticated(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }
}

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function csrfToken(): string | null {
  // `__Host-` prefixed in production, bare over http in development — the
  // prefix requires Secure, which browsers only honour over TLS.
  return readCookie('vahi_csrf') ?? readCookie('__Host-vahi_csrf');
}

interface RequestOptions {
  readonly method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  readonly body?: unknown;
  readonly query?: Record<string, string | number | boolean | undefined | null>;
  /**
   * Supply to make a mutation replay-safe. Generated automatically for
   * mutations when omitted, which is the behaviour you want by default: the
   * dangerous case is a retry that posts twice, not one that is refused.
   */
  readonly idempotencyKey?: string;
  readonly signal?: AbortSignal;
}

let refreshInFlight: Promise<boolean> | null = null;

/**
 * Refresh, at most once at a time. Six queries failing together on an expired
 * token must produce one refresh, not six racing rotations — and since refresh
 * tokens rotate on use, six would revoke the family and sign the user out.
 */
async function refreshSession(): Promise<boolean> {
  refreshInFlight ??= (async () => {
    try {
      const response = await fetch(`${BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: csrfHeaders(),
      });
      return response.ok;
    } catch {
      return false;
    } finally {
      // Cleared on the next tick so callers awaiting this promise all see the
      // same result before a new refresh can begin.
      queueMicrotask(() => {
        refreshInFlight = null;
      });
    }
  })();

  return refreshInFlight;
}

function csrfHeaders(): Record<string, string> {
  const token = csrfToken();
  return token ? { 'X-CSRF-Token': token } : {};
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, query, idempotencyKey, signal } = options;

  const url = new URL(`${BASE}${path}`, window.location.origin);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }

  const isMutation = method !== 'GET';

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...csrfHeaders(),
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (isMutation) {
    headers['Idempotency-Key'] = idempotencyKey ?? crypto.randomUUID();
  }

  const send = () =>
    fetch(url.toString(), {
      method,
      credentials: 'include',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });

  let response = await send();

  // One refresh, one replay. The replayed mutation carries the same
  // Idempotency-Key, so if the first attempt did reach the server before the
  // token expired, the retry returns that result rather than repeating it.
  if (response.status === 401 && !path.startsWith('/auth/')) {
    if (await refreshSession()) {
      response = await send();
    }
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  const payload: unknown = text ? safeParse(text) : null;

  if (!response.ok) {
    throw new ApiError(
      isProblem(payload)
        ? payload
        : {
            type: 'about:blank',
            title: 'Something went wrong',
            status: response.status,
            detail: response.statusText,
          },
      response.status,
    );
  }

  return payload as T;
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function isProblem(value: unknown): value is Problem {
  return (
    typeof value === 'object' &&
    value !== null &&
    'title' in value &&
    'status' in value
  );
}

export const api = {
  get: <T>(path: string, query?: RequestOptions['query'], signal?: AbortSignal) =>
    request<T>(path, { method: 'GET', query, signal }),

  post: <T>(path: string, body?: unknown, idempotencyKey?: string) =>
    request<T>(path, { method: 'POST', body, idempotencyKey }),

  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),

  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};
