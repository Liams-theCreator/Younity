import { BadRequestException, Body, Controller, Header, HttpCode, Logger, Post, UseGuards } from '@nestjs/common';
import { PickType } from '@nestjs/swagger';
import { Matches } from 'class-validator';
import { createHash, randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service.js';
import { RegisterStudentDto } from './dto/register-student.dto.js';
import { ResendVerificationDto } from './dto/resend-verification.dto.js';
import { ResendRateLimitGuard } from './guards/resend-rate-limit.guard.js';
import { MailService } from './mail/mail.service.js';

export class ResetPasswordDto extends PickType(RegisterStudentDto, ['password'] as const) {
  @Matches(/^[a-f0-9]{64}$/)
  token!: string;
}

const lifetimeMinutes = 30;
const eligible = { emailVerifiedAt: { not: null }, status: { not: 'SUSPENDED' as const } };
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

@Controller('auth')
@UseGuards(ResendRateLimitGuard)
export class PasswordResetController {
  private readonly logger = new Logger(PasswordResetController.name);

  constructor(private readonly prisma: PrismaService, private readonly mail: MailService) {}

  @Post('forgot-password')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async requestLink(@Body() { email }: ResendVerificationDto) {
    const token = randomBytes(32).toString('hex');
    const resetTokenHash = digest(token);
    const now = Date.now();
    const resetExpiresAt = new Date(now + lifetimeMinutes * 60_000);
    // Reserve a one-minute cooldown atomically across API instances.
    const { count } = await this.prisma.user.updateMany({
      where: {
        email, ...eligible,
        OR: [{ resetExpiresAt: null }, { resetExpiresAt: { lte: new Date(resetExpiresAt.getTime() - 60_000) } }],
      },
      data: { resetTokenHash, resetExpiresAt },
    });
    // Keep SMTP latency out of the public response.
    if (count) {
      void this.mail.sendPasswordResetEmail(email, token, lifetimeMinutes).catch(() => {
        this.logger.error('Password reset email delivery failed');
      });
    }
  }

  @Post('reset-password')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async reset(@Body() { token, password }: ResetPasswordDto) {
    const resetTokenHash = digest(token);
    const invalid = new BadRequestException('Invalid or expired reset link');
    const user = await this.prisma.user.findUnique({
      where: { resetTokenHash, ...eligible, resetExpiresAt: { gt: new Date() } },
      select: { id: true },
    });
    if (!user) throw invalid;
    const passwordHash = await argon2.hash(password);
    // Recheck after hashing so only one concurrent submission can succeed.
    const { count } = await this.prisma.user.updateMany({
      where: { id: user.id, resetTokenHash, ...eligible, resetExpiresAt: { gt: new Date() } },
      data: { passwordHash, resetTokenHash: null, resetExpiresAt: null, sessionVersion: { increment: 1 } },
    });
    if (!count) throw invalid;
  }
}
