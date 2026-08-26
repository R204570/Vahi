import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../../kernel/config/env.js';
import { PasswordService } from '../../../kernel/crypto/password.service.js';
import { PrismaService } from '../../../kernel/db/prisma.service.js';
import { ValidationError } from '../../../kernel/errors/domain-error.js';
import { MAILER_PORT, MailTemplates, type MailerPort } from '../../../kernel/ports/mailer.port.js';
import { SessionService } from './session.service.js';

/**
 * Forgotten password, and the reset that follows.
 *
 * The whole design turns on one rule: **the response must be identical whether
 * or not the address has an account.** A "no such user" here is a free
 * enumeration oracle — point it at a list of email addresses and it tells you
 * which of your competitors' finance teams use Vahi. So `request()` always
 * reports success, always takes roughly the same time, and only sends mail when
 * there is somewhere to send it.
 */
@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  /** Long enough to fetch from an inbox, short enough to matter if intercepted. */
  private readonly ttlMinutes = 30;
  private readonly maxAttempts = 5;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    @Inject(MAILER_PORT) private readonly mailer: MailerPort,
  ) {}

  /** Always succeeds, from the caller's point of view. */
  async request(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true },
    });

    if (!user) {
      // Spend comparable time so response latency does not distinguish the two
      // cases either — a constant-time answer that takes 4ms when the account
      // is missing and 300ms when it exists is not constant time.
      await this.passwords.wasteTime();
      this.logger.debug('Password reset requested for an address with no account');
      return;
    }

    // 32 random bytes. The token *is* the credential for the next 30 minutes,
    // so it needs the entropy of one.
    const token = randomBytes(32).toString('base64url');

    await this.prisma.$transaction(async (tx) => {
      // One live token at a time. Leaving older ones valid would mean a reset
      // requested three times has three working links, and revoking the account
      // later only kills one.
      await tx.otpChallenge.updateMany({
        where: { purpose: 'reset_password', subjectHash: this.subjectHash(user.email), consumedAt: null },
        data: { consumedAt: new Date() },
      });

      await tx.otpChallenge.create({
        data: {
          purpose: 'reset_password',
          subjectHash: this.subjectHash(user.email),
          codeHash: this.tokenHash(token),
          maxAttempts: this.maxAttempts,
          expiresAt: new Date(Date.now() + this.ttlMinutes * 60_000),
        },
      });
    });

    const link = new URL('/reset-password', this.config.webOrigin);
    link.searchParams.set('token', token);

    await this.mailer.send({
      to: user.email,
      ...MailTemplates.passwordReset(link.toString(), this.ttlMinutes),
    });

    this.logger.log(`Password reset link issued for user ${user.id}`);
  }

  async reset(token: string, newPassword: string): Promise<void> {
    const hash = this.tokenHash(token);

    const challenge = await this.prisma.otpChallenge.findFirst({
      where: { purpose: 'reset_password', codeHash: hash, consumedAt: null },
      select: { id: true, subjectHash: true, expiresAt: true, attempts: true, maxAttempts: true },
    });

    // Expired, already used and never issued are one message. Telling them apart
    // would say something about a token the caller is not supposed to hold.
    if (!challenge || challenge.expiresAt < new Date()) {
      throw new ValidationError('That reset link is no longer valid. Request a new one.', {
        token: ['This link has expired or has already been used.'],
      });
    }

    if (await this.passwords.isBreached(newPassword)) {
      // Counted, so a reset link cannot be used as an unlimited oracle for
      // testing which passwords the breach corpus contains.
      await this.prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { attempts: { increment: 1 } },
      });
      throw new ValidationError('Please choose a different password.', {
        newPassword: ['That password appears in a known breach corpus.'],
      });
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      await this.prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { consumedAt: new Date() },
      });
      throw new ValidationError('That reset link is no longer valid. Request a new one.', {
        token: ['Too many attempts were made with this link.'],
      });
    }

    const user = await this.findBySubjectHash(challenge.subjectHash);
    if (!user) {
      throw new ValidationError('That reset link is no longer valid. Request a new one.');
    }

    const passwordHash = await this.passwords.hash(newPassword);

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          passwordChangedAt: new Date(),
          // A reset is also how someone gets back in after being locked out.
          failedAttempts: 0,
          lockedUntil: null,
        },
      });
      // Single use, spent inside the same transaction as the change it authorises.
      await tx.otpChallenge.update({
        where: { id: challenge.id },
        data: { consumedAt: new Date() },
      });
    });

    /**
     * SEC-1.9 — a password change terminates every other session. On a reset
     * that means *all* of them, including the one that requested it: whoever
     * asked for this may have been locked out precisely because someone else
     * was signed in.
     */
    const revoked = await this.sessions.revokeAllForUser(user.id, 'password_reset');

    await this.mailer.send({
      to: user.email,
      ...MailTemplates.passwordChanged(new Date()),
    });

    this.logger.log(`Password reset completed for ${user.id}; ${revoked} session(s) ended`);
  }

  /**
   * Whether a token is still usable, so the reset form can say so before the
   * user types a password. Deliberately says nothing about whose token it is.
   */
  async isTokenValid(token: string): Promise<boolean> {
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: {
        purpose: 'reset_password',
        codeHash: this.tokenHash(token),
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    return challenge !== null;
  }

  /**
   * The address is stored only as a hash, so finding the user means hashing
   * every candidate. Acceptable because a reset is rare and the alternative is
   * keeping a second plaintext copy of every email address in a table designed
   * not to hold one.
   */
  private async findBySubjectHash(
    subjectHash: string,
  ): Promise<{ id: string; email: string } | null> {
    const candidates = await this.prisma.user.findMany({ select: { id: true, email: true } });
    const target = Buffer.from(subjectHash, 'hex');

    for (const candidate of candidates) {
      const digest = Buffer.from(this.subjectHash(candidate.email), 'hex');
      if (digest.length === target.length && timingSafeEqual(digest, target)) {
        return candidate;
      }
    }
    return null;
  }

  private subjectHash(email: string): string {
    return createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
  }

  private tokenHash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
