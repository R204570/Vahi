/**
 * Outbound mail, stated as a port.
 *
 * SES in production, a console writer locally (TR-2.2 — a full local run needs
 * no cloud account). The console adapter prints the message *and the link*, so
 * password reset can be exercised end to end on a laptop with no mail server.
 */
export interface MailMessage {
  readonly to: string;
  readonly subject: string;
  /** Plain text. Every transactional mail we send has a plain-text body. */
  readonly text: string;
  readonly html?: string;
  /** Grouped in the provider dashboard, and used for suppression rules. */
  readonly category: 'transactional' | 'security' | 'notification';
}

export interface MailerPort {
  send(message: MailMessage): Promise<void>;
}

export const MAILER_PORT = Symbol('MAILER_PORT');

/**
 * The templates, kept together so their tone stays consistent.
 *
 * Security mail says what happened, when, and what to do if it was not you.
 * It never includes the thing it is warning about — a "your password changed"
 * message containing a password would be its own incident.
 */
export const MailTemplates = {
  passwordReset(link: string, expiresInMinutes: number): Omit<MailMessage, 'to'> {
    return {
      category: 'security',
      subject: 'Reset your Vahi password',
      text: [
        'Someone asked to reset the password on your Vahi account.',
        '',
        `Use this link within ${expiresInMinutes} minutes:`,
        link,
        '',
        'The link works once. If you did not ask for this, you can ignore this',
        'message — your password has not changed and nobody has been given access.',
      ].join('\n'),
    };
  },

  passwordChanged(when: Date): Omit<MailMessage, 'to'> {
    return {
      category: 'security',
      subject: 'Your Vahi password was changed',
      text: [
        `Your Vahi password was changed on ${when.toUTCString()}.`,
        '',
        'Every other session has been signed out.',
        '',
        'If this was not you, reset your password immediately and contact us —',
        'someone else may have had access to your books.',
      ].join('\n'),
    };
  },

  welcome(name: string): Omit<MailMessage, 'to'> {
    return {
      category: 'transactional',
      subject: 'Welcome to Vahi',
      text: [
        `${name}, your Vahi account is ready.`,
        '',
        'Next: add your company details and your GSTIN, and you can raise your',
        'first invoice. Importing from Tally takes one step if you have a backup.',
      ].join('\n'),
    };
  },
} as const;
