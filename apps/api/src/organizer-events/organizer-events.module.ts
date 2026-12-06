import { EventImagesModule } from '../event-images/event-images.module.js';
import { Module } from '@nestjs/common';
import { OrganizerEventsService } from './organizer-events.service.js';
import { OrganizerEventsController } from './organizer-events.controller.js';
import { MailModule } from '../auth/mail/mail.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';

@Module({
  imports: [AuthModule, PrismaModule, MailModule, EventImagesModule, NotificationsModule],
  controllers: [OrganizerEventsController],
  providers: [OrganizerEventsService],
  exports: [OrganizerEventsService],
})
export class OrganizerEventsModule {}
