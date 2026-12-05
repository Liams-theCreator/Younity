import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MailService } from '../auth/mail/mail.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationType } from '../generated/prisma/enums.js';
import { NotificationDeliveryService } from '../notifications/notification-delivery.service.js';
import type { NotificationDelivery } from '../notifications/notifications.types.js';

const eventSummarySelect = {
  id: true,
  title: true,
  startDate: true,
  format: true,
  status: true,
  removedAt: true,
  organization: { select: { orgName: true } },
} as const satisfies Prisma.EventSelect;

const eventDetailSelect = {
  ...eventSummarySelect,
  description: true,
  location: true,
  removalReason: true,
  organizationId: true,
  organization: {
    select: {
      orgName: true,
      owner: {
        select: {
          id: true,
          email: true,
        },
      },
    },
  },
} as const satisfies Prisma.EventSelect;

type EventSummaryRow = Prisma.EventGetPayload<{
  select: typeof eventSummarySelect;
}>;
type EventDetailRow = Prisma.EventGetPayload<{
  select: typeof eventDetailSelect;
}>;

export type ModerationEventStatus = EventSummaryRow['status'] | 'REMOVED';

export interface ModerationEventSummary {
  id: string;
  title: string;
  organizerName: string;
  startDate: string;
  format: EventSummaryRow['format'];
  status: ModerationEventStatus;
}

export interface ModerationEventDetail extends ModerationEventSummary {
  description: string;
  location: string | null;
  canRemove: boolean;
  removalReason: string | null;
}

function toSummary(event: EventSummaryRow): ModerationEventSummary {
  return {
    id: event.id,
    title: event.title,
    organizerName: event.organization.orgName,
    startDate: event.startDate.toISOString(),
    format: event.format,
    status: event.removedAt ? 'REMOVED' : event.status,
  };
}

function toDetail(event: EventDetailRow): ModerationEventDetail {
  return {
    ...toSummary(event),
    description: event.description,
    location: event.location,
    canRemove: event.removedAt === null,
    removalReason: event.removalReason,
  };
}

@Injectable()
export class AdminEventModerationService {
  private readonly logger = new Logger(AdminEventModerationService.name);

  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,

    @Inject(MailService)
    private readonly mail: MailService,

    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,

    @Inject(NotificationDeliveryService)
    private readonly delivery: NotificationDeliveryService,
  ) {}

  async list(): Promise<ModerationEventSummary[]> {
    const events = await this.prisma.event.findMany({
      select: eventSummarySelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return events.map(toSummary);
  }

  async detail(id: string): Promise<ModerationEventDetail> {
    const event = await this.prisma.event.findUnique({
      where: { id },
      select: eventDetailSelect,
    });
    if (!event) throw new NotFoundException('Event not found');
    return toDetail(event);
  }

  async remove(id: string, adminId: string, rawReason: string) {
    const reason = rawReason.trim();

    if (!reason || reason.length > 1000) {
      throw new BadRequestException(
        'A removal reason of 1–1000 characters is required',
      );
    }

    const { event, deliveries } = await this.prisma.$transaction(async (tx) => {
      const deliveries: NotificationDelivery[] = [];

      // Lock the event to prevent concurrent booking and removal.
      await tx.$queryRaw`SELECT id FROM events WHERE id = ${id}::uuid FOR UPDATE`;

      const current = await tx.event.findUnique({
        where: { id },
        select: { removedAt: true },
      });

      if (!current) {
        throw new NotFoundException('Event not found');
      }

      if (current.removedAt) {
        throw new ConflictException('Event has already been removed');
      }

      // Soft-delete the event.
      const removed = await tx.event.update({
        where: { id },
        data: {
          removedAt: new Date(),
          removedById: adminId,
          removalReason: reason,
        },
        select: eventDetailSelect,
      });

      // Retrieve confirmed students.
      const registrations = await tx.eventRegistration.findMany({
        where: {
          eventId: id,
          status: 'CONFIRMED',
        },
        select: {
          studentId: true,
        },
      });

      // Notify the organizer.
      const organizerNotification = await this.notifications.create(
        {
          userId: removed.organization.owner.id,
          type: NotificationType.EVENT_CANCELLED,
          title: 'Event removed',
          message: `Your event "${removed.title}" has been removed by an administrator. Reason: ${reason}`,
          eventId: removed.id,
          organizationId: removed.organizationId,
        },
        tx,
      );

      deliveries.push({
        notificationId: organizerNotification.id,
        userId: organizerNotification.userId,
      });

      // Notify confirmed students.
      for (const registration of registrations) {
        const studentNotification = await this.notifications.create(
          {
            userId: registration.studentId,
            type: NotificationType.EVENT_CANCELLED,
            title: 'Event cancelled',
            message: `The event "${removed.title}" has been removed and will no longer take place.`,
            eventId: removed.id,
            organizationId: removed.organizationId,
          },
          tx,
        );

        deliveries.push({
          notificationId: studentNotification.id,
          userId: studentNotification.userId,
        });
      }

      return {
        event: removed,
        deliveries,
      };
    });

    // Publish notifications only after the transaction commits.
    this.delivery.publish(deliveries);

    // Preserve the existing email behavior after commit.
    let emailDelivery: 'SENT' | 'FAILED' = 'SENT';

    try {
      await this.mail.sendEventRemovalEmail({
        recipient: event.organization.owner.email,
        eventTitle: event.title,
        reason,
        messageId: `<event-removal-${event.id}@younity.test>`,
      });
    } catch {
      emailDelivery = 'FAILED';
      this.logger.warn('Could not deliver an event removal email');
    }

    return { ...toDetail(event), emailDelivery };
  }
}
