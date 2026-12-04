import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationsService } from './notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationType } from '../generated/prisma/enums.js';

describe('NotificationsService', () => {
  let service: NotificationsService;

  const userId = 'user-1';
  const notificationId = 'notification-1';

  const prisma = {
    notification: {
      create: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      updateMany: vi.fn(),
      findFirst: vi.fn(),
    },
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates an unread notification', async () => {
    const input = {
      userId,
      type: NotificationType.EVENT_PUBLISHED,
      title: 'Event published',
      message: 'Your event is now published.',
    };

    const saved = {
      id: notificationId,
      ...input,
      isRead: false,
    };

    prisma.notification.create.mockResolvedValue(saved);

    await expect(service.create(input)).resolves.toEqual(saved);

    expect(prisma.notification.create).toHaveBeenCalledWith({
      data: {
        ...input,
        isRead: false,
      },
    });
  });

  it('lists only notifications belonging to the current user', async () => {
    prisma.notification.findMany.mockResolvedValue([]);

    await service.list(userId);

    expect(prisma.notification.findMany).toHaveBeenCalledWith({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  });

  it('counts only unread notifications belonging to the current user', async () => {
    prisma.notification.count.mockResolvedValue(3);

    await expect(service.unreadCount(userId)).resolves.toBe(3);

    expect(prisma.notification.count).toHaveBeenCalledWith({
      where: {
        userId,
        isRead: false,
      },
    });
  });

  it('marks an owned notification as read', async () => {
    prisma.notification.updateMany.mockResolvedValue({
      count: 1,
    });

    await expect(service.markAsRead(userId, notificationId)).resolves.toEqual({
      success: true,
    });

    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: {
        id: notificationId,
        userId,
        isRead: false,
      },
      data: {
        isRead: true,
        readAt: expect.any(Date),
      },
    });
  });

  it('allows marking an already read notification again', async () => {
    prisma.notification.updateMany.mockResolvedValue({
      count: 0,
    });

    prisma.notification.findFirst.mockResolvedValue({
      id: notificationId,
      userId,
      isRead: true,
    });

    await expect(service.markAsRead(userId, notificationId)).resolves.toEqual({
      success: true,
    });
  });

  it('rejects missing or other users notifications', async () => {
    prisma.notification.updateMany.mockResolvedValue({
      count: 0,
    });

    prisma.notification.findFirst.mockResolvedValue(null);

    await expect(
      service.markAsRead(userId, notificationId),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prisma.notification.findFirst).toHaveBeenCalledWith({
      where: {
        id: notificationId,
        userId,
      },
    });
  });
});
