import { legacySessionKey, MAX_SESSION_EXTENSIONS } from '../session-cookie.js';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-jwt';

import { PrismaService } from '../../prisma/prisma.service.js';
import { ForbiddenException } from '@nestjs/common';
import { UserStatus } from '../../generated/prisma/enums.js';
import type { AuthenticatedUser } from '../types/authenticated-user.type.js';
import { isUUID } from 'class-validator';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: (request: {
        cookies?: Record<string, unknown>;
      }): string | null => {
        const token = request?.cookies?.access_token;

        return typeof token === 'string' && token.length > 0 ? token : null;
      },

      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      ignoreExpiration: false,
      algorithms: ['HS256'],
    });
  }
  async validate(payload: {
    sub?: unknown;
    sessionVersion?: unknown;
    exp?: unknown;
    sid?: unknown;
    generation?: number;
  }): Promise<AuthenticatedUser & { sessionExpiresAt: number }> {
    if (
      typeof payload.sub !== 'string' ||
      !isUUID(payload.sub) ||
      typeof payload.exp !== 'number' ||
      !Number.isFinite(payload.exp)
    ) {
      throw new UnauthorizedException();
    }

    const user = await this.prisma.user.findUnique({
      where: {
        id: payload.sub,
      },
      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
        sessionVersion: true,
        role: true,
        status: true,
        ownedOrganizations: {
          select: {
            id: true,
            verificationStatus: true,
          },
        },
      },
    });

    if (user === null || (payload.sessionVersion ?? 0) !== (user.sessionVersion ?? 0)) {
      throw new UnauthorizedException();
    }

    if (user.status === UserStatus.SUSPENDED) {
      throw new ForbiddenException({ code: 'ACCOUNT_SUSPENDED', message: 'Account suspended' });
    }

    if (!user.emailVerifiedAt) {
      throw new ForbiddenException({
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Verify your email before signing in.',
      });
    }

    const { sessionVersion: _version, ...profile } = user;
    const sessionExpiresAt = payload.exp * 1000;
    if (payload.sid !== undefined && (typeof payload.sid !== 'string' || !isUUID(payload.sid))) {
      throw new UnauthorizedException();
    }
    const id = payload.sid ?? legacySessionKey(user.id, payload.exp);
    const generation = payload.generation ?? 0;
    const row = await this.prisma.sessionRotation.findUnique({ where: { id } });
    if (!Number.isInteger(generation) || generation > MAX_SESSION_EXTENSIONS || generation < 0 || (row?.generation ?? 0) !== generation || sessionExpiresAt <= Date.now()) {
      throw new UnauthorizedException();
    }
    if (payload.sid === undefined) return { ...profile, sessionExpiresAt };
    return { ...profile, sessionExpiresAt, rotation: { sid: payload.sid, generation, sessionVersion: _version } };
  }
}
