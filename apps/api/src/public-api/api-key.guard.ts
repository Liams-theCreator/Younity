import {
  createParamDecorator,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import type { Request, Response } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';
import { canManageDrafts, hashDraftKey, organizerAccess } from './draft-key.js';

export const DRAFT_KEY_LIMIT = 60;
type DraftRequest = Request & { draftOrganizerId: string };

export const DraftOrganizer = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<DraftRequest>().draftOrganizerId,
);

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(private readonly db: PrismaService) { }

  async canActivate(ctx: ExecutionContext) {
    const http = ctx.switchToHttp();
    const request = http.getRequest<DraftRequest>();
    const response = http.getResponse<Response>();
    response.setHeader('Cache-Control', 'no-store');
    const secret = request.headers['x-api-key'];
    if (typeof secret !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(secret)) {
      throw new UnauthorizedException('Invalid API key');
    }
    const key = await this.db.organizerApiKey.findUnique({
      where: { keyHash: hashDraftKey(secret), revokedAt: null },
      select: {
        id: true,
        organizerId: true,
        organizer: { select: organizerAccess },
      },
    });
    if (!key) throw new UnauthorizedException('Invalid API key');
    if (!canManageDrafts(key.organizer))
      throw new ForbiddenException('Organizer access required');

    // PostgreSQL serializes competing updates to the same key across API processes.
    const counted = await this.db.$executeRaw`
      UPDATE organizer_api_keys
         SET request_count = CASE WHEN window_ends_at > statement_timestamp()
                                  THEN request_count + 1 ELSE 1 END,
             window_ends_at = CASE WHEN window_ends_at > statement_timestamp() THEN window_ends_at
                                   ELSE statement_timestamp() + interval '60 seconds' END
       WHERE id = ${key.id}::uuid AND revoked_at IS NULL
         AND (window_ends_at IS NULL OR window_ends_at <= statement_timestamp() OR request_count < ${DRAFT_KEY_LIMIT})`;
    if (!counted) {
      // Revocation can win the race between the initial lookup and the update.
      const activeKey = await this.db.organizerApiKey.findUnique({
        where: { id: key.id, revokedAt: null },
        select: { id: true },
      });
      if (!activeKey) throw new UnauthorizedException('Invalid API key');
      response.setHeader('Retry-After', '60');
      throw new HttpException(
        'Draft API rate limit exceeded',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    request.draftOrganizerId = key.organizerId;
    return true;
  }
}
