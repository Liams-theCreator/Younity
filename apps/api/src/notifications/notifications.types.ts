import type { NotificationType } from '../generated/prisma/enums.js';

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  eventId?: string;
  organizationId?: string;
}

export interface NotificationDelivery {
  notificationId: string;
  userId: string;
}
