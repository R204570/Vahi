import { describe, expect, it } from 'vitest';
import { PasswordService } from './password.service.js';

/**
 * The point of these tests is that the breach check must be reachable.
 *
 * The password policy already rejects anything under 12 characters, so a corpus
 * of short classics like "qwerty" would never fire against a password that got
 * as far as this check — the control would look present and do nothing. Every
 * case below is 12 characters or longer for exactly that reason.
 */
const service = new PasswordService();

describe('breached and trivial passwords', () => {
  it('rejects long entries from the corpus', async () => {
    for (const password of [
      'password1234',
      'qwerty123456',
      'welcome123456',
      'administrator',
      'football12345',
    ]) {
      expect(await service.isBreached(password), password).toBe(true);
    }
  });

  it('rejects a single character repeated', async () => {
    expect(await service.isBreached('aaaaaaaaaaaa')).toBe(true);
    expect(await service.isBreached('............')).toBe(true);
  });

  it('rejects an all-digit password however long', async () => {
    expect(await service.isBreached('849302847561')).toBe(true);
    expect(await service.isBreached('1029384756473829')).toBe(true);
  });

  it('rejects keyboard walks and sequences', async () => {
    expect(await service.isBreached('qwertyqwerty')).toBe(true);
    expect(await service.isBreached('myqazwsxpass')).toBe(true);
    expect(await service.isBreached('abcdefghijkl')).toBe(true);
  });

  it('rejects a short repeated block', async () => {
    expect(await service.isBreached('abcabcabcabc')).toBe(true);
    expect(await service.isBreached('ab1ab1ab1ab1')).toBe(true);
  });

  it('rejects a common word with digits stapled on', async () => {
    expect(await service.isBreached('cricket2024!')).toBe(true);
    expect(await service.isBreached('mumbai123456')).toBe(true);
    expect(await service.isBreached('accounts2025')).toBe(true);
  });

  it('accepts a genuine passphrase', async () => {
    for (const password of [
      'correct horse battery staple',
      'ledger monsoon brass quill',
      'vT9#mqLd2!Xpz',
      'the seventh ledger of april',
    ]) {
      expect(await service.isBreached(password), password).toBe(false);
    }
  });
});

describe('hashing', () => {
  it('verifies a correct password and rejects a wrong one', async () => {
    const hash = await service.hash('correct horse battery staple');
    expect(hash.startsWith('$argon2id$')).toBe(true);

    const good = await service.verify(hash, 'correct horse battery staple');
    expect(good.ok).toBe(true);
    expect(good.needsRehash).toBe(false);

    const bad = await service.verify(hash, 'correct horse battery stapl');
    expect(bad.ok).toBe(false);
  });

  it('does not throw on a malformed stored hash', async () => {
    const result = await service.verify('not-a-hash', 'anything');
    expect(result.ok).toBe(false);
  });

  it('produces a different hash for the same password each time', async () => {
    const a = await service.hash('correct horse battery staple');
    const b = await service.hash('correct horse battery staple');
    expect(a).not.toBe(b); // salted
  });
});

describe('backup codes', () => {
  it('issues single-use codes that verify once', () => {
    const { plain, hashed } = service.generateBackupCodes(10);
    expect(plain).toHaveLength(10);
    expect(new Set(plain).size).toBe(10);

    const index = service.verifyBackupCode(plain[3]!, hashed);
    expect(index).toBe(3);

    expect(service.verifyBackupCode('AAAAA-BBBBB', hashed)).toBe(-1);
  });

  it('is case- and whitespace-tolerant, because people retype these', () => {
    const { plain, hashed } = service.generateBackupCodes(3);
    expect(service.verifyBackupCode(`  ${plain[0]!.toLowerCase()}  `, hashed)).toBe(0);
  });
});

describe('OTP', () => {
  it('generates six digits, zero-padded', () => {
    for (let i = 0; i < 200; i++) {
      const otp = service.generateOtp();
      expect(otp).toMatch(/^\d{6}$/);
    }
  });
});
