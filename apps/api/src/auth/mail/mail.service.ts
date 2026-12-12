import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type SendMailOptions } from 'nodemailer';
import { VERIFICATION_TTL_MINUTES } from '../email-verification/settings.js';

export interface EventUpdateChange {
  field: 'startDate' | 'endDate' | 'location';
  before: string | null;
  after: string | null;
}

@Injectable()
export class MailService {
  private readonly transporter;
  private readonly from: string | undefined;
  private readonly password: string | undefined;

  constructor(config: ConfigService) {
    this.from = config.get<string>('MAIL_FROM');
    this.password = config.get<string>('SMTP_PASSWORD');
    this.transporter = createTransport({
      host: config.get<string>('SMTP_HOST') ?? 'smtp.resend.com',
      port: Number(config.get<string>('SMTP_PORT') ?? '587'),
      secure: false,
      requireTLS: true,
      auth: { user: config.get<string>('SMTP_USER') || 'resend', pass: this.password ?? '' },
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
    });
  }

  private async sendMail(options: SendMailOptions): Promise<void> {
    if (!this.from || !this.password) throw new Error('SMTP email delivery is not configured');
    try {
      await this.transporter.sendMail({ ...options, from: this.from });
    } catch {
      throw new Error('SMTP email delivery failed');
    }
  }

  async sendPasswordResetEmail(email: string, token: string, minutes: number): Promise<void> {
    const origin = process.env.FRONTEND_ORIGIN;
    if (!origin) throw new Error('FRONTEND_ORIGIN is required');
    const link = new URL('/reset-password', origin);
    link.hash = token;
    await this.sendMail({
      to: email,
      subject: 'Reset your Younity password',
      text: [
        'Choose a new password for your Younity account using this link:',
        link.href,
        `This link works once and expires in ${minutes} minutes.`,
        'If you did not request this change, you can ignore this email.',
      ].join('\n\n'),
    });
  }

  async sendEventUpdateEmail(input: {
    recipient: string;
    eventId: string;
    eventName: string;
    changes: EventUpdateChange[];
  }): Promise<void> {
    const origin = process.env.FRONTEND_ORIGIN;
    if (!origin) throw new Error('FRONTEND_ORIGIN is required');
    const link = new URL(
      `/events/${encodeURIComponent(input.eventId)}`,
      origin,
    );
    const labels = {
      startDate: 'Start date and time',
      endDate: 'End date and time',
      location: 'Venue',
    };
    const display = (
      field: EventUpdateChange['field'],
      value: string | null,
    ) => {
      if (field === 'location') return value ?? 'Not specified';
      return `${new Date(value!).toISOString().replace('T', ' ').replace('Z', '')} UTC`;
    };
    await this.sendMail({
      to: input.recipient,
      subject: `Event updated: ${input.eventName}`,
      text: [
        `The details for ${input.eventName} have changed.`,
        '',
        ...input.changes.map(
          ({ field, before, after }) =>
            `${labels[field]}:\nOld: ${display(field, before)}\nNew: ${display(field, after)}`,
        ),
        '',
        'Your booking is still confirmed.',
        '',
        'View your booking:',
        link.toString(),
      ].join('\n'),
    });
  }

  async sendDecisionEmail(input: {
    recipient: string;
    status: string;
    reason: string;
    messageId: string;
  }): Promise<void> {
    const subjects: Record<string, string> = {
      APPROVED: 'Your Younity organization application was approved',
      REJECTED: 'Your Younity organization application was rejected',
      NEEDS_CHANGES:
        'Changes requested for your Younity organization application',
    };
    const subject = subjects[input.status];
    if (!subject) throw new Error('Unsupported application decision');
    await this.sendMail({
      to: input.recipient,
      subject,
      messageId: input.messageId,
      text: `${subject}.\n\nReviewer note:\n${input.reason}\n\nSign in to Younity to view your application.`,
    });
  }

  async sendVerificationEmail(email: string, code: string): Promise<void> {
    await this.sendMail({
      to: email,
      subject: 'Verify your Younity email',
      text: [
        'Welcome to Younity!',
        '',
        'Enter this six-digit code on the Younity verification screen:',
        code,
        '',
        `This code expires in ${VERIFICATION_TTL_MINUTES} minutes.`,
        '',
        'If you did not create this account you can ignore this email',
      ].join('\n'),
    });
  }

  async sendEventRemovalEmail(input: {
    recipient: string;
    eventTitle: string;
    reason: string;
    messageId: string;
  }): Promise<void> {
    const subject = 'A Younity event was removed';
    await this.sendMail({
      to: input.recipient,
      subject,
      messageId: input.messageId,
      text: [
        `The event "${input.eventTitle}" was removed from Younity.`,
        '',
        'Reason:',
        input.reason,
        '',
        'Contact the Younity team if you believe this decision was made in error.',
      ].join('\n'),
    });
  }
}
