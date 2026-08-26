import { Injectable } from '@nestjs/common';
import { cacheKey, type CacheNamespace, type CachePort } from '../ports/cache.port.js';

interface Entry {
  value: unknown;
  expiresAt: number;
}

/**
 * In-process cache for environments without Redis.
 *
 * Honest about what it is: a single-node cache. It is correct for rate limiting
 * and memoisation on one instance, and it is *not* correct across a horizontally
 * scaled deployment — two instances would each allow the full rate limit. That
 * is why production uses the Redis driver, and why this one refuses to be used
 * in production (see the config guard).
 */
@Injectable()
export class MemoryCacheAdapter implements CachePort {
  private readonly store = new Map<string, Entry>();
  private readonly maxEntries = 10_000;

  async get<T>(namespace: CacheNamespace, key: string): Promise<T | null> {
    const k = cacheKey(namespace, key);
    const entry = this.store.get(k);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(k);
      return null;
    }
    // Refresh recency for the LRU eviction below.
    this.store.delete(k);
    this.store.set(k, entry);
    return entry.value as T;
  }

  async set<T>(
    namespace: CacheNamespace,
    key: string,
    value: T,
    ttlSeconds: number,
  ): Promise<void> {
    this.evictIfNeeded();
    this.store.set(cacheKey(namespace, key), {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async delete(namespace: CacheNamespace, key: string): Promise<void> {
    this.store.delete(cacheKey(namespace, key));
  }

  async clearTenant(companyId: string): Promise<void> {
    const marker = `:${companyId}:`;
    for (const key of this.store.keys()) {
      if (key.includes(marker)) this.store.delete(key);
    }
  }

  async increment(
    namespace: CacheNamespace,
    key: string,
    windowSeconds: number,
  ): Promise<number> {
    const k = cacheKey(namespace, key);
    const now = Date.now();
    const entry = this.store.get(k);

    if (!entry || entry.expiresAt <= now) {
      this.store.set(k, { value: 1, expiresAt: now + windowSeconds * 1000 });
      return 1;
    }
    const next = (entry.value as number) + 1;
    // Keep the original expiry: a fixed window, not a sliding one that never resets.
    entry.value = next;
    return next;
  }

  private evictIfNeeded(): void {
    if (this.store.size < this.maxEntries) return;
    const now = Date.now();
    for (const [k, v] of this.store) {
      if (v.expiresAt <= now) this.store.delete(k);
    }
    // Still full: drop the least recently used tenth.
    if (this.store.size >= this.maxEntries) {
      const drop = Math.ceil(this.maxEntries / 10);
      let i = 0;
      for (const k of this.store.keys()) {
        if (i++ >= drop) break;
        this.store.delete(k);
      }
    }
  }
}
