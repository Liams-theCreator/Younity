import {
  Controller,
  Get,
  Patch,
  Param,
  ParseUUIDPipe,
  Header,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type.js';
import { NotificationsService } from './notifications.service.js';

@ApiTags('notifications')
@ApiCookieAuth()
@Controller('notifications')
@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.notifications.list(user.id);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async unreadCount(@CurrentUser() user: AuthenticatedUser) {
    const count = this.notifications.unreadCount(user.id);
    return { count };
  }

  @Patch(':id/read')
  @Header('Cache-Control', 'no-store')
  markAsRead(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) notificationId: string,
  ) {
    return this.notifications.markAsRead(user.id, notificationId);
  }
}
