import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { isUUID, validateSync } from 'class-validator';
import {
  EventFormat,
  EventStatus,
  Prisma,
  RegistrationMode,
  VerificationStatus,
} from '../generated/prisma/client.js';
import {
  MailService,
  type EventUpdateChange,
} from '../auth/mail/mail.service.js';
import { EventImagesService } from '../event-images/event-images.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateOrganizerEventDto } from './dto/create-organizer-event.dto.js';
import { UpdateOrganizerEventDto } from './dto/update-organizer-event.dto.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationDeliveryService } from '../notifications/notification-delivery.service.js';
import type { NotificationDelivery } from '../notifications/notifications.types.js';
import { NotificationType } from '../generated/prisma/enums.js';

@Injectable()
export class OrganizerEventsService {
  private readonly logger = new Logger(OrganizerEventsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
    private readonly delivery: NotificationDeliveryService,
    private readonly images: EventImagesService,
  ) { }

  async listDrafts(userId: string) {
    return { drafts: await this.listEvents(userId, { status: EventStatus.DRAFT }) };
  }

  async listPublished(userId: string, view: 'published' | 'past') {
    const now = new Date();
    const status = { in: [EventStatus.PUBLISHED, EventStatus.FULL] };
    const filter: Prisma.EventWhereInput = view === 'published'
      ? { status, endDate: { gt: now } }
      : { OR: [{ status: EventStatus.COMPLETED }, { status, endDate: { lte: now } }] };
    return { events: await this.listEvents(userId, filter, true) };
  }

  private async listEvents(
    userId: string,
    filter: Prisma.EventWhereInput,
    includeStatus = false,
  ) {
    await this.approvedOrganization(userId);
    return this.prisma.event.findMany({
      where: { ...this.ownedEvent(userId), removedAt: null, ...filter },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        title: true,
        updatedAt: true,
        startDate: true,
        format: true,
        location: true,
        imageUrl: true,
        status: includeStatus,
      },
    });
  }

  create(userId: string, dto: CreateOrganizerEventDto) {
    return this.createEvent(userId, dto, EventStatus.DRAFT);
  }

  async publish(userId: string, dto: CreateOrganizerEventDto) {
    this.validatePublication(dto);
    return this.createEvent(userId, dto, EventStatus.PUBLISHED);
  }

  private checkVersion(updatedAt: Date, version?: string) {
    if (version !== undefined && version !== JSON.stringify(updatedAt.toISOString())) {
      throw new ConflictException('Event changed. Reload before continuing.');
    }
  }

  async publishDraft(userId: string, id: string, version?: string) {
    const event = await this.findOne(userId, id);
    this.checkVersion(event.updatedAt, version);

    if (event.removedAt) {
      throw new ConflictException('Removed events cannot be published');
    }

    if (event.status !== EventStatus.DRAFT) {
      throw new ConflictException('Only draft events can be published');
    }

    this.validatePublication({
      ...event,
      startDate: event.startDate.toISOString(),
      endDate: event.endDate.toISOString(),
      registrationDeadline: event.registrationDeadline?.toISOString() ?? null,
    });

    const { saved, notification } = await this.prisma.$transaction(async (tx) => {
      const saved = await this.saveEvent(
        userId,
        event,
        { status: EventStatus.PUBLISHED },
        tx,
      );
      const notification = await this.notifications.create(
        {
          userId,
          type: NotificationType.EVENT_PUBLISHED,
          title: 'Event published',
          message: `Your event "${saved.title}" is now published.`,
          eventId: saved.id,
          organizationId: saved.organizationId,
        },
        tx,
      );
      return { saved, notification };
    });
    this.delivery.publish([
      { notificationId: notification.id, userId: notification.userId },
    ]);
    return saved;
  }

  private async withCover<T>(
    userId: string,
    url: string | null | undefined,
    write: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    if (!this.images.filenameFromUrl(url)) return write(this.prisma);
    return this.prisma.$transaction(async tx => {
      await this.images.assertAttachable(tx, userId, url);
      return write(tx);
    });
  }

  private async createEvent(
    userId: string,
    dto: CreateOrganizerEventDto,
    status: EventStatus,
  ) {
    const organization = await this.approvedOrganization(userId);
    const data = this.eventData(dto);
    this.validateDates(
      data.startDate!,
      data.endDate!,
      data.registrationDeadline,
    );

    const categoryIds = await this.validateCategoryIds(dto.categoryIds);
    const { event, deliveries } = await this.prisma.$transaction(async (tx) => {
      if (this.images.filenameFromUrl(dto.imageUrl)) {
        await this.images.assertAttachable(tx, userId, dto.imageUrl);
      }
      const event = await tx.event.create({
        data: {
          ...data,
          title: dto.title,
          description: dto.description,
          format: dto.format,
          startDate: data.startDate!,
          endDate: data.endDate!,
          registrationMode: dto.registrationMode,
          organizationId: organization.id,
          createdById: userId,
          status,
          categories: {
            create: (categoryIds ?? []).map((id) => ({
              category: { connect: { id } },
            })),
          },
        },
        include: { categories: { select: { categoryId: true } } },
      });
      const deliveries: NotificationDelivery[] = [];
      if (status === EventStatus.PUBLISHED) {
        const notification = await this.notifications.create(
          {
            userId,
            type: NotificationType.EVENT_PUBLISHED,
            title: 'Event published',
            message: `Your event "${event.title}" is now published.`,
            eventId: event.id,
            organizationId: organization.id,
          },
          tx,
        );
        deliveries.push({
          notificationId: notification.id,
          userId: notification.userId,
        });
      }
      return { event, deliveries };
    });
    this.delivery.publish(deliveries);
    return this.withCategoryIds(event);
  }

  findOne(userId: string, id: string) {
    return this.findOwnedEvent(userId, id, {});
  }

  findDraft(userId: string, id: string) {
    return this.findOwnedEvent(userId, id, { status: EventStatus.DRAFT, removedAt: null });
  }

  async replaceDraft(userId: string, id: string, dto: CreateOrganizerEventDto) {
    const draft = await this.findDraft(userId, id);
    const replacement = await this.updateData(draft, {
      title: dto.title,
      description: dto.description,
      format: dto.format,
      startDate: dto.startDate,
      endDate: dto.endDate,
      registrationMode: dto.registrationMode,
      categoryIds: dto.categoryIds ?? [],
      location: dto.location ?? null,
      onlineUrl: dto.onlineUrl ?? null,
      imageUrl: dto.imageUrl ?? null,
      registrationDeadline: dto.registrationDeadline ?? null,
      capacity: dto.capacity ?? null,
      externalRegistrationUrl: dto.externalRegistrationUrl ?? null,
    });
    return this.saveEvent(userId, draft, replacement);
  }

  private async findOwnedEvent(userId: string, id: string, filter: Prisma.EventWhereInput) {
    const event = await this.prisma.event.findFirst({
      where: { id, ...this.ownedEvent(userId), ...filter },
      include: { categories: { select: { categoryId: true } } },
    });

    if (!event) {
      throw new NotFoundException('Event not found');
    }

    return this.withCategoryIds(event);
  }

  async update(userId: string, id: string, dto: UpdateOrganizerEventDto, version?: string) {
    const event = await this.findOne(userId, id);
    this.checkVersion(event.updatedAt, version);
    if (event.status === EventStatus.PUBLISHED) {
      return this.updatePublished(userId, id, dto, version);
    }

    if (event.status !== EventStatus.DRAFT) {
      throw new ConflictException(
        'Only draft or published events can be edited',
      );
    }

    const data = await this.updateData(event, dto);
    const saved = await this.withCover(userId, dto.imageUrl, tx => this.saveEvent(userId, event, data, tx));
    if (event.imageUrl !== saved.imageUrl) await this.images.cleanupReplaced(userId, event.imageUrl, saved.imageUrl);
    return saved;
  }

  async deleteDraft(userId: string, id: string): Promise<void> {
    const { imageUrl, notification } = await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM events WHERE id = ${id}::uuid AND created_by_id = ${userId}::uuid AND status = 'DRAFT' AND removed_at IS NULL FOR UPDATE`;
        const event = await tx.event.findFirst({
          where: { id, ...this.ownedEvent(userId), removedAt: null },
          select: { status: true, imageUrl: true, title: true, organizationId: true },
        });
        if (!event) throw new NotFoundException('Event not found');
        if (event.status !== EventStatus.DRAFT) {
          throw new ConflictException('Only draft events can be deleted');
        }

        await tx.notification.updateMany({
          where: { eventId: id },
          data: { eventId: null },
        });
        await tx.eventCategory.deleteMany({ where: { eventId: id } });
        await tx.event.delete({
          where: { id, ...this.ownedEvent(userId), status: EventStatus.DRAFT, removedAt: null },
        });
        const notification = await this.notifications.create(
          {
            userId,
            type: NotificationType.EVENT_CANCELLED,
            title: 'Draft deleted',
            message: `Your draft "${event.title}" was deleted.`,
            organizationId: event.organizationId,
          },
          tx,
        );
        return { imageUrl: event.imageUrl, notification };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    if (imageUrl) await this.images.cleanupReplaced(userId, imageUrl, null);
    this.delivery.publish([
      { notificationId: notification.id, userId: notification.userId },
    ]);
  }

  private async updateData(
    event: {
      startDate: Date;
      endDate: Date;
      registrationDeadline: Date | null;
      updatedAt: Date;
    },
    dto: UpdateOrganizerEventDto,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<Prisma.EventUpdateInput> {
    const data = this.eventData(dto);
    this.validateDates(
      data.startDate ?? event.startDate,
      data.endDate ?? event.endDate,
      data.registrationDeadline !== undefined
        ? data.registrationDeadline
        : event.registrationDeadline,
    );

    const categoryIds = await this.validateCategoryIds(dto.categoryIds, db);
    return {
      ...data,
      // Every write must advance the version, including same-millisecond edits.
      updatedAt: new Date(Math.max(Date.now(), event.updatedAt.getTime() + 1)),
      ...(categoryIds === undefined
        ? {}
        : {
          categories: {
            deleteMany: {},
            create: categoryIds.map((id) => ({
              category: { connect: { id } },
            })),
          },
        }),
    };
  }

  private async updatePublished(
    userId: string,
    id: string,
    dto: UpdateOrganizerEventDto,
    version?: string,
  ) {
    const { saved, recipients, changes, previousImage, deliveries } = await this.prisma.$transaction(
      async (tx) => {
        // Use the same lock as booking reserve/cancel before reading the event.
        await tx.$queryRaw`SELECT id FROM events WHERE id = ${id}::uuid FOR UPDATE`;
        const row = await tx.event.findFirst({
          where: { id, ...this.ownedEvent(userId) },
          include: { categories: { select: { categoryId: true } } },
        });
        if (!row) throw new NotFoundException('Event not found');
        this.checkVersion(row.updatedAt, version);
        if (row.status !== EventStatus.PUBLISHED || row.removedAt) {
          throw new ConflictException(
            'Event changed; reload it before saving again',
          );
        }
        const before = this.withCategoryIds(row);
        if (dto.imageUrl !== before.imageUrl) {
          await this.images.assertAttachable(tx, userId, dto.imageUrl);
        }
        const data = await this.updateData(before, dto, tx);
        // Validate the complete resulting form, retaining omitted saved fields.
        this.validatePublication({
          ...before,
          ...Object.fromEntries(
            Object.entries(dto).filter(([, value]) => value !== undefined),
          ),
          startDate:
            dto.startDate === undefined
              ? before.startDate.toISOString()
              : dto.startDate,
          endDate:
            dto.endDate === undefined
              ? before.endDate.toISOString()
              : dto.endDate,
          registrationDeadline:
            dto.registrationDeadline === undefined
              ? (before.registrationDeadline?.toISOString() ?? null)
              : dto.registrationDeadline,
        });
        if (
          dto.capacity !== undefined &&
          dto.capacity !== row.capacity &&
          (await tx.eventRegistration.findFirst({
            where: { eventId: id, status: 'CONFIRMED' },
            select: { id: true },
          }))
        ) {
          throw new ConflictException({
            code: 'CAPACITY_LOCKED',
            message: 'Capacity is locked while the event has confirmed bookings.',
          });
        }
        const saved = await this.saveEvent(userId, before, data, tx);
        const changes: EventUpdateChange[] = [];
        for (const field of ['startDate', 'endDate'] as const) {
          if (before[field].getTime() !== saved[field].getTime()) {
            changes.push({
              field,
              before: before[field].toISOString(),
              after: saved[field].toISOString(),
            });
          }
        }
        if (before.location !== saved.location) {
          changes.push({
            field: 'location',
            before: before.location,
            after: saved.location,
          });
        }
        const hasNotificationChanges =
          changes.length > 0 ||
          before.title !== saved.title ||
          before.description !== saved.description ||
          before.format !== saved.format ||
          before.onlineUrl !== saved.onlineUrl ||
          before.imageUrl !== saved.imageUrl ||
          before.capacity !== saved.capacity ||
          before.registrationMode !== saved.registrationMode ||
          before.externalRegistrationUrl !== saved.externalRegistrationUrl ||
          before.registrationDeadline?.getTime() !==
            saved.registrationDeadline?.getTime() ||
          JSON.stringify([...before.categoryIds].sort()) !==
            JSON.stringify([...saved.categoryIds].sort());
        const eventRecipients = hasNotificationChanges
          ? await tx.eventRegistration.findMany({
              where: { eventId: id, status: 'CONFIRMED' },
              select: {
                studentId: true,
                student: { select: { email: true } },
              },
            })
          : [];
        const deliveries: NotificationDelivery[] = [];
        for (const recipient of eventRecipients) {
          const notification = await this.notifications.create(
            {
              userId: recipient.studentId,
              type: NotificationType.EVENT_UPDATED,
              title: 'Event updated',
              message: `The event "${saved.title}" has been updated. Please check the event details.`,
              eventId: saved.id,
              organizationId: saved.organizationId,
            },
            tx,
          );
          deliveries.push({
            notificationId: notification.id,
            userId: notification.userId,
          });
        }
        return {
          saved,
          recipients: changes.length === 0 ? [] : eventRecipients,
          changes,
          previousImage: before.imageUrl,
          deliveries,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );

    if (previousImage !== saved.imageUrl) await this.images.cleanupReplaced(userId, previousImage, saved.imageUrl);
    this.delivery.publish(deliveries);

    // Delivery is outside the transaction: failures must never undo a saved edit.
    for (const recipient of recipients) {
      try {
        await this.mail.sendEventUpdateEmail({
          recipient: recipient.student.email,
          eventId: saved.id,
          eventName: saved.title,
          changes,
        });
      } catch (error) {
        this.logger.error(
          `Event update email failed for event ${id}, student ${recipient.studentId}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    return saved;
  }

  private async saveEvent(
    userId: string,
    event: { id: string; updatedAt: Date; status: EventStatus },
    data: Prisma.EventUpdateInput,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    try {
      const saved = await db.event.update({
        where: {
          id: event.id,
          ...this.ownedEvent(userId),
          status: event.status,
          removedAt: null,
          updatedAt: event.updatedAt,
        },
        data,
        include: { categories: { select: { categoryId: true } } },
      });
      return this.withCategoryIds(saved);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new ConflictException(
          'Event changed; reload it before saving again',
        );
      }
      throw error;
    }
  }

  private validatePublication(dto: CreateOrganizerEventDto) {
    // Revalidate saved drafts too, including records created outside these routes.
    const errors = validateSync(plainToInstance(CreateOrganizerEventDto, dto));
    if (errors.length > 0) {
      throw new BadRequestException(
        errors.flatMap((error) => Object.values(error.constraints ?? {})),
      );
    }

    const startDate = new Date(dto.startDate);
    this.validateDates(
      startDate,
      new Date(dto.endDate),
      dto.registrationDeadline ? new Date(dto.registrationDeadline) : null,
    );
    if (startDate.getTime() <= Date.now()) {
      throw new BadRequestException(
        'startDate must be in the future to publish an event',
      );
    }
    if (
      (dto.format === EventFormat.IN_PERSON ||
        dto.format === EventFormat.HYBRID) &&
      !dto.location?.trim()
    ) {
      throw new BadRequestException(
        'location is required for in-person and hybrid events',
      );
    }
    if (
      (dto.format === EventFormat.ONLINE ||
        dto.format === EventFormat.HYBRID) &&
      !dto.onlineUrl
    ) {
      throw new BadRequestException(
        'onlineUrl is required for online and hybrid events',
      );
    }
    if (
      dto.registrationMode === RegistrationMode.AUTOMATIC &&
      !dto.registrationDeadline
    ) {
      throw new BadRequestException(
        'registrationDeadline is required for automatic registration',
      );
    }
    if (!dto.categoryIds?.length) {
      throw new BadRequestException(
        'categoryIds must contain at least one category to publish an event',
      );
    }
    if (
      dto.registrationMode === RegistrationMode.EXTERNAL &&
      !dto.externalRegistrationUrl
    ) {
      throw new BadRequestException(
        'externalRegistrationUrl is required for external registration',
      );
    }
  }

  private async validateCategoryIds(
    categoryIds?: string[],
    db: Prisma.TransactionClient = this.prisma,
  ) {
    if (categoryIds === undefined) return undefined;
    if (
      !Array.isArray(categoryIds) ||
      categoryIds.some((id) => typeof id !== 'string' || !isUUID(id))
    ) {
      throw new BadRequestException(
        'categoryIds must be an array of valid UUIDs',
      );
    }
    const ids = categoryIds.map((id) => id.toLowerCase());
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('categoryIds must contain distinct UUIDs');
    }
    if (ids.length > 0) {
      const categories = await db.category.findMany({
        where: { id: { in: ids } },
        select: { id: true },
      });
      if (categories.length !== ids.length) {
        throw new BadRequestException(
          'categoryIds contains an unknown category',
        );
      }
    }
    return ids;
  }

  private withCategoryIds<T extends { categories: { categoryId: string }[] }>(
    event: T,
  ) {
    const { categories, ...fields } = event;
    return {
      ...fields,
      categoryIds: categories.map((link) => link.categoryId),
    };
  }

  private async approvedOrganization(userId: string) {
    const organization = await this.prisma.organization.findFirst({
      where: {
        ownerId: userId,
        verificationStatus: VerificationStatus.APPROVED,
      },
      select: { id: true },
    });
    if (!organization) {
      throw new ForbiddenException('An approved organization is required');
    }
    return organization;
  }

  private ownedEvent(userId: string) {
    return {
      createdById: userId,
      organization: {
        ownerId: userId,
        verificationStatus: VerificationStatus.APPROVED,
      },
    };
  }

  private eventData(dto: UpdateOrganizerEventDto) {
    // Explicit fields prevent clients from setting ownership or publication status.
    return {
      title: dto.title,
      description: dto.description,
      format: dto.format,
      location: dto.location,
      onlineUrl: dto.onlineUrl,
      imageUrl: dto.imageUrl,
      startDate:
        dto.startDate === undefined ? undefined : new Date(dto.startDate),
      endDate: dto.endDate === undefined ? undefined : new Date(dto.endDate),
      registrationDeadline:
        dto.registrationDeadline === undefined
          ? undefined
          : dto.registrationDeadline === null
            ? null
            : new Date(dto.registrationDeadline),
      capacity: dto.capacity,
      registrationMode: dto.registrationMode,
      externalRegistrationUrl: dto.externalRegistrationUrl,
    };
  }

  private validateDates(
    startDate: Date,
    endDate: Date,
    deadline?: Date | null,
  ) {
    if (endDate <= startDate) {
      throw new BadRequestException('endDate must be after startDate');
    }
    if (deadline && deadline > startDate) {
      throw new BadRequestException(
        'registrationDeadline must not be after startDate',
      );
    }
  }
}
