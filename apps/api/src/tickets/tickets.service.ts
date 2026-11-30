import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Event, EventRegistration } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { renderTicket } from './ticket-pdf.js';
import { TicketToken } from './ticket-token.js';
import { attendanceSelect, recordAttendance } from './tickets-persistence.js';

const eventSelect = {
  id: true,
  title: true,
  format: true,
  location: true,
  startDate: true,
  endDate: true,
  removedAt: true,
  status: true,
  registrationMode: true,
  organization: { select: { orgName: true } },
} satisfies Prisma.EventSelect;

const bookingNotFound = () =>
  new NotFoundException({
    code: 'BOOKING_NOT_FOUND',
    message: 'Booking not found.',
  });
const eventNotFound = () =>
  new NotFoundException({
    code: 'EVENT_NOT_FOUND',
    message: 'Event not found.',
  });
const invalidTicket = () =>
  new BadRequestException({
    code: 'INVALID_TICKET',
    message: 'Ticket is invalid for this event.',
  });

@Injectable()
export class TicketsService {
  private readonly tokens: TicketToken;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    config: ConfigService,
  ) {
    this.tokens = new TicketToken(config.getOrThrow<string>('JWT_SECRET'));
  }

  async download(user: AuthenticatedUser, bookingId: string) {
    if (
      user.role !== 'STUDENT' ||
      user.status !== 'ACTIVE' ||
      !(await this.auth.getStudentOnboarding(user.id)).complete
    ) {
      throw new ForbiddenException({
        code: 'STUDENT_INELIGIBLE',
        message:
          'An active student account with completed onboarding is required.',
      });
    }

    const booking = await this.prisma.$transaction(
      async (tx) => {
        const where = { id: bookingId, studentId: user.id };
        const reference = await tx.eventRegistration.findFirst({
          where,
          select: { eventId: true },
        });
        if (!reference) throw bookingNotFound();
        await lockEvent(tx, reference.eventId);

        const current = await tx.eventRegistration.findFirst({
          where: { ...where, eventId: reference.eventId },
          select: {
            id: true,
            status: true,
            student: { select: { firstName: true, lastName: true } },
            event: { select: eventSelect },
          },
        });
        if (!current) throw bookingNotFound();
        requireEligible(current.event, current.status);
        return current;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );

    const { event, student } = booking;
    return renderTicket(
      {
        ...event,
        id: booking.id,
        organizer: event.organization.orgName,
        attendee: [student.firstName, student.lastName].join(' ').trim(),
      },
      event.format === 'ONLINE'
        ? undefined
        : this.tokens.issue(booking.id, event.id),
    );
  }

  async checkIn(userId: string, eventId: string, token: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await lockEvent(tx, eventId);
        const now = Date.now();
        const event = await tx.event.findFirst({
          where: {
            id: eventId,
            createdById: userId,
            organization: { ownerId: userId, verificationStatus: 'APPROVED' },
          },
          select: {
            id: true,
            status: true,
            registrationMode: true,
            format: true,
            startDate: true,
            endDate: true,
            removedAt: true,
          },
        });
        if (!event) throw eventNotFound();

        const ticket = this.tokens.verify(token);
        if (!ticket || ticket.eventId !== event.id) throw invalidTicket();
        const booking = await tx.eventRegistration.findFirst({
          where: { id: ticket.bookingId, eventId: event.id },
          select: { id: true, status: true },
        });
        if (!booking) throw invalidTicket();
        requireEligible(event, booking.status);
        if (event.format === 'ONLINE') {
          throw new ConflictException({
            code: 'CHECK_IN_UNAVAILABLE',
            message: 'This event has no physical check-in.',
          });
        }

        const existing = await tx.attendance.findUnique({
          where: { bookingId: booking.id },
          select: attendanceSelect,
        });
        if (existing) {
          return {
            result: 'ALREADY_CHECKED_IN' as const,
            attendance: { ...existing, eventId: event.id },
          };
        }
        if (now < event.startDate.getTime() - 60 * 60 * 1000) {
          throw new ConflictException({
            code: 'CHECK_IN_NOT_OPEN',
            message: 'Check-in opens 60 minutes before the event starts.',
          });
        }
        if (now >= event.endDate.getTime()) {
          throw new ConflictException({
            code: 'CHECK_IN_CLOSED',
            message: 'Check-in closed when the event ended.',
          });
        }

        const { result, attendance } = await recordAttendance(
          tx,
          booking.id,
          userId,
        );
        return { result, attendance: { ...attendance, eventId: event.id } };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}

async function lockEvent(tx: Prisma.TransactionClient, eventId: string) {
  await tx.$queryRaw`SELECT id FROM events WHERE id = ${eventId}::uuid FOR UPDATE`;
}

function requireEligible(
  event: Pick<Event, 'removedAt' | 'status' | 'registrationMode'>,
  status: EventRegistration['status'],
) {
  if (event.removedAt) {
    throw new ConflictException({
      code: 'EVENT_REMOVED',
      message: 'This event was removed.',
    });
  }
  if (status === 'CANCELLED') {
    throw new ConflictException({
      code: 'BOOKING_CANCELLED',
      message: 'This booking was cancelled.',
    });
  }
  if (status !== 'CONFIRMED') {
    throw new ConflictException({
      code: 'BOOKING_NOT_CONFIRMED',
      message: 'This booking is awaiting confirmation or was rejected.',
    });
  }
  if (
    event.registrationMode !== 'AUTOMATIC' ||
    (event.status !== 'PUBLISHED' && event.status !== 'FULL')
  ) {
    throw new ConflictException({
      code: 'EVENT_INELIGIBLE',
      message: 'Tickets are unavailable for this event.',
    });
  }
}
