import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { NotificationsService } from './notifications.service.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationDeliveryService } from './notification-delivery.service.js';

@Module({
  imports: [AuthModule, PrismaModule],
  providers: [NotificationsService, NotificationDeliveryService],
  controllers: [NotificationsController],
  exports: [NotificationsService, NotificationDeliveryService],
})
export class NotificationsModule {}
