import { randomUUID } from 'node:crypto';
import { BadRequestException, HttpException, HttpStatus, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import type { Prisma } from '../../generated/prisma/client.js';
import { UserRole, UserStatus, VerificationStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { VerifyEmailDto } from '../dto/email-verification.dto.js';
import { MailService } from '../mail/mail.service.js';
import { VERIFICATION_RECOVERY_AUDIENCE, VERIFICATION_RECOVERY_TTL_SECONDS, VERIFICATION_TTL_MINUTES } from './settings.js';

const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60_000;

@Injectable()
export class EmailVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) { }

  private codeHash(userId: string, code: string) {
    const secret = this.config.get<string>('EMAIL_VERIFICATION_CODE_SECRET');
    if (!secret || secret.length < 32 || secret === 'REPLACE_WITH_GENERATED_CODE_SECRET') {
      throw new ServiceUnavailableException('Email verification is unavailable.');
    }
    return createHmac('sha256', secret).update(userId).update(':').update(code).digest('hex');
  }

  async verifyEmail(dto: VerifyEmailDto, continuation?: { recoveryToken: string; ttlSeconds: number }) {
    const registrationUserId = continuation
      ? await this.recoveryUserId(continuation.recoveryToken).catch(() => null)
      : null;
    const result = await this.prisma.$transaction(async (tx) => {
      const [user] = await tx.$queryRaw<{
        id: string; status: UserStatus; role: UserRole; email_verified_at: Date | null;
      }[]>`
        SELECT id, status, role, email_verified_at FROM users
        WHERE email = ${dto.email.trim().toLowerCase()} FOR UPDATE
      `;
      if (!user || user.email_verified_at || user.status === UserStatus.SUSPENDED) return null;

      const now = new Date();
      const verification = await tx.emailVerificationToken.findFirst({
        where: { userId: user.id, usedAt: null, expiresAt: { gt: now }, failedAttempts: { lt: MAX_ATTEMPTS } },
      });
      if (!verification) return null;

      const expected = this.codeHash(user.id, dto.code);
      if (!timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(verification.tokenHash, 'hex'))) {
        await tx.emailVerificationToken.update({
          where: { id: verification.id },
          data: { failedAttempts: { increment: 1 } },
        });
        // Return so the failed attempt commits before rejecting the request.
        return null;
      }

      await tx.emailVerificationToken.update({ where: { id: verification.id }, data: { usedAt: now } });
      await tx.user.update({ where: { id: user.id }, data: { emailVerifiedAt: now } });
      if (user.role === UserRole.ORGANIZER) await this.submitRegisteredOrganizer(tx, user.id, now);

      const accessToken = continuation && registrationUserId === user.id &&
        (user.role === UserRole.STUDENT || user.role === UserRole.ORGANIZER)
        ? await this.jwt.signAsync({ sub: user.id, sid: randomUUID() }, { expiresIn: continuation.ttlSeconds })
        : undefined;
      return { message: 'Email verified successfully.', ...(accessToken && { accessToken }) };
    });
    if (!result) throw new BadRequestException('Code is incorrect, expired, already used, or has reached its attempt limit.');
    return result;
  }

  private async submitRegisteredOrganizer(tx: Prisma.TransactionClient, ownerId: string, submittedAt: Date) {
    // Verification holds the owner row lock. Queue the signup details in the same transaction.
    const organizations = await tx.organization.findMany({
      where: { ownerId },
      take: 2,
      select: {
        id: true,
        verificationStatus: true,
        orgName: true,
        representativeFullName: true,
        academicPosition: true,
        phoneNumber: true,
        applications: { select: { id: true }, take: 1 },
      },
    });
    const [organization] = organizations;
    if (!organization || organizations.length !== 1 ||
      organization.verificationStatus !== VerificationStatus.PENDING || organization.applications.length > 0 ||
      [organization.orgName, organization.representativeFullName, organization.academicPosition, organization.phoneNumber]
        .some((value) => !value.trim())) return;

    await tx.organizationApplication.create({
      data: {
        organizationId: organization.id,
        submittedById: ownerId,
        status: VerificationStatus.PENDING,
        submittedAt,
      },
      select: { id: true },
    });
  }

  async resendVerification(email: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      select: { id: true, email: true, emailVerifiedAt: true, status: true },
    });
    if (user && !user.emailVerifiedAt && user.status !== UserStatus.SUSPENDED) {
      try {
        await this.startVerification(user.id);
      } catch (error) {
        // Public responses cannot expose account status, cooldown or SMTP failure.
        if (!(error instanceof HttpException) || ![400, 429, 503].includes(error.getStatus())) throw error;
      }
    }
    // Keep the response identical regardless of account or delivery status.
    return { message: 'If this address belongs to an account awaiting verification, check your inbox.' };
  }

  createRecoveryToken(userId: string) {
    // Deliberately no JWT subject: this capability is never a login token.
    return this.jwt.signAsync({ userId }, { audience: VERIFICATION_RECOVERY_AUDIENCE, expiresIn: VERIFICATION_RECOVERY_TTL_SECONDS });
  }

  private async recoveryUserId(recoveryToken: string): Promise<string> {
    try {
      const payload = await this.jwt.verifyAsync<{ userId?: unknown; exp?: unknown }>(recoveryToken, { audience: VERIFICATION_RECOVERY_AUDIENCE, algorithms: ['HS256'] });
      if (typeof payload.userId !== 'string' || !isUUID(payload.userId) || typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) throw new Error();
      return payload.userId;
    } catch {
      throw new UnauthorizedException('Recovery session expired. Enter your email to request a code.');
    }
  }

  async recoveryStatus(recoveryToken: string) {
    const userId = await this.recoveryUserId(recoveryToken);
    return this.statusForUser(userId);
  }

  private async statusForUser(userId: string) {
    // Read user state and its deadline together under the issuance/verify lock.
    return this.prisma.$transaction(async (tx) => {
      const users = await tx.$queryRaw<{ email_verified_at: Date | null; status: string }[]>`
        SELECT email_verified_at, status FROM users WHERE id = ${userId}::uuid FOR UPDATE
      `;
      if (users.length !== 1) throw new UnauthorizedException('Recovery session expired. Enter your email to request a code.');
      const verified = Boolean(users[0]!.email_verified_at);
      const unavailable = users[0]!.status === UserStatus.SUSPENDED;
      const active = !verified && !unavailable ? await tx.emailVerificationToken.findFirst({
        where: { userId, usedAt: null, expiresAt: { gt: new Date() }, failedAttempts: { lt: MAX_ATTEMPTS } },
        orderBy: { expiresAt: 'desc' },
        select: { expiresAt: true },
      }) : null;
      return { verified, unavailable, expiresAt: active?.expiresAt.toISOString() ?? null };
    });
  }

  async retryRecovery(recoveryToken: string) {
    const userId = await this.recoveryUserId(recoveryToken);
    let deliveryFailed = false;
    try {
      await this.startVerification(userId);
    } catch (error) {
      if (error instanceof ServiceUnavailableException) deliveryFailed = true;
      else if (!(error instanceof BadRequestException)) throw error;
    }
    const state = await this.statusForUser(userId);
    return { ...state, deliveryFailed: deliveryFailed && !state.expiresAt && !state.verified };
  }

  async startVerification(userId: string) {
    const issued = await this.prisma.$transaction(async (tx) => {
      // Verification and issuance serialize on the same user row.
      const [user] = await tx.$queryRaw<{ email_verified_at: Date | null; email: string; status: UserStatus }[]>`
        SELECT email_verified_at, email, status FROM users WHERE id = ${userId}::uuid FOR UPDATE
      `;
      if (!user || user.email_verified_at || user.status === UserStatus.SUSPENDED) {
        throw new BadRequestException('Email verification is unavailable for this account.');
      }
      const now = new Date();
      const recent = await tx.emailVerificationToken.findFirst({
        where: { userId, failedAttempts: { not: null }, createdAt: { gt: new Date(now.getTime() - RESEND_COOLDOWN_MS) } },
      });
      if (recent) throw new HttpException('Please wait one minute between code requests.', HttpStatus.TOO_MANY_REQUESTS);

      let code: string;
      let tokenHash: string;
      do {
        code = randomInt(1_000_000).toString().padStart(6, '0');
        tokenHash = this.codeHash(userId, code);
      } while (await tx.emailVerificationToken.findUnique({ where: { tokenHash }, select: { id: true } }));

      await tx.emailVerificationToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } });
      const verification = await tx.emailVerificationToken.create({
        data: {
          userId, tokenHash, failedAttempts: 0,
          createdAt: now,
          expiresAt: new Date(now.getTime() + VERIFICATION_TTL_MINUTES * 60_000),
        },
      });
      return { email: user.email, code, id: verification.id, expiresAt: verification.expiresAt };
    });

    try {
      await this.mailService.sendVerificationEmail(issued.email, issued.code);
    } catch {
      // Keep the issuance timestamp for the cooldown and retire only this code.
      await this.prisma.emailVerificationToken.updateMany({
        where: { id: issued.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      throw new ServiceUnavailableException('We could not send the verification code. Please try again.');
    }
    return issued.expiresAt.toISOString();
  }
}
