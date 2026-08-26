import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api.ts';

/**
 * Server state (Architecture §8.3).
 *
 * Every key is namespaced by the active company. That is not tidiness — it is
 * the fix for the worst bug this kind of app can have: switching company and
 * seeing the previous tenant's figures because a cache entry keyed only on
 * `['invoices']` survived the switch. Scoping the key makes the stale entry
 * unreachable rather than merely refreshed.
 */

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Financial figures go stale the moment someone else posts. Thirty
      // seconds is long enough to make navigation feel instant and short
      // enough that a number on screen is never meaningfully old.
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: true,
      retry: (failureCount, error) => {
        // Never retry something the server has decided about. A 403 retried
        // three times is three audit records of the same denial.
        if (error instanceof ApiError && error.status < 500) return false;
        return failureCount < 2;
      },
    },
    mutations: {
      // Mutations carry an Idempotency-Key, so an automatic retry would be
      // safe — but a failed post is a decision for the person, not for us.
      retry: false,
    },
  },
});

/**
 * Key factory. Features build keys through this rather than by hand, so the
 * company scoping cannot be forgotten on the one query that then leaks.
 */
export function keys(companyId: string | null) {
  const scope = ['company', companyId ?? 'none'] as const;

  return {
    scope,
    authContext: () => ['auth', 'context'] as const,
    capabilities: () => ['capabilities'] as const,

    companies: () => ['companies'] as const,
    company: (id: string) => ['companies', id] as const,

    parties: (filters?: Record<string, unknown>) =>
      [...scope, 'parties', filters ?? {}] as const,
    party: (id: string) => [...scope, 'parties', id] as const,
    partyStatement: (id: string) => [...scope, 'parties', id, 'statement'] as const,

    invoices: (filters?: Record<string, unknown>) =>
      [...scope, 'invoices', filters ?? {}] as const,
    invoice: (id: string) => [...scope, 'invoices', id] as const,

    dashboard: () => [...scope, 'dashboard'] as const,
  };
}

/**
 * Switching company invalidates everything tenant-scoped and leaves the rest —
 * the user, the company list and the capability manifest do not change because
 * you looked at a different set of books.
 */
export async function resetTenantCache(): Promise<void> {
  await queryClient.invalidateQueries({
    predicate: (query) => query.queryKey[0] === 'company',
  });
  queryClient.removeQueries({
    predicate: (query) => query.queryKey[0] === 'company',
  });
}

/** Signing out must leave nothing behind for the next person at this machine. */
export function clearAllCache(): void {
  queryClient.clear();
}
