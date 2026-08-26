import type { Readable } from 'node:stream';

/**
 * Object storage, stated as a port. S3 in `ap-south-1` in production; the local
 * filesystem here.
 *
 * SEC-4.5 — keys are namespaced by tenant and carry no guessable sequential
 * identifier, so knowing one document's key tells an attacker nothing about the
 * next. The key construction lives here so that property is structural.
 */
export interface StoredObject {
  readonly key: string;
  readonly contentType: string;
  readonly byteSize: number;
  readonly sha256: string;
}

export interface PutObjectInput {
  readonly companyId: string;
  /** Logical bucket within the tenant: 'documents' | 'exports' | 'imports' | 'invoices'. */
  readonly kind: string;
  readonly fileName: string;
  readonly contentType: string;
  readonly body: Buffer | Readable;
}

export interface StoragePort {
  put(input: PutObjectInput): Promise<StoredObject>;
  get(key: string, companyId: string): Promise<Buffer>;
  delete(key: string, companyId: string): Promise<void>;
  /** SEC-5.4 — files are served only through a signed, expiring URL, never directly. */
  signedUrl(key: string, companyId: string, expiresInSeconds: number): Promise<string>;
  exists(key: string, companyId: string): Promise<boolean>;
}

export const STORAGE_PORT = Symbol('STORAGE_PORT');

/** Magic-byte signatures. Extension checks alone are trivially bypassed (SEC-5.4). */
export const MAGIC_BYTES: ReadonlyArray<{ mime: string; bytes: readonly number[]; offset: number }> = [
  { mime: 'application/pdf', bytes: [0x25, 0x50, 0x44, 0x46], offset: 0 },
  { mime: 'image/png', bytes: [0x89, 0x50, 0x4e, 0x47], offset: 0 },
  { mime: 'image/jpeg', bytes: [0xff, 0xd8, 0xff], offset: 0 },
  { mime: 'application/zip', bytes: [0x50, 0x4b, 0x03, 0x04], offset: 0 },
];

export function sniffContentType(buffer: Buffer): string | null {
  for (const sig of MAGIC_BYTES) {
    const slice = buffer.subarray(sig.offset, sig.offset + sig.bytes.length);
    if (slice.length === sig.bytes.length && sig.bytes.every((b, i) => slice[i] === b)) {
      return sig.mime;
    }
  }
  return null;
}
