import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { HttpException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { EmailVerificationService } from './email-verification.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { MailService } from '../mail/mail.service.js';

const code = '084217';
const email = 'student@example.test';
const secret = 'email-verification-unit-test-secret';
const hash = (value: string) => createHmac('sha256', secret).update('user-id:' + value).digest('hex');
const jwt = new JwtService({ secret: 'test-recovery-secret' });

describe('EmailVerificationService', () => {
  const tx = {
    $queryRaw: vi.fn(),
    emailVerificationToken: { create: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    user: { update: vi.fn() },
  };
  const prisma = { user: { findUnique: vi.fn() }, $transaction: vi.fn(), emailVerificationToken: { updateMany: vi.fn() } };
  const mail = { sendVerificationEmail: vi.fn() };
  let service: EmailVerificationService;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-11T12:00:00Z'));
    tx.emailVerificationToken.create.mockImplementation(({ data }) => Promise.resolve({ id: 'code-id', ...data }));
    vi.stubEnv('FRONTEND_ORIGIN', 'https://localhost:8443');
    prisma.$transaction.mockImplementation((callback) => callback(tx));
    tx.$queryRaw.mockResolvedValue([{ id: 'user-id', email_verified_at: null, status: 'ACTIVE', email }]);
    tx.emailVerificationToken.findFirst.mockResolvedValue(null);
    tx.emailVerificationToken.findUnique.mockResolvedValue(null);
    tx.emailVerificationToken.updateMany.mockResolvedValue({ count: 1 });
    service = new EmailVerificationService(prisma as unknown as PrismaService, mail as unknown as MailService, jwt, new ConfigService({ EMAIL_VERIFICATION_CODE_SECRET: secret }));
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

  it('sends a six-digit code and stores its account-bound hash with a ten-minute expiry', async () => {
    const expiry = await service.startVerification('user-id');
    const [recipient, rawCode] = mail.sendVerificationEmail.mock.calls[0]!;
    expect(recipient).toBe(email);
    expect(rawCode).toMatch(/^[0-9]{6}$/);
    const data = tx.emailVerificationToken.create.mock.calls[0]![0].data;
    expect(data).toMatchObject({ tokenHash: hash(rawCode), failedAttempts: 0 });
    expect(Date.parse(expiry) - Date.now()).toBe(600_000);
    expect(tx.emailVerificationToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-id', usedAt: null }, data: { usedAt: new Date() },
    });
  });

  it('rate limits recent requests without creating another token or sending mail', async () => {
    tx.emailVerificationToken.findFirst.mockResolvedValue({ id: 'recent' });
    await expect(service.startVerification('user-id')).rejects.toMatchObject({ status: 429 });
    expect(tx.emailVerificationToken.create).not.toHaveBeenCalled();
    expect(mail.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('does not send mail for an already verified account', async () => {
    tx.$queryRaw.mockResolvedValue([{ email_verified_at: new Date() }]);
    await expect(service.startVerification('user-id')).rejects.toMatchObject({ status: 400 });
    expect(mail.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('retires only the failed delivery code and returns a retryable error', async () => {
    mail.sendVerificationEmail.mockRejectedValue(new Error('SMTP unavailable'));
    await expect(service.startVerification('user-id')).rejects.toMatchObject({ status: 503 });
    expect(prisma.emailVerificationToken.updateMany).toHaveBeenCalledWith({ where: { id: 'code-id', usedAt: null }, data: { usedAt: new Date() } });
  });

  it.each([null, { id: 'id', emailVerifiedAt: new Date() }, { id: 'id', status: 'SUSPENDED' }])('does not send to ineligible addresses', async (user) => {
    prisma.user.findUnique.mockResolvedValue(user);
    await expect(service.resendVerification('unknown@example.test')).resolves.toEqual({ message: 'If this address belongs to an account awaiting verification, check your inbox.' });
    expect(mail.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('normalizes lookup and sends only to the locked registered address without a password lookup', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'user-id', email: 'student@example.test', emailVerifiedAt: null, status: 'ACTIVE' });
    await service.resendVerification(' Student@Example.Test ');
    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { email: 'student@example.test' }, select: { id: true, email: true, emailVerifiedAt: true, status: true } });
    expect(mail.sendVerificationEmail).toHaveBeenCalledWith('student@example.test', expect.any(String));
  });

  it.each([429, 503, 400])('hides account-specific resend outcomes (%s)', async (status) => {
    prisma.user.findUnique.mockResolvedValue({ id: 'user-id', email: 'student@example.test', emailVerifiedAt: null, status: 'ACTIVE' });
    vi.spyOn(service, 'startVerification').mockRejectedValueOnce(new HttpException('Private account outcome', status));
    await expect(service.resendVerification('student@example.test')).resolves.toEqual({ message: 'If this address belongs to an account awaiting verification, check your inbox.' });
  });

  it('rechecks suspension under the row lock', async () => {
    tx.$queryRaw.mockResolvedValue([{ email_verified_at: null, status: 'SUSPENDED', email: 'student@example.test' }]);
    await expect(service.startVerification('user-id')).rejects.toMatchObject({ status: 400 });
    expect(tx.emailVerificationToken.create).not.toHaveBeenCalled();
    expect(mail.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('consumes a valid code with a leading zero', async () => {
    tx.emailVerificationToken.findFirst.mockResolvedValue({ id: 'code-id', tokenHash: hash(code) });
    await expect(service.verifyEmail({ email, code })).resolves.toEqual({ message: 'Email verified successfully.' });
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: 'user-id' }, data: { emailVerifiedAt: new Date() } });
    expect(tx.emailVerificationToken.update).toHaveBeenCalledWith({ where: { id: 'code-id' }, data: { usedAt: new Date() } });
  });

  it('records a wrong code before rejecting verification', async () => {
    tx.emailVerificationToken.findFirst.mockResolvedValue({ id: 'code-id', tokenHash: hash(code) });
    await expect(service.verifyEmail({ email, code: '184217' })).rejects.toMatchObject({ status: 400 });
    expect(tx.emailVerificationToken.update).toHaveBeenCalledWith({ where: { id: 'code-id' }, data: { failedAttempts: { increment: 1 } } });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('reads private deadlines only with a valid, scoped recovery token', async () => {
    const userId = '722efdfb-8a14-46a9-aefd-7fc87bc11b1c';
    const recoveryToken = await service.createRecoveryToken(userId);
    const expiry = new Date(Date.now() + 123000);
    tx.emailVerificationToken.findFirst.mockResolvedValue({ expiresAt: expiry });
    await expect(service.recoveryStatus(recoveryToken)).resolves.toEqual({ verified: false, unavailable: false, expiresAt: expiry.toISOString() });
    expect(jwt.decode(recoveryToken)).not.toHaveProperty('sub');
  });

  it.each(['wrong-audience', 'expired', 'invalid-id', 'missing-expiry'])('rejects a %s recovery capability before reading account data', async (kind) => {
    const recoveryToken = await jwt.signAsync({ userId: kind === 'invalid-id' ? 'not-a-uuid' : '722efdfb-8a14-46a9-aefd-7fc87bc11b1c' }, {
      audience: kind === 'wrong-audience' ? 'access' : 'email-verification-recovery',
      ...(kind === 'missing-expiry' ? {} : { expiresIn: kind === 'expired' ? -1 : 60 }),
    });
    await expect(service.recoveryStatus(recoveryToken)).rejects.toMatchObject({ status: 401 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
