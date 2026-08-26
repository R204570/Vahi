/**
 * Cache, stated as a port. Redis in production; an in-process LRU locally.
 *
 * SEC-4.6 — every key is tenant-namespaced. The namespacing happens here rather
 * than at each call site, because "remember to prefix the key" is the kind of
 * rule that holds for eleven call sites and fails at the twelfth.
 */
export interface CachePort {
  get<T>(namespace: CacheNamespace, key: string): Promise<T | null>;
  set<T>(namespace: CacheNamespace, key: string, value: T, ttlSeconds: number): Promise<void>;
  delete(namespace: CacheNamespace, key: string): Promise<void>;
  /** Invalidate everything for one tenant — used when a company's context changes. */
  clearTenant(companyId: string): Promise<void>;
  /** Rate limiting (SEC-5.10, TR-5.7): returns the count after incrementing. */
  increment(namespace: CacheNamespace, key: string, windowSeconds: number): Promise<number>;
}

export interface CacheNamespace {
  readonly name: string;
  readonly companyId?: string | null;
}

export function cacheKey(namespace: CacheNamespace, key: string): string {
  return namespace.companyId
    ? `vahi:${namespace.name}:${namespace.companyId}:${key}`
    : `vahi:${namespace.name}:${key}`;
}

export const CACHE_PORT = Symbol('CACHE_PORT');
