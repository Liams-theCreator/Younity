import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { MailService } from '../auth/mail/mail.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { NotificationDeliveryService } from '../notifications/notification-delivery.service.js';
import type { CreateNotificationInput } from '../notifications/notifications.types.js';
import { OrganizerEventsService } from './organizer-events.service.js';

describe('OrganizerEventsService', () => {
  let service: OrganizerEventsService;

  const mail = {
    sendEventUpdateEmail: vi.fn(),
  };

  const notifications = {
    create: vi.fn(),
  };

  const delivery = {
    publish: vi.fn(),
  };
  const prisma = {
    organization: { findFirst: vi.fn() },
    category: { findMany: vi.fn() },
    event: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  };
  const categoryId = 'a7495653-79c3-4fd2-98f5-84f92aa5e2da';
  const otherCategoryId = 'b7495653-79c3-4fd2-98f5-84f92aa5e2da';
  const include = { categories: { select: { categoryId: true } } };
  const dto = {
    title: 'Campus event',
    description: 'A student event',
    format: 'ONLINE' as const,
    startDate: '2026-12-01T10:00:00.000Z',
    endDate: '2026-12-01T12:00:00.000Z',
    registrationMode: 'AUTOMATIC' as const,
  };
  const eventFixture = {
    id: 'event',
    organizationId: 'organization',
    ...dto,
    startDate: new Date(dto.startDate),
    endDate: new Date(dto.endDate),
    registrationDeadline: new Date('2026-11-30T10:00:00Z'),
    updatedAt: new Date('2026-11-24T10:00:00Z'),
    status: 'DRAFT',
    categories: [],
  } satisfies Partial<Prisma.EventGetPayload<{ include: typeof include }>>;
  const response = { ...eventFixture, categoryIds: [] as string[] };
  // Category links are internal; the public response adds only categoryIds.
  const { categories: _categories, ...savedEvent } = response;

  beforeEach(() => {
    vi.resetAllMocks();

    prisma.$transaction.mockImplementation(async (work) => work(prisma));

    let notificationSequence = 0;

    notifications.create.mockImplementation(
      async (input: CreateNotificationInput) => ({
        id: `notification-${++notificationSequence}`,
        userId: input.userId,
      }),
    );

    service = new OrganizerEventsService(
      prisma as unknown as PrismaService,
      mail as unknown as MailService,
      notifications as unknown as NotificationsService,
      delivery as unknown as NotificationDeliveryService,
    );

    prisma.organization.findFirst.mockResolvedValue({
      id: 'organization',
    });

    prisma.event.findFirst.mockResolvedValue(eventFixture);

    prisma.category.findMany.mockResolvedValue([{ id: categoryId }]);
  });

  it('splits public events at their end date and scopes both lists to the approved owner', async () => {
    prisma.event.findMany.mockResolvedValue([]);
    const statuses = { in: ['PUBLISHED', 'FULL'] };
    const owner = {
      createdById: 'owner',
      organization: { ownerId: 'owner', verificationStatus: 'APPROVED' },
    };
    await expect(service.listPublished('owner', 'published')).resolves.toEqual({
      events: [],
    });
    await expect(service.listPublished('owner', 'past')).resolves.toEqual({
      events: [],
    });
    expect(prisma.event.findMany.mock.calls[0]![0].where).toEqual({
      ...owner,
      removedAt: null,
      status: statuses,
      endDate: { gt: expect.any(Date) },
    });
    expect(prisma.event.findMany.mock.calls[1]![0].where).toEqual({
      ...owner,
      removedAt: null,
      OR: [
        { status: 'COMPLETED' },
        { status: statuses, endDate: { lte: expect.any(Date) } },
      ],
    });
  });

  it('persists a draft with server-derived owner and organization', async () => {
    prisma.event.create.mockResolvedValue(eventFixture);
    expect(await service.create('owner', dto)).toEqual(savedEvent);
    expect(prisma.organization.findFirst).toHaveBeenCalledWith({
      where: { ownerId: 'owner', verificationStatus: 'APPROVED' },
      select: { id: true },
    });
    expect(prisma.event.create).toHaveBeenCalledWith({
      include,
      data: expect.objectContaining({
        ...dto,
        startDate: eventFixture.startDate,
        endDate: eventFixture.endDate,
        createdById: 'owner',
        organizationId: 'organization',
        status: 'DRAFT',
      }),
    });
  });

  it('rejects creation without an approved organization', async () => {
    prisma.organization.findFirst.mockResolvedValue(null);
    await expect(service.create('owner', dto)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(prisma.event.create).not.toHaveBeenCalled();
  });

  it.each(['read', 'update', 'publish'])(
    'returns 404 for a missing or another organizer’s event on %s',
    async (action) => {
      prisma.event.findFirst.mockResolvedValue(null);
      await expect(
        action === 'read'
          ? service.findOne('owner', 'event')
          : action === 'update'
            ? service.update('owner', 'event', { title: 'Changed' })
            : service.publishDraft('owner', 'event'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.event.findFirst).toHaveBeenCalledWith({
        include,
        where: {
          id: 'event',
          createdById: 'owner',
          organization: { ownerId: 'owner', verificationStatus: 'APPROVED' },
        },
      });
      expect(prisma.event.update).not.toHaveBeenCalled();
    },
  );

  it('preserves omitted fields, clears nullable fields, and returns the updated event', async () => {
    const saved = {
      ...eventFixture,
      title: 'Changed',
      registrationDeadline: null,
    };
    prisma.event.update.mockResolvedValue(saved);
    expect(
      await service.update('owner', 'event', {
        title: 'Changed',
        registrationDeadline: null,
      }),
    ).toEqual({ ...savedEvent, title: 'Changed', registrationDeadline: null });
    expect(prisma.event.update).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: 'event',
        createdById: 'owner',
        status: 'DRAFT',
        updatedAt: eventFixture.updatedAt,
      }),
      include,
      data: expect.objectContaining({
        title: 'Changed',
        description: undefined,
        registrationDeadline: null,
      }),
    });
  });

  it.each(['PENDING_REVIEW', 'FULL', 'CANCELLED', 'COMPLETED'])(
    'blocks editing an event with status %s',
    async (status) => {
      prisma.event.findFirst.mockResolvedValue({ ...eventFixture, status });
      await expect(
        service.update('owner', 'event', { title: 'Changed' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.event.update).not.toHaveBeenCalled();
    },
  );

  it('validates dates on creation', async () => {
    await expect(
      service.create('owner', { ...dto, endDate: dto.startDate }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.event.create).not.toHaveBeenCalled();
  });

  it.each([
    { startDate: '2026-12-02T10:00:00Z' },
    { endDate: '2026-12-01T09:00:00Z' },
    { registrationDeadline: '2026-12-01T11:00:00Z' },
    { startDate: '2026-11-29T10:00:00Z' },
  ])('validates partial dates against persisted fields: %j', async (fields) => {
    await expect(
      service.update('owner', 'event', fields),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.event.update).not.toHaveBeenCalled();
  });

  it('returns a conflict if the draft changes during an update', async () => {
    prisma.event.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Record not found', {
        code: 'P2025',
        clientVersion: '7.10.0',
      }),
    );
    await expect(
      service.update('owner', 'event', { title: 'Changed' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('propagates unexpected database errors', async () => {
    const error = new Error('Database unavailable');
    prisma.event.update.mockRejectedValue(error);
    await expect(
      service.update('owner', 'event', { title: 'Changed' }),
    ).rejects.toBe(error);
  });

  it('loads saved category IDs without exposing internal relation objects', async () => {
    prisma.event.findFirst.mockResolvedValue({
      ...eventFixture,
      categories: [{ categoryId }],
    });
    expect(await service.findOne('owner', 'event')).toEqual({
      ...savedEvent,
      categoryIds: [categoryId],
    });
  });

  it.each([
    { categoryIds: undefined },
    { categoryIds: [] },
    { categoryIds: [categoryId] },
    { categoryIds: [otherCategoryId] },
  ])(
    'handles PATCH category omission, clearing and replacement: %j',
    async ({ categoryIds }) => {
      prisma.event.findFirst.mockResolvedValue({
        ...eventFixture,
        categories: [{ categoryId }],
      });
      prisma.category.findMany.mockResolvedValue(
        (categoryIds ?? []).map((id) => ({ id })),
      );
      const expectedIds = categoryIds ?? [categoryId];
      prisma.event.update.mockResolvedValue({
        ...eventFixture,
        categories: expectedIds.map((id) => ({ categoryId: id })),
      });
      expect(
        await service.update(
          'owner',
          'event',
          categoryIds === undefined ? { title: 'Changed' } : { categoryIds },
        ),
      ).toMatchObject({ categoryIds: expectedIds });
      const { data, where } = prisma.event.update.mock.calls[0]![0];
      expect(where).toMatchObject({
        status: 'DRAFT',
        updatedAt: eventFixture.updatedAt,
      });
      if (categoryIds === undefined) {
        expect(data).not.toHaveProperty('categories');
        expect(prisma.category.findMany).not.toHaveBeenCalled();
      } else {
        expect(data.updatedAt.getTime()).toBeGreaterThan(
          eventFixture.updatedAt.getTime(),
        );
        expect(data.categories).toEqual({
          deleteMany: {},
          create: categoryIds.map((id) => ({ category: { connect: { id } } })),
        });
      }
    },
  );

  it.each([
    { categoryIds: [categoryId, categoryId] },
    { categoryIds: ['invalid'] },
    { categoryIds: [otherCategoryId] },
  ])(
    'rejects invalid draft categories without writing fields or links: %j',
    async ({ categoryIds }) => {
      prisma.category.findMany.mockResolvedValue([]);
      await expect(
        service.create('owner', { ...dto, categoryIds }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.update('owner', 'event', { title: 'Changed', categoryIds }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.event.create).not.toHaveBeenCalled();
      expect(prisma.event.update).not.toHaveBeenCalled();
    },
  );

  describe('draft deletion', () => {
    const tx = {
      $queryRaw: vi.fn(),
      event: { findFirst: vi.fn(), delete: vi.fn() },
      eventCategory: { deleteMany: vi.fn() },
      notification: { updateMany: vi.fn() },
    };

    beforeEach(() => {
      prisma.$transaction.mockImplementation(async (work) => work(tx));
      tx.event.findFirst.mockResolvedValue({
        status: 'DRAFT',
        title: 'Campus event',
        organizationId: 'organization',
      });
    });

    it('locks before reading and deletes category links before the guarded event delete', async () => {
      await expect(
        service.deleteDraft('owner', 'event'),
      ).resolves.toBeUndefined();
      expect(prisma.$transaction).toHaveBeenCalledExactlyOnceWith(
        expect.any(Function),
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        },
      );
      expect(tx.$queryRaw).toHaveBeenCalledWith(
        ['SELECT id FROM events WHERE id = ', '::uuid FOR UPDATE'],
        'event',
      );
      const ownership = {
        createdById: 'owner',
        organization: { ownerId: 'owner', verificationStatus: 'APPROVED' },
      };
      expect(tx.event.findFirst).toHaveBeenCalledWith({
        where: { id: 'event', ...ownership },
        select: {
          status: true,
          title: true,
          organizationId: true,
        },
      });
      expect(tx.notification.updateMany).toHaveBeenCalledWith({
        where: { eventId: 'event' },
        data: { eventId: null },
      });

      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'owner',
          type: 'EVENT_CANCELLED',
          title: 'Draft deleted',
          organizationId: 'organization',
        }),
        tx,
      );

      expect(tx.eventCategory.deleteMany).toHaveBeenCalledWith({
        where: { eventId: 'event' },
      });
      expect(tx.event.delete).toHaveBeenCalledWith({
        where: { id: 'event', ...ownership, status: 'DRAFT' },
      });
      expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
        tx.event.findFirst.mock.invocationCallOrder[0]!,
      );
      expect(
        tx.eventCategory.deleteMany.mock.invocationCallOrder[0],
      ).toBeLessThan(tx.event.delete.mock.invocationCallOrder[0]!);
      expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
    });

    it('returns 404 without deleting anything when the owned approved event is not found', async () => {
      tx.event.findFirst.mockResolvedValue(null);
      await expect(
        service.deleteDraft('owner', 'event'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(tx.eventCategory.deleteMany).not.toHaveBeenCalled();
      expect(tx.event.delete).not.toHaveBeenCalled();
    });

    it.each(['PUBLISHED', 'PENDING_REVIEW', 'FULL', 'CANCELLED', 'COMPLETED'])(
      'returns 409 without deleting anything for status %s',
      async (status) => {
        tx.event.findFirst.mockResolvedValue({ status });
        await expect(
          service.deleteDraft('owner', 'event'),
        ).rejects.toBeInstanceOf(ConflictException);
        expect(tx.eventCategory.deleteMany).not.toHaveBeenCalled();
        expect(tx.event.delete).not.toHaveBeenCalled();
      },
    );

    it('rejects the transaction if the final guarded deletion fails', async () => {
      const error = new Prisma.PrismaClientKnownRequestError(
        'Record not found',
        {
          code: 'P2025',
          clientVersion: '7.10.0',
        },
      );
      tx.event.delete.mockRejectedValue(error);
      await expect(service.deleteDraft('owner', 'event')).rejects.toBe(error);
      expect(tx.eventCategory.deleteMany).toHaveBeenCalledOnce();
      expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
    });
  });

  describe('published edits', () => {
    const published = {
      ...eventFixture,
      status: 'PUBLISHED' as const,
      format: 'IN_PERSON' as const,
      location: 'Old hall',
      categories: [{ categoryId }],
    };
    const tx = {
      $queryRaw: vi.fn(),
      event: { findFirst: vi.fn(), update: vi.fn() },
      category: { findMany: vi.fn() },
      eventRegistration: { findMany: vi.fn() },
    };
    const recipients = [
      { studentId: 'student-1', student: { email: 'one@example.test' } },
      { studentId: 'student-2', student: { email: 'two@example.test' } },
    ];
    let committed: boolean;

    beforeEach(() => {
      vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-24T10:00:00Z'));
      committed = false;
      prisma.event.findFirst.mockResolvedValue(published);
      tx.event.findFirst.mockResolvedValue(published);
      tx.event.update.mockResolvedValue(published);
      tx.eventRegistration.findMany.mockResolvedValue(recipients);
      prisma.$transaction.mockImplementation(async (work) => {
        const result = await work(tx);

        expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
        expect(delivery.publish).not.toHaveBeenCalled();

        committed = true;

        return result;
      });

      mail.sendEventUpdateEmail.mockImplementation(async () => {
        expect(committed).toBe(true);
      });

      delivery.publish.mockImplementation(() => {
        expect(committed).toBe(true);
      });
      mail.sendEventUpdateEmail.mockImplementation(async () => {
        expect(committed).toBe(true);
      });
    });

    afterEach(() => vi.restoreAllMocks());
    it('does not publish notifications when the transaction fails to commit', async () => {
      tx.event.update.mockResolvedValue({
        ...published,
        location: 'New hall',
      });

      const error = new Error('Transaction commit failed');

      prisma.$transaction.mockImplementation(async (work) => {
        await work(tx);

        expect(notifications.create).toHaveBeenCalledTimes(2);
        expect(delivery.publish).not.toHaveBeenCalled();

        throw error;
      });

      await expect(
        service.update('owner', 'event', {
          location: 'New hall',
        }),
      ).rejects.toBe(error);

      expect(delivery.publish).not.toHaveBeenCalled();
      expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
    });
    it('does not deliver notifications for an unchanged event', async () => {
      await service.update('owner', 'event', {});

      expect(notifications.create).not.toHaveBeenCalled();

      expect(delivery.publish).toHaveBeenCalledExactlyOnceWith([]);

      expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
    });

    it.each([
      ['startDate', '2026-12-01T11:00:00.000Z'],
      ['endDate', '2026-12-01T13:00:00.000Z'],
      ['location', 'New hall'],
    ] as const)(
      'notifies each confirmed student after a saved %s change commits',
      async (field, value) => {
        const saved = {
          ...published,
          [field]: field === 'location' ? value : new Date(value),
        };
        tx.event.update.mockResolvedValue(saved);
        const result = await service.update('owner', 'event', {
          [field]: value,
        });
        expect(result).toMatchObject({
          [field]: saved[field],
          status: 'PUBLISHED',
        });
        expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        });
        expect(tx.$queryRaw).toHaveBeenCalledWith(
          ['SELECT id FROM events WHERE id = ', '::uuid FOR UPDATE'],
          'event',
        );
        expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
          tx.event.findFirst.mock.invocationCallOrder[0]!,
        );
        expect(tx.event.findFirst).toHaveBeenCalledWith({
          include,
          where: {
            id: 'event',
            createdById: 'owner',
            organization: { ownerId: 'owner', verificationStatus: 'APPROVED' },
          },
        });
        expect(tx.eventRegistration.findMany).toHaveBeenCalledExactlyOnceWith({
          where: { eventId: 'event', status: 'CONFIRMED' },
          select: { studentId: true, student: { select: { email: true } } },
        });
        expect(notifications.create).toHaveBeenCalledTimes(2);

        expect(delivery.publish).toHaveBeenCalledExactlyOnceWith([
          {
            notificationId: 'notification-1',
            userId: 'student-1',
          },
          {
            notificationId: 'notification-2',
            userId: 'student-2',
          },
        ]);

        for (const recipient of recipients) {
          expect(notifications.create).toHaveBeenCalledWith(
            expect.objectContaining({
              userId: recipient.studentId,
              type: 'EVENT_UPDATED',
              eventId: 'event',
            }),
            tx,
          );
        }

        expect(mail.sendEventUpdateEmail).toHaveBeenCalledTimes(2);
        for (const recipient of recipients) {
          expect(mail.sendEventUpdateEmail).toHaveBeenCalledWith({
            recipient: recipient.student.email,
            eventId: 'event',
            eventName: published.title,
            changes: [
              {
                field,
                before:
                  field === 'location'
                    ? published.location
                    : published[field].toISOString(),
                after: value,
              },
            ],
          });
        }
      },
    );

    it.each([
      {},
      {
        startDate: '2026-12-01T11:00:00+01:00',
        endDate: dto.endDate,
        location: 'Old hall',
      },
    ])('does not notify for an unchanged save: %j', async (patch) => {
      // Distinct Date instances with the same timestamps are an unchanged save.
      tx.event.update.mockResolvedValue({
        ...published,
        ...patch,
        startDate: new Date(published.startDate),
        endDate: new Date(published.endDate),
      });
      await service.update('owner', 'event', patch);
      expect(tx.event.update).toHaveBeenCalledOnce();
      expect(tx.eventRegistration.findMany).not.toHaveBeenCalled();
      expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
      expect(notifications.create).not.toHaveBeenCalled();
    });

    it.each([
      { title: 'New title' },
      { imageUrl: 'https://example.test/new.png' },
    ])(
      'creates in-app notifications without sending emails: %j',
      async (patch) => {
        tx.event.update.mockResolvedValue({
          ...published,
          ...patch,
        });

        await service.update('owner', 'event', patch);

        expect(notifications.create).toHaveBeenCalledTimes(2);
        expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();

        for (const recipient of recipients) {
          expect(notifications.create).toHaveBeenCalledWith(
            expect.objectContaining({
              userId: recipient.studentId,
              type: 'EVENT_UPDATED',
              eventId: 'event',
            }),
            tx,
          );
        }
      },
    );

    it('compares persisted values rather than the requested fields', async () => {
      await service.update('owner', 'event', { location: 'Unsaved venue' });
      expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
    });

    it('does not email when no confirmed bookings remain', async () => {
      tx.event.update.mockResolvedValue({ ...published, location: 'New hall' });
      tx.eventRegistration.findMany.mockResolvedValue([]);
      await service.update('owner', 'event', { location: 'New hall' });
      expect(tx.eventRegistration.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { eventId: 'event', status: 'CONFIRMED' },
        }),
      );
      expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
    });

    it.each([
      { location: null },
      { format: 'ONLINE' as const, onlineUrl: null },
      { endDate: dto.startDate },
      { registrationDeadline: null },
      { categoryIds: [] },
      { capacity: 0 },
    ])(
      'validates the resulting published event before saving: %j',
      async (patch) => {
        await expect(
          service.update('owner', 'event', patch),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(tx.event.update).not.toHaveBeenCalled();
        expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
      },
    );

    it('rechecks ownership and approval under the event lock', async () => {
      tx.event.findFirst.mockResolvedValue(null);
      await expect(
        service.update('owner', 'event', { location: 'New hall' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(tx.event.update).not.toHaveBeenCalled();
      expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
    });

    it('does not send emails if the transaction fails to commit', async () => {
      tx.event.update.mockResolvedValue({ ...published, location: 'New hall' });
      prisma.$transaction.mockImplementation(async (work) => {
        await work(tx);
        throw new Error('Commit failed');
      });
      await expect(
        service.update('owner', 'event', { location: 'New hall' }),
      ).rejects.toThrow('Commit failed');
      expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
    });

    it('logs delivery failures, keeps the saved update and tries the next student', async () => {
      const log = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => {});
      tx.event.update.mockResolvedValue({ ...published, location: 'New hall' });
      mail.sendEventUpdateEmail.mockRejectedValueOnce(
        new Error('SMTP unavailable'),
      );
      await expect(
        service.update('owner', 'event', { location: 'New hall' }),
      ).resolves.toMatchObject({ location: 'New hall' });
      expect(committed).toBe(true);
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining('event event, student student-1'),
        expect.stringContaining('SMTP unavailable'),
      );
      expect(mail.sendEventUpdateEmail).toHaveBeenCalledTimes(2);
    });
  });

  describe('publication', () => {
    const completeForm = {
      ...dto,
      categoryIds: [categoryId],
      registrationDeadline: '2026-11-30T10:00:00.000Z',
      onlineUrl: 'https://example.com/meeting',
    };
    const draft = {
      ...eventFixture,
      onlineUrl: completeForm.onlineUrl,
      categories: [{ categoryId }],
    };
    const publishedResponse = {
      ...savedEvent,
      onlineUrl: completeForm.onlineUrl,
      categoryIds: [categoryId],
      status: 'PUBLISHED',
    };

    beforeEach(() => {
      vi.spyOn(Date, 'now').mockReturnValue(
        new Date('2026-11-24T10:00:00Z').getTime(),
      );
      prisma.event.findFirst.mockResolvedValue(draft);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('creates the completed form directly as PUBLISHED in a single write', async () => {
      const published = { ...draft, status: 'PUBLISHED' };
      prisma.event.create.mockResolvedValue(published);
      expect(await service.publish('owner', completeForm)).toEqual(
        publishedResponse,
      );

      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'owner',
          type: 'EVENT_PUBLISHED',
          eventId: 'event',
        }),
        prisma,
      );
      expect(prisma.event.create).toHaveBeenCalledExactlyOnceWith({
        include,
        data: expect.objectContaining({
          ...dto,
          onlineUrl: completeForm.onlineUrl,
          registrationDeadline: draft.registrationDeadline,
          categories: {
            create: [{ category: { connect: { id: categoryId } } }],
          },
          startDate: draft.startDate,
          endDate: draft.endDate,
          organizationId: 'organization',
          createdById: 'owner',
          status: 'PUBLISHED',
        }),
      });
      expect(prisma.event.update).not.toHaveBeenCalled();
    });

    it('requires an approved organization for direct publication', async () => {
      prisma.organization.findFirst.mockResolvedValue(null);
      await expect(
        service.publish('owner', completeForm),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.event.create).not.toHaveBeenCalled();
    });

    it('publishes the same saved draft and preserves its fields', async () => {
      const published = { ...draft, status: 'PUBLISHED' };
      prisma.event.update.mockResolvedValue(published);
      expect(await service.publishDraft('owner', 'event')).toEqual(
        publishedResponse,
      );

      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'owner',
          type: 'EVENT_PUBLISHED',
          eventId: 'event',
        }),
        prisma,
      );
      expect(prisma.event.update).toHaveBeenCalledExactlyOnceWith({
        include,
        where: {
          id: 'event',
          createdById: 'owner',
          organization: { ownerId: 'owner', verificationStatus: 'APPROVED' },
          status: 'DRAFT',
          removedAt: null,
          updatedAt: draft.updatedAt,
        },
        data: { status: 'PUBLISHED' },
      });
      expect(prisma.event.create).not.toHaveBeenCalled();
    });

    it.each(['PENDING_REVIEW', 'PUBLISHED', 'FULL', 'CANCELLED', 'COMPLETED'])(
      'rejects publication of a %s event, including a repeated publish',
      async (status) => {
        prisma.event.findFirst.mockResolvedValue({ ...draft, status });
        await expect(
          service.publishDraft('owner', 'event'),
        ).rejects.toBeInstanceOf(ConflictException);
        expect(prisma.event.update).not.toHaveBeenCalled();
      },
    );

    it.each([
      { title: ' ' },
      { description: '' },
      { format: 'IN_PERSON' },
      { format: 'HYBRID', location: ' ' },
      { onlineUrl: null },
      { onlineUrl: 'ftp://example.com/meeting' },
      { registrationMode: 'EXTERNAL', externalRegistrationUrl: null },
      { capacity: 0 },
      { startDate: '2026-11-24T10:00:00Z' },
      { endDate: dto.startDate },
      { registrationDeadline: '2026-12-02T10:00:00Z' },
    ])(
      'rejects incomplete or invalid data for both publish paths: %j',
      async (fields) => {
        const form = { ...completeForm, ...fields } as typeof completeForm;
        await expect(service.publish('owner', form)).rejects.toBeInstanceOf(
          BadRequestException,
        );
        prisma.event.findFirst.mockResolvedValue({
          ...draft,
          ...form,
          startDate: new Date(form.startDate),
          endDate: new Date(form.endDate),
          registrationDeadline:
            'registrationDeadline' in fields
              ? new Date(fields.registrationDeadline!)
              : draft.registrationDeadline,
        });
        await expect(
          service.publishDraft('owner', 'event'),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(prisma.event.create).not.toHaveBeenCalled();
        expect(prisma.event.update).not.toHaveBeenCalled();
      },
    );

    it.each([
      { format: 'IN_PERSON', location: 'Main campus', onlineUrl: null },
      { format: 'HYBRID', location: 'Main campus' },
      {
        registrationMode: 'EXTERNAL',
        externalRegistrationUrl: 'https://example.com/register',
      },
    ])(
      'allows complete format and registration combinations: %j',
      async (fields) => {
        const form = { ...completeForm, ...fields } as typeof completeForm;
        prisma.event.create.mockResolvedValue({
          ...form,
          categories: [{ categoryId }],
          status: 'PUBLISHED',
        });
        await expect(service.publish('owner', form)).resolves.toMatchObject({
          status: 'PUBLISHED',
        });
      },
    );

    it.each([undefined, null])(
      'requires an explicit automatic deadline for both publish paths: %j',
      async (registrationDeadline) => {
        await expect(
          service.publish('owner', { ...completeForm, registrationDeadline }),
        ).rejects.toThrow(
          'registrationDeadline is required for automatic registration',
        );
        prisma.event.findFirst.mockResolvedValue({
          ...draft,
          registrationDeadline: registrationDeadline ?? null,
        });
        await expect(service.publishDraft('owner', 'event')).rejects.toThrow(
          'registrationDeadline is required for automatic registration',
        );
        expect(prisma.event.create).not.toHaveBeenCalled();
        expect(prisma.event.update).not.toHaveBeenCalled();
      },
    );

    it.each([undefined, []])(
      'requires request categories for direct publication: %j',
      async (categoryIds) => {
        await expect(
          service.publish('owner', { ...completeForm, categoryIds }),
        ).rejects.toThrow('categoryIds must contain at least one category');
        expect(prisma.event.create).not.toHaveBeenCalled();
      },
    );

    it('requires persisted category links for saved publication', async () => {
      prisma.event.findFirst.mockResolvedValue({ ...draft, categories: [] });
      await expect(service.publishDraft('owner', 'event')).rejects.toThrow(
        'categoryIds must contain at least one category',
      );
      expect(prisma.event.update).not.toHaveBeenCalled();
    });

    it('rejects an unknown category on direct publication without creating a row', async () => {
      prisma.category.findMany.mockResolvedValue([]);
      await expect(service.publish('owner', completeForm)).rejects.toThrow(
        'categoryIds contains an unknown category',
      );
      expect(prisma.event.create).not.toHaveBeenCalled();
    });

    it('allows external publication without an automatic deadline on both paths', async () => {
      const fields = {
        registrationMode: 'EXTERNAL' as const,
        externalRegistrationUrl: 'https://example.com/register',
        registrationDeadline: null,
      };
      prisma.event.create.mockResolvedValue({
        ...draft,
        ...fields,
        status: 'PUBLISHED',
      });
      prisma.event.findFirst.mockResolvedValue({ ...draft, ...fields });
      prisma.event.update.mockResolvedValue({
        ...draft,
        ...fields,
        status: 'PUBLISHED',
      });
      await expect(
        service.publish('owner', { ...completeForm, ...fields }),
      ).resolves.toMatchObject({
        status: 'PUBLISHED',
        registrationDeadline: null,
      });
      await expect(
        service.publishDraft('owner', 'event'),
      ).resolves.toMatchObject({
        status: 'PUBLISHED',
        registrationDeadline: null,
      });
    });

    it('rejects a concurrent edit or publication without retrying or overwriting fields', async () => {
      prisma.event.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Draft changed', {
          code: 'P2025',
          clientVersion: '7.10.0',
        }),
      );
      await expect(
        service.publishDraft('owner', 'event'),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.event.update).toHaveBeenCalledTimes(1);
      expect(prisma.event.create).not.toHaveBeenCalled();
    });
  });
});
