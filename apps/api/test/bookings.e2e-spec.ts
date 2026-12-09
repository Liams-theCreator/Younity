import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApplication } from '../src/config/application.js';
import { validateEnvironment } from '../src/config/environment.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Bookings with PostgreSQL and real JWT guards', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const userIds: string[] = [];
  let owner: Awaited<ReturnType<typeof organizer>>;
  let other: typeof owner;
  let alice: Awaited<ReturnType<typeof student>>;
  let bob: typeof alice;

  async function account(data: Partial<Prisma.UserCreateInput>) {
    const user = await prisma.user.create({
      data: {
        firstName: 'Test',
        lastName: 'Participant',
        email: `s303-${randomUUID()}@example.test`,
        passwordHash: 'unused-fixture',
        role: 'STUDENT',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        ...data,
      },
      include: { ownedOrganizations: true },
    });
    userIds.push(user.id);
    const token = await app.get(JwtService).signAsync({ sub: user.id });
    return { ...user, cookie: `access_token=${token}` };
  }

  function student(data: Partial<Prisma.UserCreateInput> = {}) {
    return account({
      studentProfile: { create: { interests: ['HACKATHONS', 'AI_DATA'] } },
      ...data,
    });
  }

  function organizer() {
    return account({
      role: 'ORGANIZER',
      ownedOrganizations: {
        create: {
          orgName: 'S3-03 fixture',
          type: 'COMMUNITY',
          representativeFullName: 'Test Organizer',
          academicPosition: 'Organizer',
          phoneNumber: '+212600000000',
          verificationStatus: 'APPROVED',
        },
      },
    });
  }

  async function event(
    data: Partial<Prisma.EventUncheckedCreateInput> = {},
    organizer = owner,
  ) {
    return prisma.event.create({
      data: {
        createdById: organizer.id,
        organizationId: organizer.ownedOrganizations[0]!.id,
        title: 'Campus workshop',
        description: 'S3-03 fixture',
        format: 'ONLINE',
        startDate: new Date(Date.now() + 3_600_000),
        endDate: new Date(Date.now() + 7_200_000),
        registrationDeadline: new Date(Date.now() + 1_800_000),
        registrationMode: 'AUTOMATIC',
        status: 'PUBLISHED',
        ...data,
      },
    });
  }

  function booking(
    method: 'get' | 'post' | 'delete' | 'join',
    id: string,
    cookie?: string,
  ) {
    const req = request(app.getHttpServer())[
      method === 'join' ? 'get' : method
    ](`/api/events/${id}/my-booking${method === 'join' ? '/join' : ''}`);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  function list(query: Record<string, string | number>, cookie?: string) {
    const req = request(app.getHttpServer())
      .get('/api/organizer/bookings')
      .query(query);
    return cookie ? req.set('Cookie', cookie) : req;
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
    [owner, other, alice, bob] = await Promise.all([
      organizer(),
      organizer(),
      student(),
      student(),
    ]);
  }, 30000);

  afterEach(async () => {
    vi.restoreAllMocks();
    if (!prisma) return;
    const where = { createdById: { in: userIds } };
    await prisma.notification.deleteMany({ where: { event: where } });
    await prisma.eventRegistration.deleteMany({ where: { event: where } });
    await prisma.event.deleteMany({ where });
  });

  afterAll(async () => {
    try {
      if (prisma) {
        const where = { id: { in: userIds } };
        await prisma.organization.deleteMany({ where: { owner: where } });
        await prisma.studentProfile.deleteMany({ where: { user: where } });
        await prisma.user.deleteMany({ where });
      }
    } finally {
      await app?.close();
    }
  });

  describe('organizer activity analytics', () => {
    function dashboard(cookie: string) {
      return request(app.getHttpServer())
        .get('/api/organizer/dashboard')
        .set('Cookie', cookie)
        .expect('Cache-Control', 'no-store')
        .expect(200);
    }

    it('moves from 0% to 10% to 0% and keeps the booking private to its organizer', async () => {
      const workshop = await event({ capacity: 10 });
      const emptyDashboard = {
        metrics: { activeEvents: 0, confirmedBookings: 0, capacityUtilization: null },
        upcomingEvents: [], recentBookings: [],
      };
      const initial = await dashboard(owner.cookie);
      expect(initial.body).toMatchObject({
        metrics: { activeEvents: 1, confirmedBookings: 0, capacityUtilization: 0 },
        upcomingEvents: [{ id: workshop.id, confirmedCount: 0 }],
        recentBookings: [],
      });

      const reserved = await booking('post', workshop.id, alice.cookie).expect(201);
      const activity = {
        id: reserved.body.booking.id,
        participantName: `${alice.firstName} ${alice.lastName}`,
        eventTitle: workshop.title,
      };
      const confirmed = await dashboard(owner.cookie);
      expect(confirmed.body).toMatchObject({
        metrics: { confirmedBookings: 1, capacityUtilization: 10 },
        upcomingEvents: [{ id: workshop.id, confirmedCount: 1 }],
        recentBookings: [{ ...activity, status: 'CONFIRMED' }],
      });
      expect((await dashboard(other.cookie)).body).toMatchObject(emptyDashboard);

      await booking('delete', workshop.id, alice.cookie).expect(200);
      const cancelled = await dashboard(owner.cookie);
      expect(cancelled.body).toMatchObject({
        metrics: { confirmedBookings: 0, capacityUtilization: 0 },
        upcomingEvents: [{ id: workshop.id, confirmedCount: 0 }],
        recentBookings: [{ ...activity, status: 'CANCELLED' }],
      });
      expect((await dashboard(other.cookie)).body).toMatchObject(emptyDashboard);
    });

    it('keeps historical and unlimited bookings in the totals without counting their seats', async () => {
      const unlimited = await event({ title: 'Open workshop', capacity: null });
      const ended = await event({ title: 'Past workshop', capacity: 10 });
      const removed = await event({ title: 'Removed workshop', capacity: 10 });
      for (const row of [unlimited, ended, removed]) {
        await booking('post', row.id, alice.cookie).expect(201);
      }
      const past = new Date(Date.now() - 3_600_000);
      await prisma.event.update({ where: { id: ended.id }, data: {
        startDate: past, endDate: new Date(), registrationDeadline: past,
      } });
      await prisma.event.update({ where: { id: removed.id }, data: { removedAt: new Date() } });

      const result = await dashboard(owner.cookie);
      expect(result.body).toMatchObject({
        metrics: { activeEvents: 1, confirmedBookings: 3, capacityUtilization: null },
        upcomingEvents: [{ id: unlimited.id, confirmedCount: 1 }],
      });
      expect(result.body.recentBookings).toHaveLength(3);
      for (const row of [unlimited, ended, removed]) {
        expect(result.body.recentBookings).toContainEqual(expect.objectContaining({
          eventTitle: row.title, status: 'CONFIRMED',
        }));
      }
    });

    it('measures only seats that can be booked on Younity', async () => {
      const external = await event({
        registrationMode: 'EXTERNAL', externalRegistrationUrl: 'https://example.test/signup', capacity: 90,
      });
      await booking('post', external.id, alice.cookie).expect(409);
      const externalOnly = await dashboard(owner.cookie);
      const workshop = await event({ capacity: 10 });
      await booking('post', workshop.id, alice.cookie).expect(201);
      const mixed = await dashboard(owner.cookie);

      expect(externalOnly.body.metrics).toMatchObject({
        activeEvents: 1, confirmedBookings: 0, capacityUtilization: null,
      });
      expect(mixed.body.metrics).toMatchObject({
        activeEvents: 2, confirmedBookings: 1, capacityUtilization: 10,
      });
    });
  });

  function myBookings(cookie?: string) {
    const req = request(app.getHttpServer()).get('/api/student/bookings');
    return cookie ? req.set('Cookie', cookie) : req;
  }

  it('lists only the signed-in student’s reservations, including cancelled and historical rows', async () => {
    const onlineUrl = 'https://example.test/private-list-meeting';
    const imageUrl = 'https://example.test/event-cover.jpg';
    const workshop = await event({ onlineUrl, imageUrl });
    const past = await event({ format: 'IN_PERSON' });
    const removed = await event({ onlineUrl, imageUrl });
    await myBookings(alice.cookie).expect(200, { items: [] });
    const reservation = await booking('post', workshop.id, alice.cookie).expect(201);
    await booking('post', past.id, alice.cookie).expect(201);
    await booking('post', removed.id, alice.cookie).expect(201);
    await prisma.event.update({ where: { id: past.id }, data: {
      startDate: new Date(0), endDate: new Date(1000), status: 'COMPLETED',
    } });
    await prisma.event.update({ where: { id: removed.id }, data: { removedAt: new Date() } });
    const result = await myBookings(alice.cookie).expect(200).expect('Cache-Control', 'no-store');
    expect(result.body.items).toHaveLength(3);
    expect(result.body.items).toContainEqual({
      id: reservation.body.booking.id, eventId: workshop.id, status: 'CONFIRMED',
      title: workshop.title, organizerName: owner.ownedOrganizations[0]!.orgName, imageUrl,
      startDate: workshop.startDate.toISOString(), format: 'ONLINE',
      eventRemoved: false, canDownloadTicket: true, canJoinOnline: true,
    });
    for (const row of [past, removed]) {
      expect(result.body.items).toContainEqual(expect.objectContaining({
        eventId: row.id, eventRemoved: row.id === removed.id, imageUrl: null, canDownloadTicket: false, canJoinOnline: false,
      }));
    }
    expect(result.text).not.toContain(onlineUrl);
    await myBookings(bob.cookie).expect(200, { items: [] });
    await booking('delete', workshop.id, alice.cookie).expect(200);
    expect((await myBookings(alice.cookie)).body.items).toContainEqual(expect.objectContaining({
      id: reservation.body.booking.id, status: 'CANCELLED', canDownloadTicket: false, canJoinOnline: false,
    }));
  });

  it('requires a verified ACTIVE student with two distinct interests for every operation', async () => {
    const { id } = await event();
    const [unverified, pending, suspended, incomplete, fallback] =
      await Promise.all([
        student({ emailVerifiedAt: null }),
        student({ status: 'PENDING' }),
        student({ status: 'SUSPENDED' }),
        student({
          studentProfile: { create: { interests: ['AI_DATA', 'AI_DATA'] } },
        }),
        student({ role: 'ORGANIZER' }),
      ]);
    await myBookings().expect(401);
    for (const user of [owner, unverified, pending, suspended, incomplete, fallback]) {
      await myBookings(user.cookie).expect(403);
    }
    for (const method of ['get', 'post', 'delete', 'join'] as const) {
      await booking(method, id).expect(401);
      for (const user of [
        owner,
        unverified,
        pending,
        suspended,
        incomplete,
        fallback,
      ]) {
        await booking(method, id, user.cookie).expect(403);
      }
    }
  });

  it('validates event IDs and hides missing or unavailable events', async () => {
    const unavailable = await Promise.all(
      (['DRAFT', 'CANCELLED', 'COMPLETED', 'PENDING_REVIEW'] as const).map(
        (status) => event({ status }),
      ),
    );
    for (const method of ['get', 'post', 'delete', 'join'] as const) {
      await booking(method, 'invalid', alice.cookie).expect(400);
      for (const id of [randomUUID(), ...unavailable.map((row) => row.id)]) {
        await booking(method, id, alice.cookie).expect(404);
      }
    }
  });

  describe('protected online joining (S4-01)', () => {
    const onlineUrl = 'https://example.test/private-meeting';
    const unavailable = {
      statusCode: 404,
      message: 'Online joining is unavailable',
      error: 'Not Found',
    };

    async function confirmedEvent(
      data: Partial<Prisma.EventUncheckedCreateInput> = {},
    ) {
      const row = await event({ onlineUrl, ...data });
      await prisma.eventRegistration.create({
        data: { eventId: row.id, studentId: alice.id, status: 'CONFIRMED' },
      });
      return row;
    }

    it.each([
      ['ONLINE', 'PUBLISHED'],
      ['HYBRID', 'PUBLISHED'],
      ['ONLINE', 'FULL'],
      ['HYBRID', 'FULL'],
    ] as const)(
      'returns only the meeting URL for a confirmed %s booking on a %s event',
      async (format, status) => {
        const { id } = await confirmedEvent({
          format,
          status,
          // Joining stays available after registration closes and the event starts.
          registrationDeadline: new Date(Date.now() - 3_600_000),
          startDate: new Date(Date.now() - 1_800_000),
        });
        await booking('join', id, alice.cookie)
          .expect(200, { onlineUrl })
          .expect('Cache-Control', 'no-store');
      },
    );

    it('denies another student’s confirmed booking and a student with no booking', async () => {
      const own = await confirmedEvent();
      const empty = await event({ onlineUrl });
      await booking('join', own.id, bob.cookie).expect(404, unavailable);
      await booking('join', empty.id, alice.cookie).expect(404, unavailable);
      await booking('join', randomUUID(), alice.cookie).expect(
        404,
        unavailable,
      );
    });

    it.each(['CANCELLED', 'PENDING', 'REJECTED'] as const)(
      'denies a %s booking',
      async (status) => {
        const { id } = await confirmedEvent();
        await prisma.eventRegistration.update({
          where: { studentId_eventId: { studentId: alice.id, eventId: id } },
          data: { status },
        });
        await booking('join', id, alice.cookie).expect(404, unavailable);
      },
    );

    it('denies in-person events even with a stored meeting URL', async () => {
      const { id } = await confirmedEvent({ format: 'IN_PERSON' });
      await booking('join', id, alice.cookie).expect(404, unavailable);
    });

    it.each(['DRAFT', 'PENDING_REVIEW', 'CANCELLED', 'COMPLETED'] as const)(
      'denies an event removed from availability with status %s',
      async (status) => {
        const { id } = await confirmedEvent();
        // No separate REMOVED status/flag exists; availability follows event status.
        await prisma.event.update({ where: { id }, data: { status } });
        await booking('join', id, alice.cookie).expect(404, unavailable);
      },
    );

    it.each([null, ''])(
      'denies a missing meeting URL (%s)',
      async (onlineUrl) => {
        const { id } = await confirmedEvent({ onlineUrl });
        await booking('join', id, alice.cookie).expect(404, unavailable);
      },
    );

    it('rejects a signed-out request', async () => {
      const { id } = await confirmedEvent();
      await booking('join', id).expect(401, {
        statusCode: 401,
        message: 'Unauthorized',
      });
    });

    it.each(['ONLINE', 'HYBRID'] as const)(
      'keeps the %s meeting URL out of public detail and list responses',
      async (format) => {
        const row = await confirmedEvent({ format, title: randomUUID() });
        for (const cookie of [undefined, alice.cookie]) {
          const detail = request(app.getHttpServer()).get(
            `/api/events/${row.id}`,
          );
          if (cookie) detail.set('Cookie', cookie);
          await detail.expect(200).expect(({ body }) => {
            expect(body.event.id).toBe(row.id);
            expect(body.event).not.toHaveProperty('onlineUrl');
            expect(JSON.stringify(body)).not.toContain(onlineUrl);
          });
          const list = request(app.getHttpServer())
            .get('/api/events')
            .query({ q: row.title });
          if (cookie) list.set('Cookie', cookie);
          await list.expect(200).expect(({ body }) => {
            expect(body.items).toHaveLength(1);
            expect(body.items[0].id).toBe(row.id);
            expect(body.items[0]).not.toHaveProperty('onlineUrl');
            expect(JSON.stringify(body)).not.toContain(onlineUrl);
          });
        }
      },
    );
  });

  it('rejects external mutations and enforces the explicit deadline for both writes', async () => {
    const now = Date.now();
    const [external, missing, passed, boundary, open] = await Promise.all([
      event({ registrationMode: 'EXTERNAL' }),
      event({ registrationDeadline: null }),
      event({ registrationDeadline: new Date(now - 1) }),
      event({ registrationDeadline: new Date(now) }),
      event({ registrationDeadline: new Date(now + 1) }),
    ]);
    vi.spyOn(Date, 'now').mockReturnValue(now);
    await booking('get', external.id, alice.cookie).expect(200, {
      booking: null,
    });
    for (const method of ['post', 'delete'] as const) {
      await booking(method, external.id, alice.cookie)
        .expect(409)
        .expect(({ body }) => {
          expect(body.message).toBe('Event uses external registration');
        });
      for (const { id } of [missing, passed, boundary]) {
        await booking(method, id, alice.cookie)
          .expect(409)
          .expect(({ body }) => {
            expect(body.message).toBe('Registration is closed');
          });
      }
    }
    await booking('post', open.id, alice.cookie).expect(201);
    await booking('delete', open.id, alice.cookie).expect(200);
  });

  it('keeps a confirmed booking readable after registration closes', async () => {
    const { id } = await event();
    const reserved = await booking('post', id, alice.cookie).expect(201);
    const confirmed = {
      booking: { id: reserved.body.booking.id, status: 'CONFIRMED' },
    };

    await prisma.event.update({
      where: { id },
      data: { registrationDeadline: new Date(Date.now() - 60_000) },
    });

    await booking('delete', id, alice.cookie)
      .expect(409)
      .expect(({ body }) => {
        expect(body.message).toBe('Registration is closed');
      });
    await booking('get', id, alice.cookie).expect(200, confirmed);
  });

  it('isolates own reads and cancellation, releases capacity and preserves the cancelled row', async () => {
    const { id } = await event({ capacity: 1 });
    await booking('get', id, alice.cookie)
      .expect(200, { booking: null })
      .expect('Cache-Control', 'no-store');
    const reserved = await booking('post', id, alice.cookie).expect(201);
    expect(reserved.body).toEqual({
      booking: { id: expect.any(String), status: 'CONFIRMED' },
    });
    await booking('get', id, alice.cookie).expect(200, reserved.body);
    await booking('get', id, bob.cookie).expect(200, { booking: null });
    await booking('delete', id, bob.cookie).expect(404);
    await booking('post', id, alice.cookie).expect(409);
    await booking('post', id, bob.cookie).expect(409);
    const cancelled = {
      booking: { id: reserved.body.booking.id, status: 'CANCELLED' },
    };
    await booking('delete', id, alice.cookie).expect(200, cancelled);
    await booking('get', id, alice.cookie).expect(200, cancelled);
    await booking('delete', id, alice.cookie).expect(409);
    await booking('post', id, alice.cookie).expect(201, reserved.body);
    await booking('get', id, alice.cookie).expect(200, reserved.body);
    await booking('post', id, alice.cookie).expect(409);
    await booking('delete', id, alice.cookie).expect(200, cancelled);
    await booking('post', id, bob.cookie).expect(201);
    await booking('post', id, alice.cookie).expect(409);
    await booking('get', id, alice.cookie).expect(200, cancelled);
  });

  it('allows unlimited capacity and overlapping times, and allows cancellation on a FULL event', async () => {
    const [first, second] = await Promise.all([event(), event()]);
    await booking('post', first.id, alice.cookie).expect(201);
    await booking('post', first.id, bob.cookie).expect(201);
    await booking('post', second.id, alice.cookie).expect(201);
    await prisma.event.update({
      where: { id: second.id },
      data: { status: 'FULL' },
    });
    await booking('get', second.id, alice.cookie).expect(200);
    await booking('post', second.id, bob.cookie).expect(409);
    await booking('delete', second.id, alice.cookie).expect(200);
    await booking('post', second.id, bob.cookie).expect(409);
  });

  it('serializes last-place and duplicate concurrent requests', async () => {
    const [limited, unlimited] = await Promise.all([
      event({ capacity: 1 }),
      event(),
    ]);
    for (const [id, secondCookie] of [
      [limited.id, bob.cookie],
      [unlimited.id, alice.cookie],
    ]) {
      const responses = await Promise.all([
        booking('post', id, alice.cookie),
        booking('post', id, secondCookie),
      ]);
      expect(
        responses
          .map(({ status }) => status)
          .sort((first, second) => first - second),
      ).toEqual([201, 409]);
      expect(
        await prisma.eventRegistration.count({ where: { eventId: id } }),
      ).toBe(1);
    }
  });

  it('preserves capacity during cancellation and reservation races', async () => {
    const { id } = await event({ capacity: 1 });
    await booking('post', id, alice.cookie).expect(201);
    const [cancel, reserve] = await Promise.all([
      booking('delete', id, alice.cookie),
      booking('post', id, bob.cookie),
    ]);
    expect(cancel.status).toBe(200);
    expect([201, 409]).toContain(reserve.status);
    expect(
      await prisma.eventRegistration.count({
        where: { eventId: id, status: 'CONFIRMED' },
      }),
    ).toBe(reserve.status === 201 ? 1 : 0);
    if (reserve.status === 409)
      await booking('post', id, bob.cookie).expect(201);
    const sameStudent = await Promise.all([
      booking('delete', id, bob.cookie),
      booking('post', id, bob.cookie),
    ]);
    expect(sameStudent[0].status).toBe(200);
    expect([201, 409]).toContain(sameStudent[1].status);
    expect(
      await prisma.eventRegistration.count({
        where: { eventId: id, status: 'CONFIRMED' },
      }),
    ).toBe(sameStudent[1].status === 201 ? 1 : 0);
  });

  it('rolls back a failed database write and leaves the place bookable', async () => {
    const { id } = await event({ capacity: 1 });
    // Force a real PostgreSQL CHECK failure for one fixture student after eligibility checks.
    const constraint = 's303_test_reject_registration';
    // UUID below comes directly from PostgreSQL and the identifier is fixed.
    await prisma.$executeRawUnsafe(
      `ALTER TABLE event_registrations ADD CONSTRAINT ${constraint} CHECK (student_id <> '${alice.id}'::uuid)`,
    );
    try {
      await booking('post', id, alice.cookie).expect(500);
      expect(
        await prisma.eventRegistration.count({ where: { eventId: id } }),
      ).toBe(0);
      await booking('post', id, bob.cookie).expect(201);
    } finally {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE event_registrations DROP CONSTRAINT ${constraint}`,
      );
    }
  });

  it('rejects anonymous, student, unverified, inactive and revoked organizer sessions', async () => {
    const query = { status: 'CONFIRMED', eventId: (await event()).id };
    await list(query).expect(401, { statusCode: 401, message: 'Unauthorized' });
    await list(query, alice.cookie).expect(403, {
      statusCode: 403,
      message: 'Forbidden resource',
      error: 'Forbidden',
    });
    await list(query, owner.cookie).expect(200);
    for (const data of [
      { emailVerifiedAt: null },
      { status: 'PENDING' as const },
    ]) {
      await prisma.user.update({ where: { id: owner.id }, data });
      try {
        await list(query, owner.cookie).expect(403);
      } finally {
        await prisma.user.update({
          where: { id: owner.id },
          data: { status: 'ACTIVE', emailVerifiedAt: new Date() },
        });
      }
    }
    const where = { id: owner.ownedOrganizations[0]!.id };
    await prisma.organization.update({
      where,
      data: { verificationStatus: 'REJECTED' },
    });
    try {
      await list(query, owner.cookie).expect(403);
    } finally {
      await prisma.organization.update({
        where,
        data: { verificationStatus: 'APPROVED' },
      });
    }
  });

  it('validates required status, pagination bounds and unknown or repeated query inputs', async () => {
    await list({}, owner.cookie).expect(400, {
      statusCode: 400,
      message: [
        'status must be one of the following values: CONFIRMED, CANCELLED',
      ],
      error: 'Bad Request',
    });
    for (const query of [
      'status=PENDING',
      'status=cancelled',
      'status=CONFIRMED&page=0',
      'status=CONFIRMED&page=1.5',
      'status=CONFIRMED&page=1e2',
      'status=CONFIRMED&page=9007199254740992',
      'status=CONFIRMED&pageSize=0',
      'status=CONFIRMED&pageSize=101',
      'status=CONFIRMED&pageSize=',
      'status=CONFIRMED&page=1&page=2',
      'status=CONFIRMED&status=CANCELLED',
      'status=CONFIRMED&ownerId=some-id',
    ]) {
      await request(app.getHttpServer())
        .get(`/api/organizer/bookings?${query}`)
        .set('Cookie', owner.cookie)
        .expect(400);
    }
    await list({ status: 'CONFIRMED', pageSize: 100 }, owner.cookie).expect(
      200,
      {
        items: [],
        page: 1,
        pageSize: 100,
        total: 0,
      },
    );
  });

  it('paginates a stable, private, status-filtered and owner-scoped participant list', async () => {
    const [mine, theirs, wrongCreator, wrongOrganization] = await Promise.all([
      event(),
      event({}, other),
      event({ createdById: other.id }),
      event({ organizationId: other.ownedOrganizations[0]!.id }),
    ]);
    const registeredAt = new Date('2027-01-10T10:00:00.000Z');
    const confirmedIds = [
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
    ];
    await prisma.eventRegistration.createMany({
      data: [
        {
          id: confirmedIds[1],
          eventId: mine.id,
          studentId: bob.id,
          status: 'CONFIRMED',
          registeredAt,
        },
        {
          id: confirmedIds[0],
          eventId: mine.id,
          studentId: alice.id,
          status: 'CONFIRMED',
          registeredAt,
        },
        ...[theirs, wrongCreator, wrongOrganization].map(({ id: eventId }) => ({
          eventId,
          studentId: alice.id,
          status: 'CONFIRMED' as const,
          registeredAt,
        })),
        {
          eventId: theirs.id,
          studentId: bob.id,
          status: 'CANCELLED',
          registeredAt,
        },
        {
          eventId: wrongCreator.id,
          studentId: bob.id,
          status: 'PENDING',
          registeredAt,
        },
        {
          eventId: wrongOrganization.id,
          studentId: bob.id,
          status: 'REJECTED',
          registeredAt,
        },
      ],
    });
    for (const [index, attendee] of [alice, bob].entries()) {
      await list(
        { status: 'CONFIRMED', page: index + 1, pageSize: 1 },
        owner.cookie,
      )
        .expect('Cache-Control', 'no-store')
        .expect(200, {
          items: [
            {
              id: confirmedIds[index],
              eventId: mine.id,
              eventTitle: mine.title,
              participantName: 'Test Participant',
              checkedInAt: null,
              email: attendee.email,
              registeredAt: registeredAt.toISOString(),
              status: 'CONFIRMED',
              cancellationReason: null,
            },
          ],
          page: index + 1,
          pageSize: 1,
          total: 2,
        });
    }
    await list(
      { status: 'CONFIRMED', page: 3, pageSize: 1 },
      owner.cookie,
    ).expect(200, { items: [], page: 3, pageSize: 1, total: 2 });
    await list({ status: 'CANCELLED' }, owner.cookie).expect(200, {
      items: [],
      page: 1,
      pageSize: 20,
      total: 0,
    });

    await booking('delete', mine.id, alice.cookie).expect(200);
    await prisma.eventRegistration.update({
      where: { id: confirmedIds[0] },
      data: { cancellationReason: 'Fixture note' },
    });
    await list({ status: 'CANCELLED' }, owner.cookie).expect(200, {
      items: [
        {
          id: confirmedIds[0],
          eventId: mine.id,
          eventTitle: mine.title,
          participantName: 'Test Participant',
          checkedInAt: null,
          email: alice.email,
          registeredAt: registeredAt.toISOString(),
          status: 'CANCELLED',
          cancellationReason: 'Fixture note',
        },
      ],
      page: 1,
      pageSize: 20,
      total: 1,
    });
    await list({ status: 'CONFIRMED' }, other.cookie)
      .expect(200)
      .expect(({ body }) => {
        expect(body.total).toBe(1);
        expect(
          body.items.map(({ eventId }: { eventId: string }) => eventId),
        ).toEqual([theirs.id]);
      });
  });

  it('validates the optional event filter without silently treating invalid input as unfiltered', async () => {
    for (const suffix of [
      'eventId=',
      'eventId=invalid',
      'eventId=null',
      'eventId=11111111-1111-4111-8111-11111111111',
      `eventId=${randomUUID()}&eventId=${randomUUID()}`,
    ]) {
      await request(app.getHttpServer())
        .get(`/api/organizer/bookings?status=CONFIRMED&${suffix}`)
        .set('Cookie', owner.cookie)
        .expect(400)
        .expect(({ body }) => {
          expect(body.message).toEqual(['eventId must be a UUID']);
        });
    }
    await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200)
      .expect(({ body }) => {
        const parameters = body.paths['/api/organizer/bookings'].get.parameters;
        expect(parameters).toContainEqual(
          expect.objectContaining({
            name: 'eventId',
            in: 'query',
            required: false,
            schema: expect.objectContaining({ format: 'uuid' }),
          }),
        );
      });
  });

  it.each(['CONFIRMED', 'CANCELLED'] as const)(
    'filters %s items and totals by event before stable pagination and preserves the unfiltered read',
    async (status) => {
      const [selected, another] = await Promise.all([event(), event()]);
      const excluded = await student();
      const ids = [
        '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000002',
      ];
      const registeredAt = new Date('2027-01-10T10:00:00.000Z');
      const cancellationReason = status === 'CANCELLED' ? 'Fixture note' : null;
      await prisma.eventRegistration.createMany({
        data: [
          {
            id: ids[1],
            eventId: selected.id,
            studentId: bob.id,
            status,
            registeredAt,
            cancellationReason,
          },
          {
            id: ids[0],
            eventId: selected.id,
            studentId: alice.id,
            status,
            registeredAt,
            cancellationReason,
          },
          { eventId: another.id, studentId: alice.id, status, registeredAt },
          {
            eventId: selected.id,
            studentId: excluded.id,
            status: status === 'CONFIRMED' ? 'CANCELLED' : 'CONFIRMED',
            registeredAt,
          },
        ],
      });
      for (const [index, attendee] of [alice, bob].entries()) {
        await list(
          { status, eventId: selected.id, page: index + 1, pageSize: 1 },
          owner.cookie,
        )
          .expect('Cache-Control', 'no-store')
          .expect(200, {
            items: [
              {
                id: ids[index],
                eventId: selected.id,
                eventTitle: selected.title,
                participantName: 'Test Participant',
                checkedInAt: null,
                email: attendee.email,
                registeredAt: registeredAt.toISOString(),
                status,
                cancellationReason,
              },
            ],
            page: index + 1,
            pageSize: 1,
            total: 2,
          });
      }
      await list(
        { status, eventId: selected.id, page: 3, pageSize: 1 },
        owner.cookie,
      ).expect(200, { items: [], page: 3, pageSize: 1, total: 2 });
      await list({ status, eventId: selected.id.toUpperCase() }, owner.cookie)
        .expect(200)
        .expect(({ body }) => {
          expect(body.total).toBe(2);
          expect(body.items.map((item: { id: string }) => item.id)).toEqual(
            ids,
          );
        });
      await list({ status }, owner.cookie)
        .expect(200)
        .expect(({ body }) => {
          expect(body.total).toBe(3);
          expect(body.items).toHaveLength(3);
          expect(
            body.items.map((item: { eventId: string }) => item.eventId).sort(),
          ).toEqual([selected.id, selected.id, another.id].sort());
        });
    },
  );

  it('returns the same empty envelope for unknown, empty or inaccessible events without bypassing ownership', async () => {
    const [empty, theirs, wrongCreator, wrongOrganization] = await Promise.all([
      event(),
      event({}, other),
      event({ createdById: other.id }),
      event({ organizationId: other.ownedOrganizations[0]!.id }),
    ]);
    await prisma.eventRegistration.createMany({
      data: [theirs, wrongCreator, wrongOrganization].flatMap(
        ({ id: eventId }) => [
          { eventId, studentId: alice.id, status: 'CONFIRMED' as const },
          { eventId, studentId: bob.id, status: 'CANCELLED' as const },
        ],
      ),
    });
    for (const status of ['CONFIRMED', 'CANCELLED']) {
      for (const eventId of [
        randomUUID(),
        empty.id,
        theirs.id,
        wrongCreator.id,
        wrongOrganization.id,
      ]) {
        await list({ status, eventId }, owner.cookie)
          .expect('Cache-Control', 'no-store')
          .expect(200, { items: [], page: 1, pageSize: 20, total: 0 });
      }
      await list({ status, eventId: theirs.id }, other.cookie)
        .expect(200)
        .expect(({ body }) => {
          expect(body.total).toBe(1);
          expect(body.items).toHaveLength(1);
          expect(body.items[0].eventId).toBe(theirs.id);
        });
    }
  });
});
