import { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTransport } from 'nodemailer';
import { MailService } from './mail.service.js';

vi.mock('nodemailer', () => ({ createTransport: vi.fn() }));
const sendMail = vi.fn().mockResolvedValue({});

beforeEach(() => {
  vi.stubEnv('SMTP_HOST', 'smtp.resend.com');
  vi.stubEnv('SMTP_PASSWORD', 'fixture-key');
  vi.stubEnv('SMTP_PORT', '587');
  vi.stubEnv('SMTP_USER', undefined);
  vi.stubEnv('MAIL_FROM', 'Younity <no-reply@younity.test>');
  vi.mocked(createTransport).mockReturnValue({
    sendMail,
  } as unknown as ReturnType<typeof createTransport>);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.mocked(createTransport).mockClear();
});

describe('MailService', () => {
  it.each([undefined, ''])('uses Resend when SMTP_USER is %s', async (username) => {
    vi.stubEnv('SMTP_USER', username);
    const service = new MailService(new ConfigService());
    await service.sendVerificationEmail(
      'student@example.test',
      '084217',
    );
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ host: 'smtp.resend.com', port: 587, secure: false, requireTLS: true, auth: { user: 'resend', pass: 'fixture-key' } }),
    );
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'Younity <no-reply@younity.test>',
        to: 'student@example.test',
        text: expect.stringContaining('This code expires in 10 minutes.'),
      }),
    );
    expect(sendMail.mock.lastCall?.[0].text).toContain('084217');
    expect(sendMail.mock.lastCall?.[0].text).not.toMatch(/https?:/);
  });

  it('authenticates to Gmail as the configured sender over STARTTLS', async () => {
    vi.stubEnv('SMTP_HOST', 'smtp.gmail.com');
    vi.stubEnv('SMTP_USER', 'younity-fixture@gmail.com');
    vi.stubEnv('SMTP_PASSWORD', 'fixture-app-password');
    vi.stubEnv('MAIL_FROM', 'Younity <younity-fixture@gmail.com>');

    await new MailService(new ConfigService()).sendVerificationEmail('student@example.test', '084217');

    expect(createTransport).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { user: 'younity-fixture@gmail.com', pass: 'fixture-app-password' },
    }));
    expect(sendMail).toHaveBeenLastCalledWith(expect.objectContaining({
      from: 'Younity <younity-fixture@gmail.com>',
      to: 'student@example.test',
      text: expect.stringContaining('084217'),
    }));
  });
});

describe('event update emails', () => {
  beforeEach(() => {
    sendMail.mockClear();
    vi.stubEnv('FRONTEND_ORIGIN', 'https://students.example.test:8443');
  });

  it('sends old/new values, UTC times, confirmation and the configured booking link', async () => {
    await new MailService(new ConfigService()).sendEventUpdateEmail({
      recipient: 'student@example.test',
      eventId: 'event-id',
      eventName: 'Campus workshop',
      changes: [
        {
          field: 'startDate',
          before: '2026-12-01T10:00:00Z',
          after: '2026-12-02T11:30:00Z',
        },
        {
          field: 'endDate',
          before: '2026-12-01T12:00:00Z',
          after: '2026-12-02T13:00:00Z',
        },
        { field: 'location', before: 'Old hall', after: 'New hall' },
      ],
    });
    expect(sendMail).toHaveBeenCalledExactlyOnceWith({
      from: 'Younity <no-reply@younity.test>',
      to: 'student@example.test',
      subject: 'Event updated: Campus workshop',
      text: [
        'The details for Campus workshop have changed.',
        '',
        'Start date and time:',
        'Old: 2026-12-01 10:00:00.000 UTC',
        'New: 2026-12-02 11:30:00.000 UTC',
        'End date and time:',
        'Old: 2026-12-01 12:00:00.000 UTC',
        'New: 2026-12-02 13:00:00.000 UTC',
        'Venue:',
        'Old: Old hall',
        'New: New hall',
        '',
        'Your booking is still confirmed.',
        '',
        'View your booking:',
        'https://students.example.test:8443/events/event-id',
      ].join('\n'),
    });
  });

  it('includes only supplied changes and renders missing venues clearly', async () => {
    await new MailService(new ConfigService()).sendEventUpdateEmail({
      recipient: 'student@example.test',
      eventId: 'event-id',
      eventName: 'Workshop',
      changes: [{ field: 'location', before: null, after: 'New hall' }],
    });
    const message = sendMail.mock.calls[0]![0];
    expect(message.text).toContain('Venue:\nOld: Not specified\nNew: New hall');
    expect(message.text).not.toContain('Start date and time');
    expect(message.text).not.toContain('End date and time');
  });
});

describe('organization decision emails', () => {
  it.each(['APPROVED', 'REJECTED', 'NEEDS_CHANGES'] as const)(
    'sends %s using the shared transport and stable message ID',
    async (status) => {
      sendMail.mockClear();
      const service = new MailService(new ConfigService());
      await service.sendDecisionEmail({
        recipient: 'owner@example.test',
        status,
        reason: 'Reviewed documents',
        messageId: '<decision-fixture@younity.test>',
      });
      expect(sendMail).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          to: 'owner@example.test',
          messageId: '<decision-fixture@younity.test>',
          subject: expect.any(String),
          text: expect.stringContaining(
            '\n\nReviewer note:\nReviewed documents\n\n',
          ),
        }),
      );
    },
  );
  it('propagates delivery failures for durable dispatcher retry', async () => {
    sendMail.mockRejectedValueOnce(new Error('SMTP unavailable'));
    await expect(
      new MailService(new ConfigService()).sendDecisionEmail({
        recipient: 'owner@example.test',
        status: 'APPROVED',
        reason: 'ok',
        messageId: '<fixture@younity.test>',
      }),
    ).rejects.toThrow('SMTP email delivery failed');
  });

  it('sends the event title and moderation reason to the organizer', async () => {
    sendMail.mockClear();
    await new MailService(new ConfigService()).sendEventRemovalEmail({
      recipient: 'organizer@example.test',
      eventTitle: 'Campus Meetup',
      reason: 'The event does not meet the community guidelines.',
      messageId: '<event-removal-fixture@younity.test>',
    });
    expect(sendMail).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        to: 'organizer@example.test',
        subject: expect.stringContaining('event was removed'),
        messageId: '<event-removal-fixture@younity.test>',
        text: expect.stringContaining('Campus Meetup'),
      }),
    );
    expect(sendMail.mock.calls[0]?.[0].text).toContain(
      'The event does not meet the community guidelines.',
    );
  });
});

it('sends the reset token in the frontend URL fragment', async () => {
  vi.stubEnv('FRONTEND_ORIGIN', 'https://localhost:8443');
  const token = 'a'.repeat(64);
  await new MailService(new ConfigService()).sendPasswordResetEmail('student@example.test', token, 30);
  expect(sendMail).toHaveBeenLastCalledWith(expect.objectContaining({
    to: 'student@example.test',
    text: expect.stringContaining(`https://localhost:8443/reset-password#${token}`),
  }));
});
