import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/env.js';
import { KeyVault } from './key-vault.service.js';

/**
 * The one way to put a protected field into the database, and the one way to
 * get it back (SEC-6.3, database.md §13).
 *
 * The methods are named after the *field*, not after the operation —
 * `sealTotpSecret`, not `encrypt(value, key)`. That is deliberate. A generic
 * `encrypt()` invites a call site to pass the wrong key scope or to skip the
 * blind index; naming the field means the correct key and the correct index
 * come along with it and there is nothing left to get wrong.
 *
 * What is protected, and why:
 *   users.mfa_secret  — a plaintext TOTP secret makes the second factor
 *                       decorative the moment anyone reads the table
 *   users.phone       — account-recovery vector, and DPDP personal data
 *   companies.pan     — statutory identifier, DPDP personal data
 *   parties.pan       — same, and a fraud vector in bulk
 *
 * Range and prefix search on these is deliberately not offered. Exact match
 * goes through a blind index; anything else would leak ordering.
 */

/** `v1:<base64 iv||tag||ciphertext>` — versioned so rotation has somewhere to go. */
export type Sealed = string;

/**
 * Blind indexes leave this service as `Uint8Array`, not `Buffer`.
 *
 * Prisma's `Bytes` maps to `Uint8Array<ArrayBuffer>`; Node's `Buffer` is
 * `Uint8Array<ArrayBufferLike>`, which is the same thing at runtime and a
 * different thing to the compiler. Converting once, here, keeps
 * `new Uint8Array(...)` out of every call site that stores one.
 */
export type BlindIndex = Uint8Array<ArrayBuffer>;

const VERSION = 'v1';

@Injectable()
export class ProtectedFields {
  private readonly blindIndexKey: Buffer;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly vault: KeyVault,
  ) {
    this.blindIndexKey = config.crypto.blindIndexKey;
  }

  // --- user secrets (platform-keyed) ---------------------------------------

  async sealTotpSecret(secret: string): Promise<Sealed> {
    return this.seal(secret, await this.vault.forPlatform('user_secrets'));
  }

  async openTotpSecret(sealed: Sealed): Promise<string> {
    return this.open(sealed, await this.vault.forPlatform('user_secrets'));
  }

  async sealPhone(phone: string): Promise<{ sealed: Sealed; blindIndex: BlindIndex }> {
    return {
      sealed: await this.seal(phone, await this.vault.forPlatform('user_secrets')),
      blindIndex: this.blindIndex(phone, 'platform'),
    };
  }

  async openPhone(sealed: Sealed): Promise<string> {
    return this.open(sealed, await this.vault.forPlatform('user_secrets'));
  }

  /** Lookup by phone without decrypting a column in a scan (SEC-6.4). */
  phoneBlindIndex(phone: string): BlindIndex {
    return this.blindIndex(phone, 'platform');
  }

  // --- tenant data (organization-keyed) ------------------------------------

  async sealPan(
    pan: string,
    organizationId: string,
  ): Promise<{ sealed: Sealed; blindIndex: BlindIndex }> {
    return {
      sealed: await this.seal(pan, await this.vault.forOrganization(organizationId)),
      blindIndex: this.blindIndex(pan, organizationId),
    };
  }

  async openPan(sealed: Sealed, organizationId: string): Promise<string> {
    return this.open(sealed, await this.vault.forOrganization(organizationId));
  }

  panBlindIndex(pan: string, organizationId: string): BlindIndex {
    return this.blindIndex(pan, organizationId);
  }

  /** Portal and bank credentials — the highest-value target in the database. */
  async sealCredentials(value: string, organizationId: string): Promise<Sealed> {
    return this.seal(value, await this.vault.forOrganization(organizationId));
  }

  async openCredentials(sealed: Sealed, organizationId: string): Promise<string> {
    return this.open(sealed, await this.vault.forOrganization(organizationId));
  }

  // --- presentation --------------------------------------------------------

  /**
   * SEC-6.7 — masked by default in the UI; unmasking is an explicit, logged
   * action. A PAN shows only its last four, which is enough for a human to
   * confirm they are looking at the right record.
   */
  static mask(value: string, visible = 4): string {
    if (value.length <= visible) return '•'.repeat(Math.max(value.length, 4));
    return `•••• ${value.slice(-visible)}`;
  }

  // --- primitives ----------------------------------------------------------

  private async seal(plaintext: string, dek: Buffer): Promise<Sealed> {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', dek, iv);
    const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return `${VERSION}:${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')}`;
  }

  private async open(sealed: Sealed, dek: Buffer): Promise<string> {
    const separator = sealed.indexOf(':');
    const version = sealed.slice(0, separator);
    const payload = sealed.slice(separator + 1);

    if (version !== VERSION || !payload) {
      throw new Error(`Unsupported protected-field version "${version}"`);
    }

    const packed = Buffer.from(payload, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', dek, packed.subarray(0, 12));
    // GCM authenticates: a tampered ciphertext throws rather than returning
    // plausible rubbish, which is the property that makes this safe to store
    // next to data an attacker may be able to write.
    decipher.setAuthTag(packed.subarray(12, 28));
    return Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString('utf8');
  }

  /**
   * HMAC-SHA256 over the normalised value, salted per scope.
   *
   * Deterministic, so exact-match lookup works; keyed, so it cannot be reversed
   * by rainbow table; scoped, so the same PAN in two tenants produces two
   * different indexes and comparing them reveals nothing about whether the two
   * tenants share a customer.
   */
  private blindIndex(value: string, scope: string): BlindIndex {
    const normalized = value.trim().toUpperCase().replace(/\s+/g, '');
    const digest = createHmac('sha256', this.blindIndexKey)
      .update(`${scope}|${normalized}`)
      .digest();
    return new Uint8Array(digest);
  }

  static indexMatches(a: Uint8Array, b: Uint8Array): boolean {
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
