import {
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type.js';
import { UserRole } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { issueDraftKey, revokeDraftKey } from './draft-key.js';

@ApiTags('Organizer API keys')
@ApiCookieAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ORGANIZER)
@Controller('organizer-api-keys')
export class OrganizerDraftKeysController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@CurrentUser() user: AuthenticatedUser) {
    return {
      keys: await this.db.organizerApiKey.findMany({
        where: { organizerId: user.id },
        select: { id: true, createdAt: true, revokedAt: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
    };
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  async issue(@CurrentUser() user: AuthenticatedUser) {
    const key = await issueDraftKey(this.db, user.id);
    if (!key) throw new ForbiddenException('Organizer access required');
    return key;
  }

  @Delete(':id')
  @HttpCode(204)
  async revoke(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    if (!(await revokeDraftKey(this.db, id, user.id))) {
      throw new NotFoundException('Active API key not found');
    }
  }
}
