import { ConflictException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminEventModerationService } from './admin-event-moderation.service.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { NotificationDeliveryService } from '../notifications/notification-delivery.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { MailService } from '../auth/mail/mail.service.js';
import { NotificationType } from '../generated/prisma/enums.js';

const eventId = 'f893da75-f5a7-4f06-9e55-20fae90f8914';
const adminId = 'f893da75-f5a7-4f06-9e55-20fae90f8915';
const ownerId = 'f893da75-f5a7-4f06-9e55-20fae90f8916';
const studentId = 'f893da75-f5a7-4f06-9e55-20fae90f8917';
const organizationId = 'f893da75-f5a7-4f06-9e55-20fae90f8918';
const eventRow = {
  id: eventId,
  title: 'Campus Meetup',
  startDate: new Date('2027-02-01T12:00:00.000Z'),
  format: 'IN_PERSON' as const,
  status: 'PUBLISHED' as const,
  removedAt: null as Date | null,
  description: 'A campus event',
  location: 'Main hall',
  removalReason: null as string | null,
  removedById: null as string | null,
  organizationId,
  organization: {
    orgName: 'Campus Club',
    owner: {
      id: ownerId,
      email: 'owner@example.test',
    },
  },
};

function harness() {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ id: eventId }]),
    eventRegistration: {
      findMany: vi.fn().mockResolvedValue([{ studentId }]),
    },
    event: {
      findMany: vi.fn().mockResolvedValue([eventRow]),
      findUnique: vi.fn().mockResolvedValue(eventRow),
      update: vi.fn().mockImplementation(({ data }) => ({
        ...eventRow,
        ...data,
        removedAt: data.removedAt,
        removalReason: data.removalReason,
        removedById: data.removedById,
      })),
    },
  };

  const prisma = {
    event: tx.event,
    $transaction: vi.fn((callback: (client: typeof tx) => unknown) =>
      Promise.resolve(callback(tx)),
    ),
  };

  const notifications = {
    create: vi.fn().mockImplementation(async (input) => ({
      id: `notification-${input.userId}`,
      userId: input.userId,
    })),
  };

  const mail = {
    sendEventRemovalEmail: vi.fn().mockResolvedValue(undefined),
  };

  const delivery = {
    publish: vi.fn(),
  };

  const service = new AdminEventModerationService(
    prisma as unknown as PrismaService,
    mail as unknown as MailService,
    notifications as unknown as NotificationsService,
    delivery as unknown as NotificationDeliveryService,
  );

  return {
    service,
    prisma,
    tx,
    mail,
    notifications,
    delivery,
  };
}

describe('AdminEventModerationService', () => {
  let h: ReturnType<typeof harness>;

  beforeEach(() => {
    h = harness();
  });

  it('returns summaries in the frontend view model and marks removals separately', async () => {
    h.tx.event.findMany.mockResolvedValueOnce([
      eventRow,
      { ...eventRow, id: 'removed', removedAt: new Date() },
    ]);
    const rows = await h.service.list();
    expect(rows).toMatchObject([
      { id: eventId, organizerName: 'Campus Club', status: 'PUBLISHED' },
      { id: 'removed', status: 'REMOVED' },
    ]);
    expect(rows[0]).toHaveProperty('startDate', '2027-02-01T12:00:00.000Z');
  });

  it('returns 404 for an unknown event', async () => {
    h.tx.event.findUnique.mockResolvedValueOnce(null);
    await expect(h.service.detail(eventId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('locks and persists the event removal before sending the organizer email', async () => {
    const result = await h.service.remove(
      eventId,
      adminId,
      '  Violates event policy.  ',
    );
    expect(h.tx.$queryRaw).toHaveBeenCalledOnce();
    expect(h.tx.event.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: eventId },
        data: expect.objectContaining({
          removedById: adminId,
          removalReason: 'Violates event policy.',
          removedAt: expect.any(Date),
        }),
      }),
    );
    expect(h.mail.sendEventRemovalEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        recipient: 'owner@example.test',
        eventTitle: 'Campus Meetup',
        reason: 'Violates event policy.',
      }),
    );
    expect(result).toMatchObject({
      status: 'REMOVED',
      canRemove: false,
      removalReason: 'Violates event policy.',
      emailDelivery: 'SENT',
    });
  });

  it('keeps the removal successful when email delivery fails', async () => {
    h.mail.sendEventRemovalEmail.mockRejectedValueOnce(new Error('SMTP down'));
    const result = await h.service.remove(eventId, adminId, 'Policy violation');
    expect(h.tx.event.update).toHaveBeenCalledOnce();
    expect(result.emailDelivery).toBe('FAILED');
    expect(h.delivery.publish).toHaveBeenCalledOnce();
  });

  it('rejects a repeated removal without sending a second email', async () => {
    h.tx.event.findUnique.mockResolvedValueOnce({ removedAt: new Date() });
    await expect(
      h.service.remove(eventId, adminId, 'Policy violation'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(h.tx.event.update).not.toHaveBeenCalled();
    expect(h.mail.sendEventRemovalEmail).not.toHaveBeenCalled();
  });

  it('notifies the organizer and confirmed students', async () => {
    await h.service.remove(eventId, adminId, 'Policy violation');

    expect(h.tx.eventRegistration.findMany).toHaveBeenCalledWith({
      where: {
        eventId,
        status: 'CONFIRMED',
      },
      select: {
        studentId: true,
      },
    });

    expect(h.notifications.create).toHaveBeenCalledTimes(2);

    expect(h.notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: ownerId,
        type: NotificationType.EVENT_CANCELLED,
        eventId,
        organizationId,
      }),
      h.tx,
    );

    expect(h.notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: studentId,
        type: NotificationType.EVENT_CANCELLED,
        eventId,
        organizationId,
      }),
      h.tx,
    );
    expect(h.delivery.publish).toHaveBeenCalledExactlyOnceWith([
      {
        notificationId: `notification-${ownerId}`,
        userId: ownerId,
      },
      {
        notificationId: `notification-${studentId}`,
        userId: studentId,
      },
    ]);
  });

  it('does not create notifications for an already removed event', async () => {
    h.tx.event.findUnique.mockResolvedValueOnce({
      removedAt: new Date(),
    });

    await expect(
      h.service.remove(eventId, adminId, 'Policy violation'),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(h.notifications.create).not.toHaveBeenCalled();
  });

  it('does not create notifications when the removal fails', async () => {
    h.tx.event.update.mockRejectedValueOnce(new Error('Database error'));

    await expect(
      h.service.remove(eventId, adminId, 'Policy violation'),
    ).rejects.toThrow('Database error');

    expect(h.notifications.create).not.toHaveBeenCalled();
    expect(h.mail.sendEventRemovalEmail).not.toHaveBeenCalled();
    expect(h.delivery.publish).not.toHaveBeenCalled();
  });

  it('rejects removal when notification persistence fails', async () => {
    h.notifications.create.mockRejectedValueOnce(
      new Error('Notification persistence failed'),
    );

    await expect(
      h.service.remove(eventId, adminId, 'Policy violation'),
    ).rejects.toThrow('Notification persistence failed');

    expect(h.mail.sendEventRemovalEmail).not.toHaveBeenCalled();
  });
  it('does not publish notifications when the transaction fails to commit', async () => {
    const error = new Error('Transaction commit failed');

    h.prisma.$transaction.mockImplementation(async (callback) => {
      await callback(h.tx);

      expect(h.notifications.create).toHaveBeenCalledTimes(2);
      expect(h.delivery.publish).not.toHaveBeenCalled();

      throw error;
    });

    await expect(
      h.service.remove(eventId, adminId, 'Policy violation'),
    ).rejects.toBe(error);

    expect(h.delivery.publish).not.toHaveBeenCalled();
    expect(h.mail.sendEventRemovalEmail).not.toHaveBeenCalled();
  });
});
