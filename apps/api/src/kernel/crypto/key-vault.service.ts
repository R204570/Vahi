import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../db/prisma.service.js';
import { KEY_PROVIDER, type KeyProvider } from './key-provider.port.js';

/**
 * Resolves the data-encryption key for a scope, minting one on first use.
 *
 * Two scopes, because the data has two owners:
 *
 * - **Tenant** — company PANs, party PANs, portal and bank credentials. Keyed
 *   per organization, so one tenant's key cannot open another's rows even if a
 *   query escapes its scope.
 * - **Platform** — a user's TOTP secret and phone number. A user can belong to
 *   a practice *and* a business, so "which tenant key encrypts their second
 *   factor" has no correct answer. Their secrets are platform data.
 *
 * Unwrapped keys live in this process's memory and nowhere else. They are never
 * logged, never serialised, and never written back.
 */
@Injectable()
export class KeyVault {
  private readonly logger = new Logger(KeyVault.name);
  private readonly cache = new Map<string, Buffer>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(KEY_PROVIDER) private readonly keys: KeyProvider,
  ) {}

  /** The DEK for one tenant's data. */
  async forOrganization(organizationId: string): Promise<Buffer> {
    const cacheKey = `org:${organizationId}`;
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const org = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { encryptionDek: true, encryptionKeyId: true },
    });

    const context = { organizationId, purpose: 'field' as const };

    if (org.encryptionDek) {
      const plaintext = await this.keys.unwrapDataKey(
        { ciphertext: Buffer.from(org.encryptionDek), keyId: org.encryptionKeyId },
        context,
      );
      this.cache.set(cacheKey, plaintext);
      return plaintext;
    }

    // First use. Mint, wrap, store — the plaintext key never touches the row.
    const { plaintext, wrapped } = await this.keys.generateDataKey(context);
    await this.prisma.organization.update({
      where: { id: organizationId },
      // `new Uint8Array(...)` because Prisma's Bytes maps to Uint8Array<ArrayBuffer>
      // while Node's Buffer is Uint8Array<ArrayBufferLike> — assignable at runtime,
      // not at the type level.
      data: { encryptionDek: new Uint8Array(wrapped.ciphertext), encryptionKeyId: wrapped.keyId },
    });

    this.logger.log(`Minted a data-encryption key for organization ${organizationId}`);
    this.cache.set(cacheKey, plaintext);
    return plaintext;
  }

  /** The DEK for user secrets, which belong to no tenant. */
  async forPlatform(purpose: 'user_secrets' | 'system' = 'user_secrets'): Promise<Buffer> {
    const cacheKey = `platform:${purpose}`;
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const context = { organizationId: `platform:${purpose}`, purpose: 'field' as const };

    const existing = await this.prisma.platformKey.findUnique({
      where: { purpose },
      select: { wrappedDek: true, keyId: true },
    });

    if (existing) {
      const plaintext = await this.keys.unwrapDataKey(
        { ciphertext: Buffer.from(existing.wrappedDek), keyId: existing.keyId },
        context,
      );
      this.cache.set(cacheKey, plaintext);
      return plaintext;
    }

    const { plaintext, wrapped } = await this.keys.generateDataKey(context);
    await this.prisma.platformKey.upsert({
      where: { purpose },
      create: { purpose, wrappedDek: new Uint8Array(wrapped.ciphertext), keyId: wrapped.keyId },
      update: {},
    });

    // Two workers can race to mint the first platform key. The upsert means one
    // wins; re-read so both end up holding the key that was actually stored,
    // rather than one of them encrypting under a key nobody kept.
    const stored = await this.prisma.platformKey.findUniqueOrThrow({
      where: { purpose },
      select: { wrappedDek: true, keyId: true },
    });
    const settled = Buffer.from(stored.wrappedDek).equals(wrapped.ciphertext)
      ? plaintext
      : await this.keys.unwrapDataKey(
          { ciphertext: Buffer.from(stored.wrappedDek), keyId: stored.keyId },
          context,
        );

    this.logger.log(`Platform key "${purpose}" is ready`);
    this.cache.set(cacheKey, settled);
    return settled;
  }

  /** Drops cached keys — used after a rotation, and by tests. */
  evict(scope?: string): void {
    if (scope) this.cache.delete(scope);
    else this.cache.clear();
  }
}
