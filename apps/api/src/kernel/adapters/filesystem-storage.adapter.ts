import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/env.js';
import type { PutObjectInput, StoragePort, StoredObject } from '../ports/storage.port.js';

/**
 * Local-disk object storage, standing in for S3.
 *
 * The properties that matter for security are preserved rather than deferred:
 * keys are tenant-namespaced and random (SEC-4.5), reads are refused if the
 * caller's tenant does not match the key's prefix, paths are resolved and
 * checked so `..` cannot escape the root, and downloads go through a signed
 * expiring URL rather than a direct path (SEC-5.4).
 */
@Injectable()
export class FilesystemStorageAdapter implements StoragePort {
  private readonly root: string;
  private readonly signingKey: Buffer;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.root = path.resolve(config.storageRoot);
    this.signingKey = config.crypto.masterKey;
  }

  async put(input: PutObjectInput): Promise<StoredObject> {
    const body = Buffer.isBuffer(input.body)
      ? input.body
      : Buffer.concat(await collect(input.body));

    const sha256 = createHash('sha256').update(body).digest('hex');
    // Random, not sequential: one key reveals nothing about the next.
    const key = `${input.companyId}/${input.kind}/${randomBytes(16).toString('hex')}${path.extname(input.fileName)}`;
    const target = this.resolve(key, input.companyId);

    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, body);

    return { key, contentType: input.contentType, byteSize: body.byteLength, sha256 };
  }

  async get(key: string, companyId: string): Promise<Buffer> {
    return readFile(this.resolve(key, companyId));
  }

  async delete(key: string, companyId: string): Promise<void> {
    await rm(this.resolve(key, companyId), { force: true });
  }

  async exists(key: string, companyId: string): Promise<boolean> {
    try {
      await stat(this.resolve(key, companyId));
      return true;
    } catch {
      return false;
    }
  }

  /**
   * An HMAC over key + expiry. The API serves the bytes only when the signature
   * checks out and the deadline has not passed, so a leaked URL stops working.
   */
  async signedUrl(key: string, companyId: string, expiresInSeconds: number): Promise<string> {
    this.resolve(key, companyId); // throws if the key does not belong to this tenant
    const expires = Math.floor(Date.now() / 1000) + expiresInSeconds;
    const signature = this.sign(key, expires);
    const url = new URL('/api/v1/documents/download', this.config.publicUrl);
    url.searchParams.set('key', key);
    url.searchParams.set('expires', String(expires));
    url.searchParams.set('signature', signature);
    return url.toString();
  }

  verifySignature(key: string, expires: number, signature: string): boolean {
    if (!Number.isFinite(expires) || expires * 1000 < Date.now()) return false;
    const expected = this.sign(key, expires);
    return expected.length === signature.length && timingSafeEqualHex(expected, signature);
  }

  private sign(key: string, expires: number): string {
    return createHmac('sha256', this.signingKey).update(`${key}|${expires}`).digest('hex');
  }

  /**
   * Two guards in one place: the key must start with the caller's company id,
   * and the resolved absolute path must stay inside the storage root. The second
   * catches `../` traversal that survives the first.
   */
  private resolve(key: string, companyId: string): string {
    if (!key.startsWith(`${companyId}/`)) {
      throw new Error('Storage key does not belong to the requesting tenant');
    }
    const target = path.resolve(this.root, key);
    const bounded = path.resolve(this.root) + path.sep;
    if (!target.startsWith(bounded)) {
      throw new Error('Storage key escapes the storage root');
    }
    return target;
  }
}

async function collect(stream: NodeJS.ReadableStream): Promise<Buffer[]> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  }
  return chunks;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
