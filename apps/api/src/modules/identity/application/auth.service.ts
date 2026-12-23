import { createHash, randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { LoginInput, LoginOutcome, RegisterInput } from '@vahi/contracts';
import { authenticator } from 'otplib';
import { PrismaService } from '../../../kernel/db/prisma.service.js';
import { TenantDb } from '../../../kernel/db/tenant-db.service.js';
import { PasswordService } from '../../../kernel/crypto/password.service.js';
import { ProtectedFields } from '../../../kernel/crypto/protected-fields.service.js';
import {
  ConflictError,
  UnauthenticatedError,
  ValidationError,
} from '../../../kernel/errors/domain-error.js';
import { SessionService, type DeviceInfo, type IssuedSession } from './session.service.js';

export interface LoginResult {
  outcome: LoginOutcome;
  session?: IssuedSession;
  userId?: string;
  retryAfterSeconds?: number;
}

/**
 * Registration, sign-in and the second factor.
 *
 * The shape of this file is dictated by one idea: an attacker learns nothing
 * from a failed attempt. Unknown email and wrong password take the same time
 * and give the same message; lockout is progressive; and the account is never
 * confirmed or denied to exist.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  /** SEC-1.6 — progressive throttling, not a cliff. */
  private readonly lockoutThreshold = 5;
  private readonly maxLockoutMinutes = 30;

  constructor(
    private readonly prisma: PrismaService,
    private readonly db: TenantDb,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly protect: ProtectedFields,
  ) {}

  async register(input: RegisterInput, device: DeviceInfo): Promise<IssuedSession> {
    if (await this.passwords.isBreached(input.password)) {
      throw new ValidationError('Please choose a different password.', {
        password: [
          'That password appears in a known breach corpus. Pick something else — ' +
            'length matters more than symbols.',
        ],
      });
    }

    const existing = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    if (existing) {
      // Registration is one of the few places where we cannot avoid revealing
      // that an address is taken — the user has to be told something actionable.
      throw new ConflictError(
        'An account already exists for that email address. Try signing in instead.',
      );
    }

    const passwordHash = await this.passwords.hash(input.password);
    const phone = input.phone ? await this.protect.sealPhone(input.phone) : null;

    const { user, organizationId } = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: input.email,
          fullName: input.fullName,
          passwordHash,
          passwordChangedAt: new Date(),
          // Sealed, with a blind index so "find the user with this number"
          // still works without decrypting a column in a scan (SEC-6.4).
          ...(phone ? { phone: phone.sealed, phoneBidx: phone.blindIndex } : {}),
        },
        select: { id: true },
      });

      const org = await tx.organization.create({
        data: {
          legalName: input.organizationName,
          kind: input.organizationKind,
          // The per-tenant DEK reference. The local provider mints one lazily.
          encryptionKeyId: `local/${randomUUID()}`,
          createdBy: created.id,
          updatedBy: created.id,
        },
        select: { id: true },
      });

      const membership = await tx.membership.create({
        data: { userId: created.id, organizationId: org.id, status: 'active' },
        select: { id: true },
      });

      // The first user of an organization is its Owner, by construction.
      const ownerRole = await tx.role.upsert({
        where: { organizationId_key: { organizationId: org.id, key: 'owner' } },
        create: {
          organizationId: org.id,
          key: 'owner',
          name: 'Owner',
          description: 'Full control, including billing and user management.',
          isSystem: true,
        },
        update: {},
        select: { id: true },
      });

      await tx.roleAssignment.create({
        data: {
          membershipId: membership.id,
          roleId: ownerRole.id,
          grantedById: created.id,
        },
      });

      return { user: created, organizationId: org.id };
    });

    this.logger.log(`Registered ${input.email} and provisioned an organization`);

    return this.sessions.issue({
      userId: user.id,
      organizationId,
      companyId: null,
      device,
    });
  }

  async login(input: LoginInput, device: DeviceInfo): Promise<LoginResult> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: {
        id: true,
        passwordHash: true,
        mfaEnabled: true,
        mfaSecret: true,
        failedAttempts: true,
        lockedUntil: true,
      },
    });

    if (!user || !user.passwordHash) {
      // Spend the same time as a real verification so response timing does not
      // enumerate which addresses have accounts.
      await this.passwords.wasteTime();
      throw new UnauthenticatedError('That email or password is not right.');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const seconds = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 1000);
      return { outcome: 'locked', retryAfterSeconds: seconds };
    }

    const { ok, needsRehash } = await this.passwords.verify(user.passwordHash, input.password);

    if (!ok) {
      await this.recordFailure(user.id, user.failedAttempts);
      throw new UnauthenticatedError('That email or password is not right.');
    }

    if (user.mfaEnabled) {
      if (!input.totp && !input.backupCode) {
        return { outcome: 'mfa_required', userId: user.id };
      }
      const verified = await this.verifySecondFactor(user.id, user.mfaSecret, input);
      if (!verified) {
        await this.recordFailure(user.id, user.failedAttempts);
        throw new UnauthenticatedError('That code is not right.');
      }
    }

    if (needsRehash) {
      // Transparently upgrade an old hash while we legitimately hold the plaintext.
      await this.prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: await this.passwords.hash(input.password) },
      });
    }

    const membership = await this.prisma.membership.findFirst({
      where: { userId: user.id, status: 'active' },
      select: { organizationId: true },
    });
    if (!membership) throw new UnauthenticatedError('Your access has been removed.');

    // Scoped, because companies sit behind row-level security: asked without a
    // scope the database answers "none", and the user signs in to empty books.
    const lastCompany = await this.db.withScope(
      { organizationId: membership.organizationId, companyId: null, userId: user.id },
      (tx) =>
        tx.company.findFirst({
          where: { organizationId: membership.organizationId, archivedAt: null },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        }),
    );

    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    });

    const session = await this.sessions.issue({
      userId: user.id,
      organizationId: membership.organizationId,
      companyId: lastCompany?.id ?? null,
      device,
      trustDevice: input.trustDevice,
    });

    return { outcome: 'authenticated', session, userId: user.id };
  }

  /** SEC-1.3 — TOTP enrolment. The secret is stored encrypted. */
  async beginMfaEnrolment(userId: string, email: string): Promise<{ secret: string; uri: string }> {
    const secret = authenticator.generateSecret();
    const uri = authenticator.keyuri(email, 'Vahi', secret);

    // Held unconfirmed until a valid code proves the user actually scanned it —
    // enabling MFA against a secret nobody has locks the account out.
    //
    // SEC-6.3 — sealed before it touches the row. A plaintext TOTP secret makes
    // the second factor decorative: anyone who can read the table can mint
    // codes, which is precisely the attacker the second factor exists to stop.
    await this.prisma.user.update({
      where: { id: userId },
      data: { mfaSecret: await this.protect.sealTotpSecret(secret), mfaEnabled: false },
    });

    return { secret, uri };
  }

  async confirmMfaEnrolment(
    userId: string,
    totp: string,
    keepSessionId?: string,
  ): Promise<string[]> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { mfaSecret: true },
    });

    const secret = user.mfaSecret ? await this.protect.openTotpSecret(user.mfaSecret) : null;
    if (!secret || !authenticator.check(totp, secret)) {
      throw new ValidationError('That code is not right. Check the time on your device and retry.', {
        totp: ['The code did not match.'],
      });
    }

    const { plain, hashed } = this.passwords.generateBackupCodes();

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { mfaEnabled: true } });
      await tx.mfaBackupCode.deleteMany({ where: { userId } });
      await tx.mfaBackupCode.createMany({
        data: hashed.map((codeHash) => ({ userId, codeHash })),
      });
    });

    // SEC-1.9 — enabling a second factor terminates *other* sessions. The one
    // doing the enabling has to survive: signing the user out the instant they
    // turn on MFA reads as a failure, and the natural next move is to turn it
    // back off.
    await this.sessions.revokeAllForUser(userId, 'mfa_enabled', keepSessionId);

    // SEC-1.4 — shown exactly once; only hashes remain.
    return plain;
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    keepSessionId?: string,
  ): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { passwordHash: true },
    });

    const { ok } = await this.passwords.verify(user.passwordHash ?? '', currentPassword);
    if (!ok) throw new UnauthenticatedError('Your current password is not right.');

    if (await this.passwords.isBreached(newPassword)) {
      throw new ValidationError('Please choose a different password.', {
        newPassword: ['That password appears in a known breach corpus.'],
      });
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash: await this.passwords.hash(newPassword),
        passwordChangedAt: new Date(),
      },
    });

    const revoked = await this.sessions.revokeAllForUser(userId, 'password_changed', keepSessionId);
    this.logger.log(`Password changed for ${userId}; ${revoked} other session(s) ended`);
  }

  private async verifySecondFactor(
    userId: string,
    sealedSecret: string | null,
    input: LoginInput,
  ): Promise<boolean> {
    if (input.totp && sealedSecret) {
      const secret = await this.protect.openTotpSecret(sealedSecret);
      return authenticator.check(input.totp, secret);
    }

    if (input.backupCode) {
      const codes = await this.prisma.mfaBackupCode.findMany({
        where: { userId, usedAt: null },
        select: { id: true, codeHash: true },
      });
      const index = this.passwords.verifyBackupCode(
        input.backupCode,
        codes.map((c) => c.codeHash),
      );
      if (index < 0) return false;

      // Single use: spend it immediately.
      await this.prisma.mfaBackupCode.update({
        where: { id: codes[index]!.id },
        data: { usedAt: new Date() },
      });
      return true;
    }

    return false;
  }

  /**
   * Backoff doubles with each failure past the threshold, capped at 30 minutes.
   * Slow enough to make guessing impractical, short enough that a real user who
   * mistyped is not locked out for the afternoon.
   */
  private async recordFailure(userId: string, currentAttempts: number): Promise<void> {
    const attempts = currentAttempts + 1;
    const over = attempts - this.lockoutThreshold;

    const lockMinutes =
      over > 0 ? Math.min(2 ** (over - 1), this.maxLockoutMinutes) : 0;

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        failedAttempts: attempts,
        lockedUntil: lockMinutes > 0 ? new Date(Date.now() + lockMinutes * 60_000) : null,
      },
    });

    if (attempts === this.lockoutThreshold) {
      this.logger.warn(`User ${userId} reached the failed-attempt threshold`);
    }
  }

  /** Stable per-browser, and not a tracking identifier — derived, not stored raw. */
  static deviceFingerprint(userAgent: string | undefined, ip: string | undefined): string {
    return createHash('sha256')
      .update(`${userAgent ?? 'unknown'}|${(ip ?? '').split(':').slice(0, 2).join(':')}`)
      .digest('hex');
  }
}
