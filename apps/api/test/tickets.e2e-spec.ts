import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApplication } from '../src/config/application.js';
import { validateEnvironment } from '../src/config/environment.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { TicketToken } from '../src/tickets/ticket-token.js';
import { vi } from 'vitest';
import { decodeTicketQr } from './helpers/ticket-qr.js';

describe('Tickets with PostgreSQL and real JWT guards', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tokens: TicketToken;
  let owner: Awaited<ReturnType<typeof account>>;
  let other: typeof owner;
  let student: typeof owner;
  let stranger: typeof owner;
  const users: string[] = [];

  async function account(organizer = false) {
    const user = await prisma.user.create({
      data: {
        firstName: 'Test',
        lastName: 'Attendee',
        email: `s402-${randomUUID()}@example.test`,
        passwordHash: 'unused-fixture',
        role: organizer ? 'ORGANIZER' : 'STUDENT',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        ...(organizer
          ? {
              ownedOrganizations: {
                create: {
                  orgName: 'Ticket workshop organizer',
                  type: 'COMMUNITY',
                  representativeFullName: 'Test Organizer',
                  academicPosition: 'Organizer',
                  phoneNumber: '+212600000000',
                  verificationStatus: 'APPROVED',
                },
              },
            }
          : {
              studentProfile: {
                create: { interests: ['HACKATHONS', 'AI_DATA'] },
              },
            }),
      },
      include: { ownedOrganizations: true },
    });
    users.push(user.id);
    return {
      ...user,
      cookie: `access_token=${await app.get(JwtService).signAsync({ sub: user.id })}`,
    };
  }

  async function fixture(
    eventData: Partial<Prisma.EventUncheckedCreateInput> = {},
    status: Prisma.EventRegistrationUncheckedCreateInput['status'] = 'CONFIRMED',
  ) {
    const event = await prisma.event.create({
      data: {
        createdById: owner.id,
        organizationId: owner.ownedOrganizations[0].id,
        title: 'Campus workshop',
        description: 'Ticket fixture',
        format: 'IN_PERSON',
        location: 'Campus hall',
        startDate: new Date(Date.now() + 2_700_000),
        endDate: new Date(Date.now() + 7_200_000),
        registrationDeadline: new Date(Date.now() - 3_600_000),
        registrationMode: 'AUTOMATIC',
        status: 'PUBLISHED',
        ...eventData,
      },
    });
    const booking = await prisma.eventRegistration.create({
      data: { eventId: event.id, studentId: student.id, status },
    });
    return { event, booking, token: tokens.issue(booking.id, event.id) };
  }

  function download(id: string, cookie = student.cookie) {
    return request(app.getHttpServer())
      .get(`/api/student/bookings/${id}/ticket`)
      .set('Cookie', cookie);
  }

  function scan(eventId: string, ticketToken: string, cookie = owner.cookie) {
    return request(app.getHttpServer())
      .post(`/api/organizer/events/${eventId}/check-ins`)
      .set('Cookie', cookie)
      .send({ ticketToken });
  }

  function cancel(eventId: string) {
    return request(app.getHttpServer())
      .delete(`/api/events/${eventId}/my-booking`)
      .set('Cookie', student.cookie);
  }

  function markRemoved(eventId: string) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM events WHERE id = ${eventId}::uuid FOR UPDATE`;
      await tx.event.update({
        where: { id: eventId },
        data: { removedAt: new Date() },
      });
    });
  }

  function attendance(bookingId: string) {
    return prisma.attendance.findMany({
      where: { bookingId },
      select: { id: true, checkedInById: true, checkedInAt: true },
    });
  }

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !decodeURIComponent(new URL(url).pathname).endsWith('_test')) {
      throw new Error(
        'Use an explicit isolated TEST_DATABASE_URL ending in _test',
      );
    }
    process.env.DATABASE_URL = url;
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    app.use(cookieParser());
    configureApplication(app, validateEnvironment());
    await app.init();
    prisma = app.get(PrismaService);
    tokens = new TicketToken(
      app.get(ConfigService).getOrThrow<string>('JWT_SECRET'),
    );
    [owner, other, student, stranger] = await Promise.all([
      account(true),
      account(true),
      account(),
      account(),
    ]);
  }, 30000);

  afterAll(async () => {
    try {
      if (prisma && users.length) {
        const events = { createdById: { in: users } };
        await prisma.notification.deleteMany({ where: { event: events } });
        await prisma.attendance.deleteMany({
          where: { checkedInById: { in: users } },
        });
        await prisma.eventRegistration.deleteMany({
          where: { studentId: { in: users } },
        });
        await prisma.event.deleteMany({ where: events });
        await prisma.organization.deleteMany({
          where: { ownerId: { in: users } },
        });
        await prisma.studentProfile.deleteMany({
          where: { user: { id: { in: users } } },
        });
        await prisma.user.deleteMany({ where: { id: { in: users } } });
      }
    } finally {
      await app?.close();
    }
  });

  it.each(['IN_PERSON', 'HYBRID', 'ONLINE'] as const)(
    'downloads a %s PDF after registration closes',
    async (format) => {
      const { booking, event } = await fixture({ format });
      const response = await download(booking.id)
        .buffer(true)
        .parse((res, callback) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => callback(null, Buffer.concat(chunks)));
          res.on('error', callback);
        })
        .expect(200)
        .expect('Content-Type', /application\/pdf/)
        .expect('Cache-Control', 'private, no-store')
        .expect(
          'Content-Disposition',
          `attachment; filename="younity-ticket-${booking.id}.pdf"`,
        );
      const pdf = response.body as Buffer;
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      const token = decodeTicketQr(pdf);
      if (format === 'ONLINE') {
        expect(token).toBeNull();
      } else {
        expect(token).toBeTruthy();
        const first = await scan(event.id, token!).expect(200);
        expect(first.body).toMatchObject({
          result: 'CHECKED_IN',
          attendance: { bookingId: booking.id, eventId: event.id },
        });
        const repeat = await scan(event.id, token!).expect(200);
        expect(repeat.body).toEqual({
          result: 'ALREADY_CHECKED_IN',
          attendance: first.body.attendance,
        });
      }
    },
  );

  it('requires sessions, roles, student ownership and organizer ownership', async () => {
    const { booking, event, token } = await fixture();
    const expired = await app
      .get(JwtService)
      .signAsync({ sub: student.id }, { expiresIn: -1 });
    await download(booking.id, '').expect(401);
    await download(booking.id, `access_token=${expired}`).expect(401);
    await download(booking.id, owner.cookie).expect(403);
    await download(booking.id, stranger.cookie).expect(404);
    await download(randomUUID()).expect(404);
    await scan(event.id, token, '').expect(401);
    await scan(event.id, token, student.cookie).expect(403);
    await scan(event.id, token, other.cookie).expect(404);
    await scan(randomUUID(), token).expect(404);
  });

  it('rejects malformed, tampered and wrong-event tickets', async () => {
    const { event, token } = await fixture();
    const otherEvent = await fixture();
    await scan(event.id, 'bad').expect(400, {
      code: 'INVALID_TICKET',
      message: 'Ticket is invalid for this event.',
    });
    await scan(event.id, token.replace(event.id, randomUUID())).expect(400);
    await scan(otherEvent.event.id, token).expect(400);
  });

  async function organizerSessionForBoundaryTests() {
    // Keep the session valid while the test moves server time across the event.
    const jwt = await app
      .get(JwtService)
      .signAsync({ sub: owner.id }, { expiresIn: '3h' });
    return `access_token=${jwt}`;
  }

  it('records an early scan for tomorrow and preserves the original attendance after end', async () => {
    const { event, booking, token } = await fixture();
    const boundaryCookie = await organizerSessionForBoundaryTests();
    const dayBefore = event.startDate.getTime() - 24 * 60 * 60 * 1000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(dayBefore);
    try {
      const guestList = () => request(app.getHttpServer())
        .get('/api/organizer/bookings')
        .query({ status: 'CONFIRMED', eventId: event.id })
        .set('Cookie', boundaryCookie)
        .expect(200);
      expect((await guestList()).body.items).toMatchObject([{ id: booking.id, checkedInAt: null }]);
      const first = await scan(event.id, token, boundaryCookie).expect(200);
      expect((await guestList()).body.items).toMatchObject([{
        id: booking.id, status: 'CONFIRMED', checkedInAt: first.body.attendance.checkedInAt,
      }]);
      expect(first.body.result).toBe('CHECKED_IN');
      const original = await attendance(booking.id);
      expect(original).toEqual([{
        id: first.body.attendance.id,
        checkedInById: owner.id,
        checkedInAt: new Date(first.body.attendance.checkedInAt),
      }]);

      clock.mockReturnValue(event.endDate.getTime() + 1);
      await scan(event.id, token, boundaryCookie).expect(200, {
        result: 'ALREADY_CHECKED_IN',
        attendance: first.body.attendance,
      });
      expect(await attendance(booking.id)).toEqual(original);
    } finally {
      clock.mockRestore();
    }
  });

  it.each([0, 1])(
    'rejects a first scan %d ms after the end boundary',
    async (offset) => {
      const { event, booking, token } = await fixture();
      const boundaryCookie = await organizerSessionForBoundaryTests();
      const clock = vi
        .spyOn(Date, 'now')
        .mockReturnValue(event.endDate.getTime() + offset);
      try {
        await scan(event.id, token, boundaryCookie)
          .expect(409)
          .expect(({ body }) => {
            expect(body.code).toBe('CHECK_IN_CLOSED');
          });
        expect(await attendance(booking.id)).toEqual([]);
      } finally {
        clock.mockRestore();
      }
    },
  );

  it('rejects online check-in', async () => {
    const online = await fixture({ format: 'ONLINE' });
    await scan(online.event.id, online.token)
      .expect(409)
      .expect(({ body }) => {
        expect(body.code).toBe('CHECK_IN_UNAVAILABLE');
      });
  });

  it.each([
    ['CANCELLED', 'BOOKING_CANCELLED'],
    ['PENDING', 'BOOKING_NOT_CONFIRMED'],
    ['REJECTED', 'BOOKING_NOT_CONFIRMED'],
  ] as const)(
    'rejects %s bookings for both endpoints',
    async (status, code) => {
      const { event, booking, token } = await fixture({}, status);
      for (const response of await Promise.all([
        download(booking.id),
        scan(event.id, token),
      ])) {
        expect(response.status).toBe(409);
        expect(response.body.code).toBe(code);
      }
    },
  );

  it('rejects external, unpublished and removed events', async () => {
    const external = await fixture({ registrationMode: 'EXTERNAL' });
    const draft = await fixture({ status: 'DRAFT' });
    const removed = await fixture();
    await markRemoved(removed.event.id);
    for (const item of [external, draft, removed]) {
      for (const response of await Promise.all([
        download(item.booking.id),
        scan(item.event.id, item.token),
      ])) {
        expect(response.status).toBe(409);
        expect(response.body.code).toBe(
          item === removed ? 'EVENT_REMOVED' : 'EVENT_INELIGIBLE',
        );
      }
    }
  });

  it('records exactly one row and preserves the first timestamp and actor under concurrent scans', async () => {
    const { event, booking, token } = await fixture();
    const responses = await Promise.all(
      Array.from({ length: 8 }, () => scan(event.id, token).expect(200)),
    );
    const firsts = responses.filter(({ body }) => body.result === 'CHECKED_IN');
    expect(firsts).toHaveLength(1);
    const original = firsts[0].body.attendance;
    for (const { body } of responses) {
      expect(body.attendance).toEqual(original);
      if (body.result !== 'CHECKED_IN')
        expect(body.result).toBe('ALREADY_CHECKED_IN');
    }
    const rows = await attendance(booking.id);
    expect(rows).toEqual([
      {
        id: original.id,
        checkedInById: owner.id,
        checkedInAt: new Date(original.checkedInAt),
      },
    ]);
  });

  it('keeps a checked-in reservation confirmed when the student tries to cancel', async () => {
    const { event, booking, token } = await fixture({
      registrationDeadline: new Date(Date.now() + 1_800_000),
    });
    await scan(event.id, token).expect(200);
    await cancel(event.id).expect(409);
    await request(app.getHttpServer())
      .get(`/api/events/${event.id}/my-booking`)
      .set('Cookie', student.cookie)
      .expect(200, { booking: { id: booking.id, status: 'CONFIRMED', checkedIn: true } });
  });

  it.each(['cancellation', 'removal'] as const)(
    'revalidates eligibility during and after %s',
    async (mutation) => {
      const { event, booking, token } = await fixture({
        registrationDeadline: new Date(Date.now() + 1_800_000),
      });
      const change = () =>
        mutation === 'cancellation'
          ? cancel(event.id)
          : markRemoved(event.id);
      const [first, changed] = await Promise.all([scan(event.id, token), change()]);
      expect([200, 409]).toContain(first.status);
      expect(await attendance(booking.id)).toHaveLength(
        first.status === 200 ? 1 : 0,
      );
      if (mutation === 'cancellation') {
        expect(changed?.status).toBe(first.status === 200 ? 409 : 200);
        if (first.status === 200) {
          await scan(event.id, token).expect(200);
          return;
        }
      }
      const code =
        mutation === 'cancellation' ? 'BOOKING_CANCELLED' : 'EVENT_REMOVED';
      await scan(event.id, token)
        .expect(409)
        .expect(({ body }) => expect(body.code).toBe(code));
      await download(booking.id)
        .expect(409)
        .expect(({ body }) => expect(body.code).toBe(code));
    },
  );

  it.each(['cancellation', 'removal'] as const)(
    'rejects an already-used ticket after %s',
    async (mutation) => {
      const { event, booking, token } = await fixture({
        registrationDeadline: new Date(Date.now() + 1_800_000),
      });
      await scan(event.id, token).expect(200);
      const original = await attendance(booking.id);
      if (mutation === 'cancellation') await cancel(event.id).expect(200);
      else await markRemoved(event.id);
      await scan(event.id, token)
        .expect(409)
        .expect(({ body }) => {
          expect(body.code).toBe(
            mutation === 'cancellation' ? 'BOOKING_CANCELLED' : 'EVENT_REMOVED',
          );
        });
      expect(await attendance(booking.id)).toEqual(original);
    },
  );
});
