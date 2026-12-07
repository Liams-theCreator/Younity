import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { CreateNotificationInput } from './notifications.types.js';

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    input: CreateNotificationInput,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    return db.notification.create({
      data: {
        ...input,
        isRead: false,
      },
    });
  }
  async list(userId: string) {
    return this.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }
  async unreadCount(userId: string) {
    return this.prisma.notification.count({
      where: {
        userId,
        isRead: false,
      },
    });
  }
  async markAsRead(userId: string, notificationId: string) {
    const result = await this.prisma.notification.updateMany({
      where: {
        id: notificationId,
        userId,
        isRead: false,
      },
      data: {
        isRead: true,
        readAt: new Date(),
      },
    });
    if (result.count === 0) {
      const existing = await this.prisma.notification.findFirst({
        where: {
          id: notificationId,
          userId,
        },
      });
      if (!existing) {
        throw new NotFoundException('Notification not found');
      }
    }
    return { success: true };
  }
}
