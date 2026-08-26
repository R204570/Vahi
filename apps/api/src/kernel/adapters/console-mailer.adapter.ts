import { Injectable, Logger } from '@nestjs/common';
import type { MailerPort, MailMessage } from '../ports/mailer.port.js';

/**
 * Writes mail to the log instead of sending it.
 *
 * Deliberately prints the whole body, links included, so a developer can
 * complete a password reset locally without a mail server or an inbox. That is
 * the point of the sandbox adapter — the flow is exercised, not stubbed.
 *
 * The config guard refuses to boot in production on a sandbox driver, so this
 * cannot quietly become the way real customers do not receive their mail.
 */
@Injectable()
export class ConsoleMailerAdapter implements MailerPort {
  private readonly logger = new Logger('Mail');

  async send(message: MailMessage): Promise<void> {
    this.logger.log(
      [
        '',
        '┌─ mail ──────────────────────────────────────────────────────',
        `│ to       ${message.to}`,
        `│ subject  ${message.subject}`,
        `│ category ${message.category}`,
        '├─────────────────────────────────────────────────────────────',
        ...message.text.split('\n').map((line) => `│ ${line}`),
        '└─────────────────────────────────────────────────────────────',
      ].join('\n'),
    );
  }
}
