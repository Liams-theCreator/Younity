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
  organization: {
    select: {
      orgName: true,
      owner: { select: { email: true } },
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
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MailService) private readonly mail: MailService,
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

    const event = await this.prisma.$transaction(async (tx) => {
      // Bookings and attendance use this same row lock, so the removal becomes
      // the clear winner or loser against in-flight event actions.
      await tx.$queryRaw`SELECT id FROM events WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await tx.event.findUnique({
        where: { id },
        select: { removedAt: true },
      });
      if (!current) throw new NotFoundException('Event not found');
      if (current.removedAt) {
        throw new ConflictException('Event has already been removed');
      }
      return tx.event.update({
        where: { id },
        data: {
          removedAt: new Date(),
          removedById: adminId,
          removalReason: reason,
        },
        select: eventDetailSelect,
      });
    });

    let emailDelivery: 'SENT' | 'FAILED' = 'SENT';
    try {
      await this.mail.sendEventRemovalEmail({
        recipient: event.organization.owner.email,
        eventTitle: event.title,
        reason,
        messageId: `<event-removal-${event.id}@younity.test>`,
      });
    } catch {
      // The moderation write is committed before SMTP is attempted. Mail
      // trouble must not restore an event that was removed successfully.
      emailDelivery = 'FAILED';
      this.logger.warn('Could not deliver an event removal email');
    }

    return { ...toDetail(event), emailDelivery };
  }
}
