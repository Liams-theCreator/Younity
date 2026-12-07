import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { UserRole } from '../generated/prisma/enums.js';
import { EventImagesService, eventImageLimit } from './event-images.service.js';
import type { EventImageFile } from './event-images.service.js';

@ApiTags('Organizer event images')
@Controller('organizer-event-images')
export class EventImagesController {
  constructor(private readonly images: EventImagesService) {}

  @Post()
  @ApiCookieAuth()
  @Roles(UserRole.ORGANIZER)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: eventImageLimit, files: 1, fields: 0 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOperation({ summary: 'Upload a banner for an approved organizer event' })
  upload(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: EventImageFile | undefined,
  ) {
    return this.images.upload(user.id, file);
  }

  @Delete(':filename')
  @HttpCode(204)
  @ApiCookieAuth()
  @Roles(UserRole.ORGANIZER)
  @UseGuards(JwtAuthGuard, RolesGuard)
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('filename') filename: string,
  ) {
    return this.images.remove(user.id, filename);
  }

  @Get(':filename')
  @Header('Cache-Control', 'public, no-cache')
  @Header('X-Content-Type-Options', 'nosniff')
  read(@Param('filename') filename: string) {
    return this.images.read(filename);
  }
}
