import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AuthContext, CompanySummary } from '@vahi/contracts';
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { api, ApiError } from '../lib/api.ts';
import { clearAllCache, keys, resetTenantCache } from '../lib/query.ts';

/**
 * Who is signed in, which company they are looking at, and what they may do.
 *
 * Read-only to features (Architecture §8.3). A feature asks `can('invoice:post')`
 * and never reasons about roles — the server decides, and this is a copy of that
 * decision used to hide what the user cannot do. Hiding is a courtesy; the
 * server refusing is the control. A permission check here is never load-bearing.
 */

interface SessionValue {
  readonly status: 'loading' | 'authenticated' | 'anonymous';
  readonly context: AuthContext | null;
  readonly company: CompanySummary | null;
  /** Presence check for showing or hiding UI. Never the security boundary. */
  can(permission: string): boolean;
  switchCompany(companyId: string): Promise<void>;
  signOut(): Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { readonly children: ReactNode }) {
  const queryClient = useQueryClient();

  const { data, status, error } = useQuery({
    queryKey: keys(null).authContext(),
    queryFn: () => api.get<AuthContext>('/auth/context'),
    // A 401 here is the ordinary "not signed in" answer, not a failure worth
    // retrying or reporting.
    retry: false,
    staleTime: 60_000,
  });

  const anonymous = error instanceof ApiError && error.isUnauthenticated;

  const switchMutation = useMutation({
    mutationFn: (companyId: string) =>
      api.post<{ activeCompanyId: string }>('/companies/switch', { companyId }),
    onSuccess: async () => {
      // Order matters: drop the old tenant's cached figures before the new
      // context arrives, so nothing renders one company's numbers under
      // another company's name, even for a frame.
      await resetTenantCache();
      await queryClient.invalidateQueries({ queryKey: keys(null).authContext() });
    },
  });

  const signOutMutation = useMutation({
    mutationFn: () => api.post<void>('/auth/logout'),
    onSettled: () => {
      clearAllCache();
      // A hard navigation, not a router push: it guarantees every module-level
      // cache and in-flight request goes with it.
      window.location.assign('/sign-in');
    },
  });

  const permissions = useMemo(() => new Set(data?.permissions ?? []), [data?.permissions]);

  const can = useCallback(
    (permission: string) => permissions.has(permission),
    [permissions],
  );

  const company = useMemo(
    () => data?.companies.find((c) => c.id === data.activeCompanyId) ?? null,
    [data],
  );

  const value = useMemo<SessionValue>(
    () => ({
      status: anonymous ? 'anonymous' : status === 'pending' ? 'loading' : data ? 'authenticated' : 'anonymous',
      context: data ?? null,
      company,
      can,
      switchCompany: async (companyId) => {
        await switchMutation.mutateAsync(companyId);
      },
      signOut: async () => {
        await signOutMutation.mutateAsync();
      },
    }),
    [anonymous, status, data, company, can, switchMutation, signOutMutation],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) {
    throw new Error('useSession must be used inside <SessionProvider>.');
  }
  return value;
}

/** The active company id, for building query keys. */
export function useCompanyId(): string | null {
  return useSession().context?.activeCompanyId ?? null;
}

/** Scoped key factory, so a feature cannot forget the company namespace. */
export function useKeys() {
  return keys(useCompanyId());
}
