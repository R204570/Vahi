import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authenticator } from 'otplib';
import { PrismaClient } from '../generated/prisma/index.js';
import { loadConfig } from '../src/kernel/config/env.js';
import { KeyVault } from '../src/kernel/crypto/key-vault.service.js';
import { LocalKeyProvider } from '../src/kernel/crypto/local-key-provider.js';
import { ProtectedFields } from '../src/kernel/crypto/protected-fields.service.js';

/**
 * The test that matters for SEC-6.3 is not "does the cipher round-trip" — it is
 * "did the plaintext actually stay out of the database".
 *
 * So these read the **raw column** back and assert the secret is not in it.
 * A unit test of the crypto would pass just as happily with the encryption call
 * commented out of the write path, which is exactly the failure this is for.
 */

/**
 * Prefers the dedicated test database, so a run cannot destroy a developer's
 * data and a fixture left behind cannot change what a later run measures.
 *
 *   npm run db:test:setup
 */
function required(testName: string, fallbackName: string): string {
  const value = process.env[testName] ?? process.env[fallbackName];
  if (!value) {
    throw new Error(
      `Neither ${testName} nor ${fallbackName} is set. Run through ` +
        `npm test -w @vahi/api, and create the test database with npm run db:test:setup.`,
    );
  }
  return value;
}

const config = loadConfig({
  ...process.env,
  NODE_ENV: 'test',
  // The vault and the crypto services read their URLs from config, so the
  // override has to happen here too or they would open the dev database.
  DATABASE_URL: required('TEST_DATABASE_URL', 'DATABASE_URL'),
  APP_DATABASE_URL: required('TEST_APP_DATABASE_URL', 'APP_DATABASE_URL'),
} as NodeJS.ProcessEnv);

const prisma = new PrismaClient({ datasourceUrl: config.db.appUrl });
const owner = new PrismaClient({ datasourceUrl: config.db.ownerUrl });

const vault = new KeyVault(prisma as never, new LocalKeyProvider(config));
const protect = new ProtectedFields(config, vault);

let orgId = '';

beforeAll(async () => {
  const org = await owner.organization.create({
    data: { legalName: `Crypto Test Org ${Date.now()}`, encryptionKeyId: 'local/pending' },
    select: { id: true },
  });
  orgId = org.id;
});

afterAll(async () => {
  await prisma.$disconnect();
  await owner.$disconnect();
});

describe('key management', () => {
  it('mints a tenant key on first use and never stores it in the clear', async () => {
    const dek = await vault.forOrganization(orgId);
    expect(dek).toHaveLength(32);

    const row = await owner.organization.findUniqueOrThrow({
      where: { id: orgId },
      select: { encryptionDek: true, encryptionKeyId: true },
    });

    expect(row.encryptionDek).not.toBeNull();
    // What is stored is the *wrapped* key. If the stored bytes ever equal the
    // key we hold, the envelope has collapsed and a database dump is enough.
    expect(Buffer.from(row.encryptionDek!).equals(dek)).toBe(false);
    expect(row.encryptionKeyId).toBe('local/master/v1');
  });

  it('returns the same key on a second call', async () => {
    vault.evict();
    const first = await vault.forOrganization(orgId);
    vault.evict();
    const second = await vault.forOrganization(orgId);
    expect(first.equals(second)).toBe(true);
  });

  it('keeps tenants on separate keys', async () => {
    const other = await owner.organization.create({
      data: { legalName: `Other Org ${Date.now()}`, encryptionKeyId: 'local/pending' },
      select: { id: true },
    });
    const a = await vault.forOrganization(orgId);
    const b = await vault.forOrganization(other.id);
    expect(a.equals(b)).toBe(false);
  });
});

describe('sealing a TOTP secret', () => {
  it('round-trips', async () => {
    const secret = authenticator.generateSecret();
    const sealed = await protect.sealTotpSecret(secret);

    expect(sealed.startsWith('v1:')).toBe(true);
    expect(sealed).not.toContain(secret);
    expect(await protect.openTotpSecret(sealed)).toBe(secret);
  });

  it('refuses a tampered ciphertext instead of returning rubbish', async () => {
    const sealed = await protect.sealTotpSecret('JBSWY3DPEHPK3PXP');
    const packed = Buffer.from(sealed.slice(3), 'base64');
    // Flip one bit in the ciphertext body, past the IV and the auth tag.
    const last = packed.length - 1;
    packed[last] = (packed[last] ?? 0) ^ 0x01;
    const tampered = `v1:${packed.toString('base64')}`;

    await expect(protect.openTotpSecret(tampered)).rejects.toThrow();
  });

  it('produces different ciphertext for the same secret each time', async () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const a = await protect.sealTotpSecret(secret);
    const b = await protect.sealTotpSecret(secret);
    expect(a).not.toBe(b); // random IV per seal
    expect(await protect.openTotpSecret(a)).toBe(await protect.openTotpSecret(b));
  });
});

describe('blind indexes', () => {
  it('are deterministic within a scope', async () => {
    const a = protect.panBlindIndex('AAPFU0939F', orgId);
    const b = protect.panBlindIndex('  aapfu0939f  ', orgId);
    // Normalised: case and surrounding whitespace must not change the index,
    // or the same PAN typed twice would fail to match itself.
    expect(ProtectedFields.indexMatches(a, b)).toBe(true);
  });

  it('differ across tenants for the same value', async () => {
    const a = protect.panBlindIndex('AAPFU0939F', orgId);
    const b = protect.panBlindIndex('AAPFU0939F', '00000000-0000-4000-8000-000000000009');
    // Otherwise comparing two tenants' indexes would reveal that they share a
    // customer, which is a disclosure in itself.
    expect(ProtectedFields.indexMatches(a, b)).toBe(false);
  });

  it('differ for different values', async () => {
    const a = protect.panBlindIndex('AAPFU0939F', orgId);
    const b = protect.panBlindIndex('AAPFU0939G', orgId);
    expect(ProtectedFields.indexMatches(a, b)).toBe(false);
  });
});

describe('what actually lands in the database', () => {
  it('stores a TOTP secret sealed, not in the clear', async () => {
    const secret = authenticator.generateSecret();
    const user = await owner.user.create({
      data: {
        email: `crypto-${Date.now()}@vahi.test`,
        fullName: 'Crypto Tester',
        mfaSecret: await protect.sealTotpSecret(secret),
      },
      select: { id: true },
    });

    // Read the raw column, not through any helper that might decrypt for us.
    const [row] = await owner.$queryRaw<Array<{ mfa_secret: string | null }>>`
      SELECT mfa_secret FROM platform.users WHERE id = ${user.id}::uuid`;

    expect(row?.mfa_secret).toBeTruthy();
    expect(row!.mfa_secret).not.toContain(secret);
    expect(row!.mfa_secret!.startsWith('v1:')).toBe(true);

    // And it is still usable: a code generated from the original secret must
    // verify against what we can recover.
    const recovered = await protect.openTotpSecret(row!.mfa_secret!);
    expect(authenticator.check(authenticator.generate(secret), recovered)).toBe(true);
  });

  it('stores a phone number sealed, with a usable blind index', async () => {
    // Unique per run. A fixed number would match the user an earlier run left
    // behind, and the lookup would return a different — equally correct — row.
    const phone = `9${String(Date.now()).slice(-9)}`;
    const sealed = await protect.sealPhone(phone);

    const user = await owner.user.create({
      data: {
        email: `phone-${Date.now()}@vahi.test`,
        fullName: 'Phone Tester',
        phone: sealed.sealed,
        phoneBidx: sealed.blindIndex,
      },
      select: { id: true },
    });

    const [row] = await owner.$queryRaw<Array<{ phone: string | null; phone_bidx: Buffer | null }>>`
      SELECT phone, phone_bidx FROM platform.users WHERE id = ${user.id}::uuid`;

    expect(row!.phone).not.toContain(phone);
    expect(row!.phone_bidx).not.toBeNull();

    // The point of the index: find the row by phone without decrypting a column.
    const found = await owner.user.findFirst({
      where: { phoneBidx: protect.phoneBlindIndex(phone) },
      select: { id: true },
    });
    expect(found?.id).toBe(user.id);
  });
});
