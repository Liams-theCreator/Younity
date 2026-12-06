import { createHash } from 'node:crypto';
import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Sse,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { defer, exhaustMap, finalize, switchMap, takeUntil, timer } from 'rxjs';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type.js';
import { StudentPresenceService } from './student-presence.service.js';
import { avatarLimit, StudentSocialService } from './student-social.service.js';

@ApiTags('Student social')
@ApiCookieAuth()
@Controller('student/social')
@UseGuards(JwtAuthGuard)
export class StudentSocialController {
  constructor(
    private readonly social: StudentSocialService,
    private readonly presence: StudentPresenceService,
  ) {}

  @Get('avatar')
  @Header('Cache-Control', 'private, no-store')
  avatar(@CurrentUser() user: AuthenticatedUser) {
    return this.social.avatar(user.id);
  }

  @Post('avatar')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseInterceptors(
    FileInterceptor('avatar', {
      limits: { fileSize: avatarLimit, files: 1, fields: 0 },
    }),
  )
  async saveAvatar(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string },
  ) {
    await this.social.requireStudent(user.id);
    return this.social.saveAvatar(user.id, file);
  }

  @Delete('avatar')
  @Header('Cache-Control', 'private, no-store')
  async removeAvatar(@CurrentUser() user: AuthenticatedUser) {
    await this.social.requireStudent(user.id);
    return this.social.removeAvatar(user.id);
  }

  @Get('avatar/:studentId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async readAvatar(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId', ParseUUIDPipe) id: string,
  ) {
    await this.social.requireStudent(user.id);
    return this.social.readAvatar(user.id, id);
  }

  @Get('search')
  @Header('Cache-Control', 'private, no-store')
  async search(
    @CurrentUser() user: AuthenticatedUser,
    @Query('q') query?: unknown,
  ) {
    await this.social.requireStudent(user.id);
    return this.social.search(
      user.id,
      typeof query === 'string' ? query.slice(0, 100) : '',
    );
  }

  @Get('friends')
  @Header('Cache-Control', 'private, no-store')
  async list(@CurrentUser() user: AuthenticatedUser) {
    await this.social.requireStudent(user.id);
    return this.social.list(user.id);
  }

  @Post('requests/:studentId')
  async send(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId', ParseUUIDPipe) recipient: string,
  ) {
    await this.social.requireStudent(user.id);
    return this.social.send(user.id, recipient);
  }

  @Post('requests/:requestId/accept')
  @HttpCode(204)
  async accept(
    @CurrentUser() user: AuthenticatedUser,
    @Param('requestId', ParseUUIDPipe) id: string,
  ) {
    await this.social.requireStudent(user.id);
    return this.social.accept(user.id, id);
  }

  @Sse('presence')
  stream(@CurrentUser() user: AuthenticatedUser) {
    const remaining = Math.max(
      0,
      (user.sessionExpiresAt ?? Date.now()) - Date.now(),
    );
    return defer(() => this.social.requireStudent(user.id)).pipe(
      switchMap(() => {
        const disconnect = this.presence.connect(user.id);
        return timer(0, 2000).pipe(
          exhaustMap(async () => {
            await this.social.requireStudent(user.id);
            const rows = await this.social.list(user.id);
            return {
              data: {
                revision: createHash('sha256')
                  .update(JSON.stringify(rows))
                  .digest('hex'),
                friends: rows
                  .filter((row) => row.state === 'friend')
                  .map(({ person }) => ({
                    id: person.id,
                    online: this.presence.isOnline(person.id),
                  })),
              },
            };
          }),
          finalize(disconnect),
        );
      }),
      takeUntil(timer(remaining)),
    );
  }
}
