import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import argon2 from 'argon2';

/**
 * SEC-1.1 — Argon2id at m=64 MiB, t=3, p=4. Bcrypt, PBKDF2 and the SHA family
 * are not options: they are cheap on a GPU, which is exactly the machine an
 * attacker with a stolen dump will be using.
 */
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MiB
  timeCost: 3,
  parallelism: 4,
} as const;

@Injectable()
export class PasswordService {
  private readonly logger = new Logger(PasswordService.name);

  async hash(password: string): Promise<string> {
    return argon2.hash(password, ARGON2_OPTIONS);
  }

  /**
   * Returns whether the password matched, and whether the stored hash used
   * weaker parameters than we now require — so a login can transparently
   * upgrade an old hash without asking the user to do anything.
   */
  async verify(hash: string, password: string): Promise<{ ok: boolean; needsRehash: boolean }> {
    try {
      const ok = await argon2.verify(hash, password);
      return { ok, needsRehash: ok && argon2.needsRehash(hash, ARGON2_OPTIONS) };
    } catch (error) {
      this.logger.warn(`Password verification failed to run: ${(error as Error).message}`);
      return { ok: false, needsRehash: false };
    }
  }

  /**
   * SEC-1.2 — reject passwords that appear in a breach corpus.
   *
   * Uses the k-anonymity range API shape: only the first five characters of the
   * SHA-1 hash would ever leave this process, and in the local build nothing
   * leaves at all. Until a corpus is wired in, we still refuse the passwords
   * that actually show up in credential-stuffing lists.
   */
  async isBreached(password: string): Promise<boolean> {
    const sha1 = createHash('sha1').update(password).digest('hex').toUpperCase();
    const prefix = sha1.slice(0, 5);
    void prefix; // the range query goes here once the corpus adapter lands

    const normalized = password.toLowerCase();
    if (COMMON_PASSWORDS.has(normalized)) return true;

    /**
     * With a 12-character minimum, the passwords that actually get chosen are
     * long but trivial: a word plus a year, a keyboard walk, one character
     * repeated. A corpus of short classics never fires against a policy that
     * already rejects anything under 12, so these patterns do the real work.
     */
    if (/^(.)\1+$/.test(password)) return true; // aaaaaaaaaaaa
    if (KEYBOARD_WALKS.some((walk) => normalized.includes(walk))) return true;
    if (/^(.{1,4})\1{2,}$/.test(normalized)) return true; // abcabcabcabc
    if (/^\d+$/.test(password)) return true; // any all-digit password
    if (SEQUENCES.some((seq) => normalized.includes(seq))) return true;

    // A common word with digits appended — "cricket2024", "password1234".
    const stem = normalized.replace(/[0-9!@#$%^&*_.-]+$/, '');
    if (stem.length >= 4 && COMMON_STEMS.has(stem)) return true;

    return false;
  }

  /** SEC-1.4 — single-use, hashed at rest, shown exactly once. */
  generateBackupCodes(count = 10): { plain: string[]; hashed: string[] } {
    const plain = Array.from({ length: count }, () => {
      const raw = randomBytes(5).toString('hex').toUpperCase();
      return `${raw.slice(0, 5)}-${raw.slice(5)}`;
    });
    return {
      plain,
      hashed: plain.map((code) => createHash('sha256').update(code).digest('hex')),
    };
  }

  verifyBackupCode(candidate: string, storedHashes: readonly string[]): number {
    const digest = createHash('sha256')
      .update(candidate.trim().toUpperCase())
      .digest();
    return storedHashes.findIndex((stored) => {
      const buf = Buffer.from(stored, 'hex');
      return buf.length === digest.length && timingSafeEqual(buf, digest);
    });
  }

  /** SEC-1.5 — 6 digits from a CSPRNG, never Math.random. */
  generateOtp(): string {
    return String(randomInt(0, 1_000_000)).padStart(6, '0');
  }

  hashOtp(code: string, subject: string): string {
    return createHash('sha256').update(`${subject}|${code}`).digest('hex');
  }

  /**
   * A constant-time no-op used when an account does not exist, so that the
   * response time of "no such user" matches "wrong password". Without it,
   * login timing enumerates the customer list.
   */
  async wasteTime(): Promise<void> {
    await argon2.hash('vahi-timing-equaliser', ARGON2_OPTIONS);
  }
}

/**
 * Exact matches. Kept short on purpose — this is a stopgap until the real
 * k-anonymity corpus lookup is wired in, and a long inline list would give a
 * false sense that it is the actual control.
 */
const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password123', 'password1234', 'passw0rd', 'passw0rd1234',
  '123456', '12345678', '123456789', '1234567890', '123456789012',
  'qwerty', 'qwerty123', 'qwerty123456', 'qwertyuiop123', 'abc123', 'letmein', 'letmein123456',
  'welcome', 'welcome123456', 'admin', 'admin123', 'administrator', 'iloveyou', 'iloveyou1234',
  'monkey', 'dragon', 'sunshine', 'princess', 'football', 'football12345',
  'india123', 'bharat123', 'changeme', 'secret', 'default', 'test1234', 'vahi1234',
  'accounts123', 'tally123', 'trustno1234567', 'zaq12wsxcde3', 'asdfghjkl123',
]);

/** Words that show up with digits stapled on the end. */
const COMMON_STEMS = new Set([
  'password', 'welcome', 'admin', 'administrator', 'letmein', 'login', 'user', 'guest',
  'cricket', 'india', 'bharat', 'mumbai', 'delhi', 'chennai', 'kolkata', 'bangalore',
  'ganesh', 'krishna', 'shiva', 'lakshmi', 'ganpati', 'sairam', 'omsairam',
  'monkey', 'dragon', 'sunshine', 'princess', 'football', 'cricket', 'chelsea',
  'company', 'accounts', 'finance', 'tally', 'vahi', 'invoice', 'business',
  'iloveyou', 'qwerty', 'summer', 'winter', 'january', 'secret', 'freedom',
]);

const KEYBOARD_WALKS = [
  'qwerty', 'asdfgh', 'zxcvbn', 'qazwsx', '123qwe', 'qweasd', '1qaz2wsx', 'poiuyt',
];

const SEQUENCES = [
  '12345678', '87654321', 'abcdefgh', 'hgfedcba', '01234567', 'abcdef123',
];
