import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  EventStatus,
  UserRole,
  UserStatus,
} from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { canJoinOnline, ticketDenial } from './booking-eligibility.js';
import type { ListParticipantsDto } from './list-participants.dto.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationType } from '../generated/prisma/enums.js';
import { NotificationDeliveryService } from '../notifications/notification-delivery.service.js';
import type { NotificationDelivery } from '../notifications/notifications.types.js';

const bookingSelect = { id: true, status: true } as const;
const publicEvent = {
  status: { in: [EventStatus.PUBLISHED, EventStatus.FULL] },
  removedAt: null,
};

@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly notifications: NotificationsService,
    private readonly delivery: NotificationDeliveryService,
  ) {}

  async listOwnBookings(user: AuthenticatedUser) {
    await this.requireStudent(user);
    const registrations = await this.prisma.eventRegistration.findMany({
      where: { studentId: user.id },
      orderBy: [{ registeredAt: 'desc' }, { id: 'asc' }],
      select: {
        ...bookingSelect,
        eventId: true,
        event: {
          select: {
            title: true,
            organization: { select: { orgName: true } },
            imageUrl: true,
            startDate: true,
            format: true,
            removedAt: true,
            status: true,
            onlineUrl: true,
            registrationMode: true,
          },
        },
      },
    });
    return {
      items: registrations.map(({ id, eventId, status, event }) => ({
        id,
        eventId,
        status,
        title: event.title,
        organizerName: event.organization.orgName,
        imageUrl: event.removedAt ? null : event.imageUrl,
        startDate: event.startDate,
        format: event.format,
        eventRemoved: Boolean(event.removedAt),
        canDownloadTicket: !ticketDenial(event, status),
        canJoinOnline: canJoinOnline(event, status),
      })),
    };
  }

  async getOwnBooking(user: AuthenticatedUser, eventId: string) {
    await this.requireStudent(user);
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, ...publicEvent },
      select: {
        registrations: {
          where: {
            studentId: user.id,
            status: { in: ['CONFIRMED', 'CANCELLED'] },
          },
          select: { ...bookingSelect, attendance: { select: { id: true } } },
        },
      },
    });
    if (!event) throw new NotFoundException('Event not found');
    const [registration] = event.registrations;
    if (!registration) return { booking: null };
    const { attendance, ...booking } = registration;
    return { booking: { ...booking, ...(attendance && { checkedIn: true }) } };
  }

  async getJoinLink(user: AuthenticatedUser, eventId: string) {
    await this.requireStudent(user);
    const booking = await this.prisma.eventRegistration.findUnique({
      where: { studentId_eventId: { studentId: user.id, eventId } },
      select: {
        status: true,
        event: {
          select: {
            status: true,
            removedAt: true,
            format: true,
            onlineUrl: true,
          },
        },
      },
    });
    if (!booking || !canJoinOnline(booking.event, booking.status)) {
      throw new NotFoundException('Online joining is unavailable');
    }
    return { onlineUrl: booking.event.onlineUrl };
  }

  async changeBooking(
    user: AuthenticatedUser,
    eventId: string,
    action: 'reserve' | 'cancel',
  ) {
    await this.requireStudent(user);

    const deliveries: NotificationDelivery[] = [];

    try {
      const result = await this.prisma.$transaction(
        async (tx) => {
          // Serialize registration mutations and Event updates for this event.
          await tx.$queryRaw`SELECT id FROM events WHERE id = ${eventId}::uuid FOR UPDATE`;
          const event = await tx.event.findFirst({
            where: { id: eventId, ...publicEvent },
            select: {
              capacity: true,
              registrationMode: true,
              registrationDeadline: true,
              status: true,
              title: true,
              organizationId: true,
              organization: {
                select: {
                  ownerId: true,
                },
              },
            },
          });
          if (!event) throw new NotFoundException('Event not found');
          if (event.registrationMode !== 'AUTOMATIC') {
            throw new ConflictException('Event uses external registration');
          }
          if (
            !event.registrationDeadline ||
            event.registrationDeadline.getTime() <= Date.now()
          ) {
            throw new ConflictException('Registration is closed');
          }

          const where = { studentId_eventId: { studentId: user.id, eventId } };
          const existing = await tx.eventRegistration.findUnique({
            where,
            select: { ...bookingSelect, attendance: { select: { id: true } } },
          });
          if (action === 'cancel') {
            if (!existing) throw new NotFoundException('Booking not found');

            if (existing.attendance) {
              throw new ConflictException('Checked-in bookings cannot be cancelled');
            }

            if (existing.status !== 'CONFIRMED') {
              throw new ConflictException(
                'Only confirmed bookings can be cancelled',
              );
            }

            const booking = await tx.eventRegistration.update({
              where,
              data: { status: 'CANCELLED' },
              select: bookingSelect,
            });

            const studentNotification = await this.notifications.create(
              {
                userId: user.id,
                type: NotificationType.REGISTRATION_CANCELLED,
                title: 'Booking cancelled',
                message: `Your booking for "${event.title}" was cancelled.`,
                eventId,
                organizationId: event.organizationId,
              },
              tx,
            );

            const organizerNotification = await this.notifications.create(
              {
                userId: event.organization.ownerId,
                type: NotificationType.REGISTRATION_CANCELLED,
                title: 'Booking cancelled',
                message: `A student cancelled their booking for "${event.title}".`,
                eventId,
                organizationId: event.organizationId,
              },
              tx,
            );

            deliveries.push(
              {
                notificationId: studentNotification.id,
                userId: studentNotification.userId,
              },
              {
                notificationId: organizerNotification.id,
                userId: organizerNotification.userId,
              },
            );

            return { booking };
          }

          if (existing && existing.status !== 'CANCELLED') {
            throw new ConflictException('Booking already exists');
          }

          if (
            event.status === 'FULL' ||
            (event.capacity !== null &&
              (await tx.eventRegistration.count({
                where: { eventId, status: 'CONFIRMED' },
              })) >= event.capacity)
          ) {
            throw new ConflictException('Event is full');
          }

          const booking = existing
            ? await tx.eventRegistration.update({
                where,
                data: { status: 'CONFIRMED', cancellationReason: null },
                select: bookingSelect,
              })
            : await tx.eventRegistration.create({
                data: { eventId, studentId: user.id, status: 'CONFIRMED' },
                select: bookingSelect,
              });

          const studentNotification = await this.notifications.create(
            {
              userId: user.id,
              type: NotificationType.REGISTRATION_CONFIRMED,
              title: 'Booking confirmed',
              message: `Your booking for "${event.title}" is confirmed.`,
              eventId,
              organizationId: event.organizationId,
            },
            tx,
          );

          const organizerNotification = await this.notifications.create(
            {
              userId: event.organization.ownerId,
              type: NotificationType.REGISTRATION_CONFIRMED,
              title: 'New booking',
              message: `A student booked "${event.title}".`,
              eventId,
              organizationId: event.organizationId,
            },
            tx,
          );

          deliveries.push(
            {
              notificationId: studentNotification.id,
              userId: studentNotification.userId,
            },
            {
              notificationId: organizerNotification.id,
              userId: organizerNotification.userId,
            },
          );

          return { booking };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );

      this.delivery.publish(deliveries);

      return result;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002')
          throw new ConflictException('Booking already exists');
        if (error.code === 'P2034') {
          throw new ConflictException(
            'Booking changed concurrently. Reload and try again',
          );
        }
      }
      throw error;
    }
  }

  async listParticipants(
    userId: string,
    { status, eventId, page, pageSize }: ListParticipantsDto,
  ) {
    const where = {
      status,
      ...(eventId === undefined ? {} : { eventId }),
      event: {
        createdById: userId,
        organization: {
          ownerId: userId,
          verificationStatus: 'APPROVED' as const,
        },
      },
    };
    return this.prisma.$transaction(
      async (tx) => {
        const total = await tx.eventRegistration.count({ where });
        if (page > Math.ceil(total / pageSize)) {
          return { items: [], page, pageSize, total };
        }
        const rows = await tx.eventRegistration.findMany({
          where,
          orderBy: [{ registeredAt: 'desc' }, { id: 'asc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: {
            id: true,
            eventId: true,
            registeredAt: true,
            status: true,
            cancellationReason: true,
            attendance: { select: { checkedInAt: true } },
            event: { select: { title: true } },
            student: {
              select: { firstName: true, lastName: true, email: true },
            },
          },
        });
        const items = rows.map(({ event, student, attendance, ...row }) => ({
          checkedInAt: attendance?.checkedInAt ?? null,
          ...row,
          eventTitle: event.title,
          participantName: [student.firstName, student.lastName]
            .join(' ')
            .trim(),
          email: student.email,
        }));
        return { items, page, pageSize, total };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  private async requireStudent(user: AuthenticatedUser) {
    // RolesGuard also supports organizer fallback for shared onboarding routes.
    if (user.role !== UserRole.STUDENT || user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException();
    }
    if (!(await this.auth.getStudentOnboarding(user.id)).complete) {
      throw new ForbiddenException(
        'Complete student onboarding before managing bookings',
      );
    }
  }
}
