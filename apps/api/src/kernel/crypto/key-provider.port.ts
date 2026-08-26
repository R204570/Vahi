/**
 * The key hierarchy (Architecture §11.3) stated as a port.
 *
 * In production this is AWS KMS: the master key never leaves the HSM, and we
 * only ever hold a wrapped DEK. Locally it is a file-backed vault using the
 * same envelope shape, so the code above this line is identical either way —
 * which is the point of TR-2.2 and the reason a local run needs no AWS account.
 */
export interface WrappedKey {
  /** The DEK, encrypted under the master key. */
  readonly ciphertext: Buffer;
  /** Which master key wrapped it, so rotation can re-wrap without downtime. */
  readonly keyId: string;
}

export interface KeyProvider {
  /** Mint a fresh data-encryption key for a tenant and return it wrapped. */
  generateDataKey(context: KeyContext): Promise<{ plaintext: Buffer; wrapped: WrappedKey }>;
  /** Unwrap a stored DEK. The encryption context must match the one used to wrap. */
  unwrapDataKey(wrapped: WrappedKey, context: KeyContext): Promise<Buffer>;
  /** SEC-6.5 — re-wrap under the current master key, online. */
  rewrap(wrapped: WrappedKey, context: KeyContext): Promise<WrappedKey>;
  readonly currentKeyId: string;
}

/**
 * Additional authenticated data. Binding the tenant id into the wrap means a
 * DEK stolen from one tenant's row cannot be unwrapped in another tenant's
 * context, even by our own code.
 */
export interface KeyContext {
  readonly organizationId: string;
  readonly purpose: 'field' | 'document' | 'backup';
}

export const KEY_PROVIDER = Symbol('KEY_PROVIDER');
