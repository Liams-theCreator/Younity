import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationsController } from './notifications.controller.js';
import type { NotificationsService } from './notifications.service.js';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type.js';

describe('NotificationsController', () => {
  const notifications = {
    list: vi.fn(),
    unreadCount: vi.fn(),
    markAsRead: vi.fn(),
  };

  const user = {
    id: 'student-1',
  } as AuthenticatedUser;

  let controller: NotificationsController;

  beforeEach(() => {
    vi.resetAllMocks();

    controller = new NotificationsController(
      notifications as unknown as NotificationsService,
    );
  });

  it('lists notifications for the authenticated user', async () => {
    notifications.list.mockResolvedValue([]);

    expect(await controller.list(user)).toEqual([]);
    expect(notifications.list).toHaveBeenCalledWith(user.id);
  });

  it('returns the resolved unread count', async () => {
    notifications.unreadCount.mockResolvedValue(3);

    expect(await controller.unreadCount(user)).toEqual({
      count: 3,
    });

    expect(notifications.unreadCount).toHaveBeenCalledWith(user.id);
  });

  it('marks a notification as read for its owner', async () => {
    notifications.markAsRead.mockResolvedValue({
      success: true,
    });

    expect(await controller.markAsRead(user, 'notification-1')).toEqual({
      success: true,
    });

    expect(notifications.markAsRead).toHaveBeenCalledWith(
      user.id,
      'notification-1',
    );
  });
});
