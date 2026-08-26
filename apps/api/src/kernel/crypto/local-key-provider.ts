import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/env.js';
import type { KeyContext, KeyProvider, WrappedKey } from './key-provider.port.js';

/**
 * The local stand-in for KMS. It performs the same envelope operation — AES-256-GCM
 * with the encryption context as additional authenticated data — using a master
 * key from the environment instead of an HSM.
 *
 * The difference from production is where the master key lives, not what the
 * cryptography does. That keeps the local path honest: if envelope handling is
 * wrong, it is wrong here too, and the tests catch it.
 */
@Injectable()
export class LocalKeyProvider implements KeyProvider {
  readonly currentKeyId = 'local/master/v1';
  private readonly masterKey: Buffer;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.masterKey = config.crypto.masterKey;
  }

  async generateDataKey(context: KeyContext): Promise<{ plaintext: Buffer; wrapped: WrappedKey }> {
    const plaintext = randomBytes(32);
    return { plaintext, wrapped: this.wrap(plaintext, context) };
  }

  async unwrapDataKey(wrapped: WrappedKey, context: KeyContext): Promise<Buffer> {
    const iv = wrapped.ciphertext.subarray(0, 12);
    const tag = wrapped.ciphertext.subarray(12, 28);
    const body = wrapped.ciphertext.subarray(28);

    const decipher = createDecipheriv('aes-256-gcm', this.masterKey, iv);
    decipher.setAAD(this.aad(context));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]);
  }

  async rewrap(wrapped: WrappedKey, context: KeyContext): Promise<WrappedKey> {
    const plaintext = await this.unwrapDataKey(wrapped, context);
    return this.wrap(plaintext, context);
  }

  private wrap(plaintext: Buffer, context: KeyContext): WrappedKey {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.masterKey, iv);
    cipher.setAAD(this.aad(context));
    const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return {
      ciphertext: Buffer.concat([iv, cipher.getAuthTag(), body]),
      keyId: this.currentKeyId,
    };
  }

  private aad(context: KeyContext): Buffer {
    return Buffer.from(`${context.organizationId}:${context.purpose}`, 'utf8');
  }
}
