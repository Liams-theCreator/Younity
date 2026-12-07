import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MailModule } from '../auth/mail/mail.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AdminEventModerationController } from './admin-event-moderation.controller.js';
import { AdminEventModerationService } from './admin-event-moderation.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';

@Module({
  imports: [AuthModule, MailModule, PrismaModule, NotificationsModule],
  controllers: [AdminEventModerationController],
  providers: [AdminEventModerationService],
})
export class AdminEventModerationModule {}
