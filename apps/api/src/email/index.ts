import type { FastifyBaseLogger } from 'fastify';
import { createTransport } from 'nodemailer';

// Outgoing email (T12.3). Pluggable: the console sender logs messages (development), the SMTP sender
// delivers them (production), and tests use the memory sender to read what was sent.

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

/** Development only: prints the message (including links and codes) to the log. */
export class ConsoleEmailSender implements EmailSender {
  constructor(private readonly log: Pick<FastifyBaseLogger, 'info'>) {}
  async send(message: EmailMessage): Promise<void> {
    this.log.info({ email: message }, `email to ${message.to}: ${message.subject}`);
  }
}

/** Keeps messages in memory; tests read `sent`. */
export class MemoryEmailSender implements EmailSender {
  readonly sent: EmailMessage[] = [];
  async send(message: EmailMessage): Promise<void> {
    this.sent.push(message);
  }
  /** The last message sent to `to`. */
  lastTo(to: string): EmailMessage | undefined {
    return [...this.sent].reverse().find((m) => m.to === to);
  }
}

/** SMTP delivery, e.g. SMTP_URL="smtps://user:pass@smtp.example.com:465". */
export class SmtpEmailSender implements EmailSender {
  private readonly transport;
  constructor(
    url: string,
    private readonly from: string,
  ) {
    this.transport = createTransport(url);
  }
  async send(message: EmailMessage): Promise<void> {
    await this.transport.sendMail({ from: this.from, ...message });
  }
}
