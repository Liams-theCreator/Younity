import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApplication } from '../src/config/application.js';
import { validateEnvironment } from '../src/config/environment.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { MailService } from '../src/auth/mail/mail.service.js';
import { OrganizerEventsService } from '../src/organizer-events/organizer-events.service.js';

describe('Organizer events with PostgreSQL and real JWT guards', () => {
  const mail = { sendEventUpdateEmail: vi.fn() };
  let app: INestApplication;
  let imageDirectory: string;
  const previousImageDirectory = process.env.EVENT_IMAGE_DIRECTORY;
  let prisma: PrismaService;
  let ownerId: string;
  let cookie: string;
  let otherCookie: string;
  const userIds: string[] = [];
  const categoryIds: string[] = [];
  const base = {
    title: 'S3-01 workflow',
    description: 'Isolated organizer event fixture',
    format: 'ONLINE' as const,
    onlineUrl: 'https://example.test/meeting',
    startDate: new Date(Date.now() + 7 * 86400000).toISOString(),
    endDate: new Date(Date.now() + 8 * 86400000).toISOString(),
    registrationMode: 'AUTOMATIC' as const,
    registrationDeadline: new Date(Date.now() + 6 * 86400000).toISOString(),
  };

  const path = (id: string) => `/api/organizer-events/${id}`;

  async function links(id: string) {
    return (await prisma.eventCategory.findMany({ where: { eventId: id } }))
      .map((link) => link.categoryId)
      .sort();
  }

  async function createDraft(fields: Record<string, unknown> = {}) {
    return request(app.getHttpServer())
      .post('/api/organizer-events')
      .set('Cookie', cookie)
      .send({ ...base, categoryIds: [categoryIds[0]], ...fields })
      .expect(201);
  }

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !decodeURIComponent(new URL(url).pathname).endsWith('_test')) {
      throw new Error(
        'Use an explicit isolated TEST_DATABASE_URL ending in _test',
      );
    }
    process.env.DATABASE_URL = url;
    imageDirectory = await mkdtemp(join(tmpdir(), 'younity-cover-e2e-'));
    process.env.EVENT_IMAGE_DIRECTORY = imageDirectory;
    const module = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailService)
      .useValue(mail)
      .compile();
    app = module.createNestApplication();
    app.use(cookieParser());
    configureApplication(app, validateEnvironment());
    await app.init();
    prisma = app.get(PrismaService);
    const jwt = app.get(JwtService);

    for (let index = 0; index < 2; index++) {
      const user = await prisma.user.create({
        data: {
          firstName: 'Event',
          lastName: 'Organizer',
          email: `s301-${randomUUID()}@example.test`,
          passwordHash: 'unused-fixture',
          role: 'ORGANIZER',
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
          ownedOrganizations: {
            create: {
              orgName: 'S3-01 fixture',
              type: 'COMMUNITY',
              representativeFullName: 'Test Organizer',
              academicPosition: 'Organizer',
              phoneNumber: '+212600000000',
              verificationStatus: 'APPROVED',
            },
          },
        },
      });
      userIds.push(user.id);
      const session = `access_token=${await jwt.signAsync({ sub: user.id })}`;
      if (index === 0) {
        ownerId = user.id;
        cookie = session;
      } else otherCookie = session;

      const category = await prisma.category.create({
        data: {
          name: `S3-01 ${randomUUID()}`,
          slug: `s301-${randomUUID()}`,
        },
      });
      categoryIds.push(category.id);
    }
  }, 30000);

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.managedEventImage.deleteMany({ where: { ownerId: { in: userIds } } });
        const events = { createdById: { in: userIds } };
        await prisma.notification.deleteMany({
          where: { OR: [{ event: events }, { userId: { in: userIds } }] },
        });
        await prisma.eventRegistration.deleteMany({ where: { event: events } });
        await prisma.eventCategory.deleteMany({ where: { event: events } });
        await prisma.event.deleteMany({ where: events });
        await prisma.category.deleteMany({
          where: { id: { in: categoryIds } },
        });
        await prisma.organization.deleteMany({
          where: { ownerId: { in: userIds } },
        });
        await prisma.studentProfile.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
    } finally {
      await app?.close();
      if (imageDirectory) await rm(imageDirectory, { recursive: true, force: true });
      if (previousImageDirectory === undefined) delete process.env.EVENT_IMAGE_DIRECTORY;
      else process.env.EVENT_IMAGE_DIRECTORY = previousImageDirectory;
    }
  });

  it('lists only the current approved organizer’s drafts', async () => {
    const own = await createDraft({ title: 'Organizer draft list fixture' });
    const other = await request(app.getHttpServer())
      .post('/api/organizer-events')
      .set('Cookie', otherCookie)
      .send({ ...base, title: 'Other organizer draft' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/organizer-events/publish')
      .set('Cookie', cookie)
      .send({ ...base, categoryIds: [categoryIds[0]] })
      .expect(201);
    const list = () => request(app.getHttpServer()).get('/api/organizer-events');

    await list().expect(401);
    const result = await list().set('Cookie', cookie).expect(200);
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.body).toEqual({ drafts: [{
      id: own.body.id,
      title: own.body.title,
      updatedAt: own.body.updatedAt,
      startDate: own.body.startDate,
      format: 'ONLINE',
      location: null,
      imageUrl: null,
    }] });
    const otherList = await list().set('Cookie', otherCookie).expect(200);
    expect(otherList.body.drafts.map((draft: { id: string }) => draft.id)).toEqual([other.body.id]);

    await request(app.getHttpServer())
      .post(path(own.body.id) + '/publish')
      .set('Cookie', cookie)
      .expect(200);
    const afterPublish = await list().set('Cookie', cookie).expect(200);
    expect(afterPublish.body.drafts).toEqual([]);

    const where = { ownerId };
    await prisma.organization.updateMany({ where, data: { verificationStatus: 'REJECTED' } });
    try {
      await list().set('Cookie', cookie).expect(403);
    } finally {
      await prisma.organization.updateMany({ where, data: { verificationStatus: 'APPROVED' } });
    }
  });

  it('discovers only public events with combined filters and protected details', async () => {
    const q = randomUUID();
    const [{ slug: category }] = await prisma.category.findMany({
      where: { id: categoryIds[0] },
    });
    const fields = {
      ...base,
      title: `Workshop ${q}`,
      format: 'HYBRID',
      location: 'Campus, Rabat',
      categoryIds: [categoryIds[0]],
    };
    const draft = await createDraft(fields);
    const published = await request(app.getHttpServer())
      .post('/api/organizer-events/publish')
      .set('Cookie', cookie)
      .send({
        ...fields,
        registrationMode: 'EXTERNAL',
        externalRegistrationUrl: 'https://example.test/register',
      })
      .expect(201);
    const day = base.startDate.slice(0, 10);
    const filters = { q: q.toUpperCase(), category, city: 'rABAT', format: 'HYBRID', from: day, to: day };
    const list = (query: Record<string, string | number>) =>
      request(app.getHttpServer()).get('/api/events').query(query);

    const result = await list(filters).expect(200);
    expect(result.headers['cache-control']).toBe('private, no-store');
    expect(result.body).toMatchObject({ page: 1, pageSize: 12, total: 1 });
    expect(result.body.items).toEqual([expect.objectContaining({ id: published.body.id })]);
    expect(result.body.items[0]).not.toHaveProperty('description');
    expect(result.body.items[0]).not.toHaveProperty('externalRegistrationUrl');
    expect(result.body.categories).toContainEqual(expect.objectContaining({ slug: category }));
    for (const change of [
      { category: 'unknown' }, { city: 'Tangier' }, { format: 'ONLINE' },
      { from: '2000-01-01', to: '2000-01-01' }, { q: '%' },
    ]) {
      const empty = await list({ ...filters, ...change }).expect(200);
      expect(empty.body).toMatchObject({ items: [], total: 0, categories: result.body.categories });
    }
    await list({ ...filters, pageSize: 101 }).expect(400);
    await list({ ...filters, from: '2027-02-30' }).expect(400);
    await list({ from: '2027-02-01', to: '2027-01-01' }).expect(400);

    const detail = await request(app.getHttpServer()).get(`/api/events/${published.body.id}`).expect(200);
    expect(detail.body.event).toEqual({
      ...result.body.items[0],
      description: base.description,
      externalRegistrationUrl: 'https://example.test/register',
    });
    expect(detail.body.event).not.toHaveProperty('onlineUrl');
    expect(detail.body.event).not.toHaveProperty('createdById');
    await request(app.getHttpServer()).get(`/api/events/${draft.body.id}`).expect(404);
    await request(app.getHttpServer()).get(`/api/events/${randomUUID()}`).expect(404);
  });

  it('archives ended events while preserving public links, search and organization history', async () => {
    const marker = randomUUID();
    const now = Date.now();
    const hour = 60 * 60 * 1000;

    async function fixture(hoursUntilEnd: number, durationHours = 1) {
      const result = await request(app.getHttpServer())
        .post('/api/organizer-events/publish')
        .set('Cookie', cookie)
        .send({ ...base, title: marker, categoryIds: [categoryIds[0]] })
        .expect(201);
      const endDate = new Date(now + hoursUntilEnd * hour);
      return prisma.event.update({
        where: { id: result.body.id },
        data: {
          startDate: new Date(endDate.getTime() - durationHours * hour),
          endDate,
          registrationDeadline: null,
        },
      });
    }

    const recent = await fixture(-47);
    const mostRecent = await fixture(-1 / 60, 60);
    const completed = await fixture(-49);
    await prisma.event.update({ where: { id: completed.id }, data: { status: 'COMPLETED' } });
    const older = await fixture(-72);
    const ongoing = await fixture(1, 4);
    const upcoming = await fixture(48);
    const removed = await fixture(-3);
    await prisma.event.update({ where: { id: removed.id }, data: { removedAt: new Date() } });
    const draft = await createDraft({ title: marker });

    const feed = await request(app.getHttpServer()).get('/api/events').query({ pageSize: 100 }).expect(200);
    const feedIds = feed.body.items.map((item: { id: string }) => item.id);
    expect(feedIds).toEqual(expect.arrayContaining([upcoming.id, ongoing.id]));
    for (const { id } of [mostRecent, removed, older]) expect(feedIds).not.toContain(id);

    const list = await request(app.getHttpServer())
      .get('/api/events')
      .query({ q: marker })
      .expect(200);
    expect(list.body).toMatchObject({
      total: 6,
      items: [upcoming, ongoing, mostRecent, recent, completed, older].map(({ id, endDate }) => ({
        id, ended: endDate.getTime() <= now, registrationMode: 'AUTOMATIC', registrationDeadline: null, availability: 'CLOSED',
      })),
    });
    const secondPage = await request(app.getHttpServer())
      .get('/api/events')
      .query({ q: marker, page: 2, pageSize: 2, format: 'ONLINE' })
      .expect(200);
    expect(secondPage.body).toMatchObject({
      total: 6,
      items: [{ id: mostRecent.id }, { id: recent.id }],
    });
    for (const { id, endDate } of [upcoming, ongoing, mostRecent, recent, completed, older]) {
      const detail = await request(app.getHttpServer()).get(`/api/events/${id}`).expect(200);
      expect(detail.body.event).toMatchObject({
        ended: endDate.getTime() <= now,
        registrationDeadline: null,
        availability: 'CLOSED',
      });
      expect(detail.body.event).not.toHaveProperty('onlineUrl');
    }
    for (const { id } of [removed, draft.body]) {
      await request(app.getHttpServer()).get(`/api/events/${id}`).expect(404);
    }
    const history = await request(app.getHttpServer()).get(`/api/organizations/${older.organizationId}`).expect(200);
    expect(history.body.organization).toEqual({ id: older.organizationId, name: 'S3-01 fixture' });
    expect(history.body.pastEvents.map((item: { id: string }) => item.id)).toEqual([
      mostRecent.id, recent.id, completed.id, older.id,
    ]);
    for (const item of history.body.pastEvents) {
      expect(item).not.toHaveProperty('onlineUrl');
      expect(item).not.toHaveProperty('registrations');
    }
  });

  it('ranks student interests before pagination while preserving anonymous browsing', async () => {
    const marker = randomUUID();
    const category = await prisma.category.findUniqueOrThrow({
      where: { slug: 'ai-data' },
    });
    const student = await prisma.user.create({
      data: {
        firstName: 'Discovery', lastName: 'Student', email: `${marker}@example.test`,
        passwordHash: 'unused-fixture', role: 'STUDENT', status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        studentProfile: { create: { interests: ['AI_DATA'] } },
      },
    });
    userIds.push(student.id);
    const studentCookie = `access_token=${await app.get(JwtService).signAsync({ sub: student.id })}`;

    async function publish(categoryId: string, delay: number) {
      return request(app.getHttpServer()).post('/api/organizer-events/publish')
        .set('Cookie', cookie)
        .send({
          ...base, title: marker, categoryIds: [categoryId],
          startDate: new Date(Date.parse(base.startDate) + delay).toISOString(),
        })
        .expect(201);
    }

    const sooner = await publish(categoryIds[0], 0);
    const matched = await publish(category.id, 3600000);
    await prisma.event.update({ where: { id: matched.body.id }, data: { status: 'FULL' } });

    const list = (session?: string, page = 1) => {
      const req = request(app.getHttpServer()).get('/api/events')
        .query({ q: marker, page, pageSize: 1 });
      return session ? req.set('Cookie', session) : req;
    };

    const anonymous = await list().expect(200);
    expect(anonymous.body).toMatchObject({ total: 2, items: [{ id: sooner.body.id }] });
    const invalidSession = await list('access_token=invalid').expect(200);
    expect(invalidSession.body).toEqual(anonymous.body);
    const personalized = await list(studentCookie).expect(200);
    expect(personalized.body).toMatchObject({ total: 2, items: [{ id: matched.body.id, availability: 'FULL' }] });
    const next = await list(studentCookie, 2).expect(200);
    expect(next.body).toMatchObject({ page: 2, total: 2, items: [{ id: sooner.body.id }] });
    for (const [sort, first, second] of [
      ['soonest', sooner.body.id, matched.body.id],
      ['latest', matched.body.id, sooner.body.id],
    ]) {
      for (const session of [undefined, studentCookie]) {
        const a = await list(session).query({ sort }).expect(200);
        const b = await list(session, 2).query({ sort }).expect(200);
        expect([a.body.items[0].id, b.body.items[0].id]).toEqual([first, second]);
      }
    }
    await list().query({ sort: 'unknown' }).expect(400);
    const detail = await request(app.getHttpServer()).get(`/api/events/${matched.body.id}`).expect(200);
    expect(detail.body.event).toMatchObject({ availability: 'FULL', externalRegistrationUrl: null });

    await prisma.event.update({ where: { id: sooner.body.id }, data: { capacity: 1 } });
    await prisma.eventRegistration.create({
      data: { eventId: sooner.body.id, studentId: student.id, status: 'CONFIRMED' },
    });
    const atCapacity = await list().expect(200);
    expect(atCapacity.body.items).toMatchObject([{ id: sooner.body.id, availability: 'FULL' }]);

    const ongoing = await publish(category.id, 7200000);
    await prisma.event.update({
      where: { id: ongoing.body.id },
      data: { startDate: new Date(Date.now() - 3600000) },
    });
    const third = await list(studentCookie, 3).expect(200);
    expect(third.body).toMatchObject({ total: 3, items: [{ id: ongoing.body.id }] });
    const second = await list(studentCookie, 2).expect(200);
    expect(second.body).toMatchObject({ total: 3, items: [{ id: sooner.body.id }] });
  });

  it('directly publishes with category links and preserves the event response fields', async () => {
    const result = await request(app.getHttpServer())
      .post('/api/organizer-events/publish')
      .set('Cookie', cookie)
      .send({ ...base, categoryIds })
      .expect(201);
    expect(result.body).toMatchObject({
      ...base,
      createdById: ownerId,
      status: 'PUBLISHED',
    });
    expect(result.body.categoryIds.sort()).toEqual([...categoryIds].sort());
    expect(result.body).not.toHaveProperty('categories');
    expect(await links(result.body.id)).toEqual([...categoryIds].sort());
    await request(app.getHttpServer())
      .patch(path(result.body.id))
      .set('Cookie', cookie)
      .send({ categoryIds: [] })
      .expect(400);
    await request(app.getHttpServer())
      .post(`${path(result.body.id)}/publish`)
      .set('Cookie', cookie)
      .expect(409);
  });

  describe('draft deletion', () => {
    it('returns 204 and removes the owned draft and its category links', async () => {
      const draft = await createDraft({ categoryIds });
      expect(await links(draft.body.id)).toEqual([...categoryIds].sort());
      const response = await request(app.getHttpServer())
        .delete(path(draft.body.id))
        .set('Cookie', cookie)
        .expect(204);
      expect(response.text).toBe('');
      expect(
        await prisma.event.findUnique({ where: { id: draft.body.id } }),
      ).toBeNull();
      expect(await links(draft.body.id)).toEqual([]);
      expect(
        await prisma.category.count({ where: { id: { in: categoryIds } } }),
      ).toBe(categoryIds.length);
      await request(app.getHttpServer())
        .delete(path(draft.body.id))
        .set('Cookie', cookie)
        .expect(404);
    });

    it('returns 404 for another organizer’s draft and preserves its fields and links', async () => {
      const draft = await request(app.getHttpServer())
        .post('/api/organizer-events')
        .set('Cookie', otherCookie)
        .send({ ...base, categoryIds })
        .expect(201);
      const before = await prisma.event.findUniqueOrThrow({
        where: { id: draft.body.id },
      });
      await request(app.getHttpServer())
        .delete(path(draft.body.id))
        .set('Cookie', cookie)
        .expect(404);
      expect(
        await prisma.event.findUniqueOrThrow({ where: { id: draft.body.id } }),
      ).toEqual(before);
      expect(await links(draft.body.id)).toEqual([...categoryIds].sort());
    });

    it('returns 409 for an owned published event and preserves its fields and links', async () => {
      const published = await request(app.getHttpServer())
        .post('/api/organizer-events/publish')
        .set('Cookie', cookie)
        .send({ ...base, categoryIds })
        .expect(201);
      const before = await prisma.event.findUniqueOrThrow({
        where: { id: published.body.id },
      });
      await request(app.getHttpServer())
        .delete(path(published.body.id))
        .set('Cookie', cookie)
        .expect(409);
      expect(
        await prisma.event.findUniqueOrThrow({
          where: { id: published.body.id },
        }),
      ).toEqual(before);
      expect(await links(published.body.id)).toEqual([...categoryIds].sort());
    });

    it('rolls back category-link deletion if the final event deletion fails', async () => {
      const draft = await createDraft({ categoryIds });
      const before = await prisma.event.findUniqueOrThrow({
        where: { id: draft.body.id },
      });
      const name = `fail_draft_delete_${randomUUID().replaceAll('-', '')}`;
      await prisma.$executeRawUnsafe(
        `CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Injected draft deletion failure'; END $$`,
      );
      try {
        await prisma.$executeRawUnsafe(
          `CREATE TRIGGER ${name} BEFORE DELETE ON events FOR EACH ROW WHEN (OLD.id = '${draft.body.id}'::uuid) EXECUTE FUNCTION ${name}()`,
        );
        await expect(
          app.get(OrganizerEventsService).deleteDraft(ownerId, draft.body.id),
        ).rejects.toThrow();
        expect(
          await prisma.event.findUniqueOrThrow({ where: { id: draft.body.id } }),
        ).toEqual(before);
        expect(await links(draft.body.id)).toEqual([...categoryIds].sort());
      } finally {
        await prisma.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS ${name} ON events`,
        );
        await prisma.$executeRawUnsafe(`DROP FUNCTION ${name}()`);
      }
    });
  });

  describe('published event booking notifications', () => {
    beforeEach(() => mail.sendEventUpdateEmail.mockReset());

    async function bookedEvent(
      statuses: ('CONFIRMED' | 'CANCELLED')[],
      capacity: number | null = null,
    ) {
      const result = await request(app.getHttpServer())
        .post('/api/organizer-events/publish')
        .set('Cookie', cookie)
        .send({
          ...base,
          format: 'IN_PERSON',
          location: 'Old venue',
          capacity,
          categoryIds: [categoryIds[0]],
        })
        .expect(201);
      const bookings = [];
      for (const status of statuses) {
        const student = await prisma.user.create({
          data: {
            firstName: 'Booked',
            lastName: 'Student',
            email: `event-edit-${randomUUID()}@example.test`,
            passwordHash: 'unused-fixture',
            role: 'STUDENT',
            status: 'ACTIVE',
            emailVerifiedAt: new Date(),
          },
        });
        userIds.push(student.id);
        const booking = await prisma.eventRegistration.create({
          data: {
            eventId: result.body.id,
            studentId: student.id,
            status,
          },
        });
        bookings.push({ ...booking, email: student.email });
      }
      return { event: result.body, bookings };
    }

    it('includes the stored status in the organizer’s published-event list', async () => {
      const { event } = await bookedEvent([]);
      await prisma.event.update({
        where: { id: event.id },
        data: { status: 'FULL' },
      });

      const result = await request(app.getHttpServer())
        .get('/api/organizer-events/published')
        .set('Cookie', cookie)
        .expect(200);
      expect(result.body.events).toContainEqual(
        expect.objectContaining({ id: event.id, status: 'FULL' }),
      );
    });

    it('keeps a published capacity fixed until its confirmed bookings are cancelled', async () => {
      const { event, bookings } = await bookedEvent(['CONFIRMED', 'CONFIRMED'], 3);
      for (const capacity of [1, 4, null]) {
        const result = await request(app.getHttpServer())
          .patch(path(event.id))
          .set('Cookie', cookie)
          .send({ title: 'Rejected edit', capacity })
          .expect(409);
        expect(result.body).toMatchObject({ code: 'CAPACITY_LOCKED' });
      }
      const saved = await request(app.getHttpServer())
        .get(path(event.id))
        .set('Cookie', cookie)
        .expect(200);
      expect(saved.body).toMatchObject({ title: event.title, capacity: 3 });

      await request(app.getHttpServer())
        .patch(path(event.id))
        .set('Cookie', cookie)
        .send({ title: 'Allowed edit', capacity: 3 })
        .expect(200);
      await prisma.eventRegistration.updateMany({
        where: { id: { in: bookings.map(({ id }) => id) } },
        data: { status: 'CANCELLED' },
      });
      const updated = await request(app.getHttpServer())
        .patch(path(event.id))
        .set('Cookie', cookie)
        .send({ capacity: null })
        .expect(200);
      expect(updated.body).toMatchObject({ title: 'Allowed edit', capacity: null });
      expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
    });

    it.each(['dates', 'venue'] as const)(
      'saves a %s edit after bookings and emails each confirmed student after commit',
      async (field) => {
        const { event, bookings } = await bookedEvent([
          'CONFIRMED',
          'CONFIRMED',
          'CANCELLED',
        ]);
        const patch =
          field === 'venue'
            ? { location: 'New venue' }
            : {
                startDate: new Date(
                  Date.parse(base.startDate) + 3600000,
                ).toISOString(),
                endDate: new Date(
                  Date.parse(base.endDate) + 3600000,
                ).toISOString(),
              };
        const persistedAtDelivery: unknown[] = [];
        mail.sendEventUpdateEmail.mockImplementation(async () => {
          persistedAtDelivery.push(
            await prisma.event.findUniqueOrThrow({ where: { id: event.id } }),
          );
        });
        const saved = await request(app.getHttpServer())
          .patch(path(event.id))
          .set('Cookie', cookie)
          .send(patch)
          .expect(200);
        expect(saved.body).toMatchObject({ ...patch, status: 'PUBLISHED' });
        expect(mail.sendEventUpdateEmail).toHaveBeenCalledTimes(2);
        for (const booking of bookings.filter((b) => b.status === 'CONFIRMED')) {
          expect(mail.sendEventUpdateEmail).toHaveBeenCalledWith({
            recipient: booking.email,
            eventId: event.id,
            eventName: base.title,
            changes:
              field === 'venue'
                ? [
                    {
                      field: 'location',
                      before: 'Old venue',
                      after: 'New venue',
                    },
                  ]
                : [
                    {
                      field: 'startDate',
                      before: base.startDate,
                      after: patch.startDate,
                    },
                    {
                      field: 'endDate',
                      before: base.endDate,
                      after: patch.endDate,
                    },
                  ],
          });
        }
        expect(persistedAtDelivery).toHaveLength(2);
        for (const row of persistedAtDelivery) {
          expect(row).toMatchObject(
            field === 'venue'
              ? patch
              : {
                  startDate: new Date(patch.startDate!),
                  endDate: new Date(patch.endDate!),
                },
          );
        }
        for (const booking of bookings) {
          expect(
            await prisma.eventRegistration.findUniqueOrThrow({
              where: { id: booking.id },
            }),
          ).toEqual(
            expect.objectContaining({
              status: booking.status,
              updatedAt: booking.updatedAt,
            }),
          );
        }
      },
    );

    it('does not email an unchanged PATCH or edits limited to title and image', async () => {
      const { event } = await bookedEvent(['CONFIRMED']);
      for (const patch of [
        {},
        {
          startDate: base.startDate,
          endDate: base.endDate,
          location: 'Old venue',
        },
        { title: 'New title', imageUrl: 'https://example.test/new.png' },
      ]) {
        await request(app.getHttpServer())
          .patch(path(event.id))
          .set('Cookie', cookie)
          .send(patch)
          .expect(200);
      }
      expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
    });

    it('does not email cancelled bookings when the venue changes', async () => {
      const { event, bookings } = await bookedEvent(['CANCELLED']);
      await request(app.getHttpServer())
        .patch(path(event.id))
        .set('Cookie', cookie)
        .send({ location: 'New venue' })
        .expect(200);
      expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
      expect(
        await prisma.eventRegistration.findUniqueOrThrow({
          where: { id: bookings[0]!.id },
        }),
      ).toMatchObject({ status: 'CANCELLED' });
    });

    it('waits for a concurrent booking cancellation before selecting recipients', async () => {
      const { event, bookings } = await bookedEvent(['CONFIRMED']);
      let locked!: (pid: number) => void;
      const lockAcquired = new Promise<number>((resolve) => {
        locked = resolve;
      });
      let release!: () => void;
      const canCommit = new Promise<void>((resolve) => {
        release = resolve;
      });
      const cancellation = prisma.$transaction(async (tx) => {
        // Match the booking service's cancellation transaction and lock order.
        await tx.$queryRaw`SELECT id FROM events WHERE id = ${event.id}::uuid FOR UPDATE`;
        await tx.eventRegistration.update({
          where: { id: bookings[0]!.id },
          data: { status: 'CANCELLED' },
        });
        const [{ pid }] = await tx.$queryRaw<
          { pid: number }[]
        >`SELECT pg_backend_pid() AS pid`;
        locked(pid);
        await canCommit;
      });
      const pid = await lockAcquired;
      const patch = request(app.getHttpServer())
        .patch(path(event.id))
        .set('Cookie', cookie)
        .send({ location: 'New venue' })
        .then((response) => response);
      try {
        await expect
          .poll(
            async () => {
              const [{ waiting }] = await prisma.$queryRaw<
                { waiting: boolean }[]
              >`
              SELECT EXISTS (
                SELECT 1 FROM pg_stat_activity
                WHERE ${pid}::integer = ANY(pg_blocking_pids(pid))
              ) AS waiting`;
              return waiting;
            },
            { timeout: 2000 },
          )
          .toBe(true);
        expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
      } finally {
        release();
        await cancellation;
        await patch;
      }
      expect((await patch).status).toBe(200);
      expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
      expect(
        await prisma.eventRegistration.findUniqueOrThrow({
          where: { id: bookings[0]!.id },
        }),
      ).toMatchObject({ status: 'CANCELLED' });
    });

    it('keeps published validation and ownership checks after bookings', async () => {
      const { event } = await bookedEvent(['CONFIRMED']);
      await request(app.getHttpServer())
        .patch(path(event.id))
        .set('Cookie', otherCookie)
        .send({ location: 'Other venue' })
        .expect(404);
      for (const patch of [
        { location: null },
        { endDate: base.startDate },
        { registrationDeadline: null },
      ]) {
        await request(app.getHttpServer())
          .patch(path(event.id))
          .set('Cookie', cookie)
          .send(patch)
          .expect(400);
      }
      expect(
        await prisma.event.findUniqueOrThrow({ where: { id: event.id } }),
      ).toMatchObject({ location: 'Old venue' });
      expect(mail.sendEventUpdateEmail).not.toHaveBeenCalled();
    });
  });

  it('saves, reloads, edits and publishes the same draft with persistent categories', async () => {
    const draft = await createDraft({
      registrationDeadline: null,
      categoryIds: [],
    });
    expect(draft.body).toMatchObject({
      status: 'DRAFT',
      categoryIds: [],
      registrationDeadline: null,
    });
    const edit = await request(app.getHttpServer())
      .patch(path(draft.body.id))
      .set('Cookie', cookie)
      .send({
        title: 'Edited event',
        categoryIds,
        registrationDeadline: base.registrationDeadline,
      })
      .expect(200);
    const read = await request(app.getHttpServer())
      .get(path(draft.body.id))
      .set('Cookie', cookie)
      .expect(200);
    expect(read.headers['cache-control']).toBe('no-store');
    expect(read.body).toEqual(edit.body);
    const published = await request(app.getHttpServer())
      .post(`${path(draft.body.id)}/publish`)
      .set('Cookie', cookie)
      .expect(200);
    expect(published.body).toMatchObject({
      id: draft.body.id,
      title: 'Edited event',
      status: 'PUBLISHED',
    });
    expect(await links(draft.body.id)).toEqual([...categoryIds].sort());
  });

  it('preserves omitted categories, replaces the list, and clears it with []', async () => {
    const draft = await createDraft();
    for (const [fields, expected] of [
      [{ title: 'Only title changed' }, [categoryIds[0]]],
      [{ categoryIds }, categoryIds],
      [{ categoryIds: [categoryIds[1]] }, [categoryIds[1]]],
      [{ categoryIds: [] }, []],
    ] as const) {
      const result = await request(app.getHttpServer())
        .patch(path(draft.body.id))
        .set('Cookie', cookie)
        .send(fields)
        .expect(200);
      expect(result.body.categoryIds.sort()).toEqual([...expected].sort());
      expect(await links(draft.body.id)).toEqual([...expected].sort());
    }
    await request(app.getHttpServer())
      .post(`${path(draft.body.id)}/publish`)
      .set('Cookie', cookie)
      .expect(400);
    expect(
      await prisma.event.findUniqueOrThrow({ where: { id: draft.body.id } }),
    ).toMatchObject({ status: 'DRAFT' });
  });

  it.each([
    { categoryIds: undefined },
    { categoryIds: [] },
    { categoryIds: [randomUUID()] },
    { categoryIds: ['invalid'] },
    { registrationDeadline: undefined },
    { registrationDeadline: null },
    { registrationDeadline: base.endDate },
    { registrationMode: 'EXTERNAL', externalRegistrationUrl: null },
    {
      registrationMode: 'EXTERNAL',
      externalRegistrationUrl: 'ftp://example.test/register',
    },
  ])(
    'rejects invalid direct publication without creating a row: %j',
    async (fields) => {
      const count = await prisma.event.count({
        where: { createdById: ownerId },
      });
      const result = await request(app.getHttpServer())
        .post('/api/organizer-events/publish')
        .set('Cookie', cookie)
        .send({ ...base, categoryIds: [categoryIds[0]], ...fields })
        .expect(400);
      expect(JSON.stringify(result.body.message)).toMatch(
        /categoryIds|registrationDeadline|externalRegistrationUrl/,
      );
      expect(
        await prisma.event.count({ where: { createdById: ownerId } }),
      ).toBe(count);
    },
  );

  it.each([
    { categoryIds: [] },
    { registrationDeadline: null },
    { registrationDeadline: undefined },
  ])(
    'keeps incomplete saved events DRAFT on rejected publication: %j',
    async (fields) => {
      const draft = await createDraft(fields);
      const before = await prisma.event.findUniqueOrThrow({
        where: { id: draft.body.id },
      });
      const savedLinks = await links(draft.body.id);
      await request(app.getHttpServer())
        .post(`${path(draft.body.id)}/publish`)
        .set('Cookie', cookie)
        .expect(400);
      expect(
        await prisma.event.findUniqueOrThrow({ where: { id: draft.body.id } }),
      ).toEqual(before);
      expect(await links(draft.body.id)).toEqual(savedLinks);
    },
  );

  it('rejects an unknown PATCH category without changing event fields or links', async () => {
    const draft = await createDraft();
    const before = await prisma.event.findUniqueOrThrow({
      where: { id: draft.body.id },
    });
    await request(app.getHttpServer())
      .patch(path(draft.body.id))
      .set('Cookie', cookie)
      .send({ title: 'Must not save', categoryIds: [randomUUID()] })
      .expect(400);
    expect(
      await prisma.event.findUniqueOrThrow({ where: { id: draft.body.id } }),
    ).toEqual(before);
    expect(await links(draft.body.id)).toEqual([categoryIds[0]]);
  });

  it('rejects another approved organizer on read, edit and publish', async () => {
    const draft = await createDraft();
    await request(app.getHttpServer())
      .get(path(draft.body.id))
      .set('Cookie', otherCookie)
      .expect(404);
    await request(app.getHttpServer())
      .patch(path(draft.body.id))
      .set('Cookie', otherCookie)
      .send({ title: 'Other organizer', categoryIds: [] })
      .expect(404);
    await request(app.getHttpServer())
      .post(`${path(draft.body.id)}/publish`)
      .set('Cookie', otherCookie)
      .expect(404);
    expect(await links(draft.body.id)).toEqual([categoryIds[0]]);
    expect(
      await prisma.event.findUniqueOrThrow({ where: { id: draft.body.id } }),
    ).toMatchObject({ status: 'DRAFT', title: base.title });
  });

  it('rejects edits and publication from a tab with an older draft', async () => {
    const draft = await createDraft();
    const id = draft.body.id;
    const previous = await prisma.event.update({
      where: { id },
      data: { updatedAt: new Date(Date.now() + 10000) },
    });
    const version = JSON.stringify(previous.updatedAt.toISOString());
    const url = path(id);
    const changed = await request(app.getHttpServer()).patch(url).set('Cookie', cookie)
      .set('If-Match', version).send({ title: 'Reviewed in another tab' }).expect(200);
    expect(Date.parse(changed.body.updatedAt)).toBeGreaterThan(previous.updatedAt.getTime());
    await request(app.getHttpServer()).patch(url).set('Cookie', cookie)
      .set('If-Match', version).send({ title: 'Lost update' }).expect(409);
    await request(app.getHttpServer()).post(url + '/publish').set('Cookie', cookie)
      .set('If-Match', version).expect(409);
    expect(await prisma.event.findUniqueOrThrow({ where: { id } }))
      .toMatchObject({ status: 'DRAFT', title: 'Reviewed in another tab' });
  });

  it.each(['edit', 'publish'])(
    'rejects a concurrent category change during %s',
    async (action) => {
      const draft = await createDraft();
      // Keep the old timestamp distinct even on fast machines.
      await prisma.event.update({
        where: { id: draft.body.id },
        data: { updatedAt: new Date(Date.now() - 10000) },
      });
      const service = app.get(OrganizerEventsService);
      const findOne = service.findOne.bind(service);
      // Inject a committed competing writer after the read; all SQL remains real.
      const read = vi
        .spyOn(service, 'findOne')
        .mockImplementationOnce(async (userId, id) => {
          const snapshot = await findOne(userId, id);
          const concurrent = await request(app.getHttpServer())
            .patch(path(id))
            .set('Cookie', cookie)
            .send({ categoryIds: [categoryIds[1]] })
            .expect(200);
          expect(new Date(concurrent.body.updatedAt).getTime()).toBeGreaterThan(
            snapshot.updatedAt.getTime(),
          );
          return snapshot;
        });
      try {
        if (action === 'edit') {
          await request(app.getHttpServer())
            .patch(path(draft.body.id))
            .set('Cookie', cookie)
            .send({ title: 'Stale change', categoryIds: [] })
            .expect(409);
        } else {
          await request(app.getHttpServer())
            .post(`${path(draft.body.id)}/publish`)
            .set('Cookie', cookie)
            .expect(409);
        }
        expect(await links(draft.body.id)).toEqual([categoryIds[1]]);
        expect(
          await prisma.event.findUniqueOrThrow({
            where: { id: draft.body.id },
          }),
        ).toMatchObject({ status: 'DRAFT', title: base.title });
      } finally {
        read.mockRestore();
      }
    },
  );

  it.each(['AUTOMATIC', 'EXTERNAL'])('requires a deadline on both publish paths in %s mode', async (registrationMode) => {
    const fields = {
      registrationMode,
      externalRegistrationUrl:
        registrationMode === 'EXTERNAL' ? 'https://example.test/register' : null,
    };
    const form = { ...base, categoryIds, ...fields };
    const missing = { ...form, registrationDeadline: undefined };
    const rejected = await request(app.getHttpServer())
      .post('/api/organizer-events/publish')
      .set('Cookie', cookie)
      .send(missing)
      .expect(400);
    expect(rejected.body.message).toBe('registrationDeadline is required');
    const draft = await createDraft({ ...fields, registrationDeadline: undefined });
    expect(draft.body.registrationDeadline).toBeNull();
    const draftPath = path(draft.body.id);
    const rejectedDraft = await request(app.getHttpServer())
      .post(`${draftPath}/publish`)
      .set('Cookie', cookie)
      .expect(400);
    expect(rejectedDraft.body.message).toBe('registrationDeadline is required');
    await request(app.getHttpServer())
      .patch(draftPath)
      .set('Cookie', cookie)
      .send({ registrationDeadline: base.registrationDeadline })
      .expect(200);
    const publishedDraft = await request(app.getHttpServer())
      .post(`${draftPath}/publish`)
      .set('Cookie', cookie)
      .expect(200);
    expect(publishedDraft.body).toMatchObject({
      status: 'PUBLISHED', registrationMode, registrationDeadline: base.registrationDeadline,
    });
    const published = await request(app.getHttpServer())
      .post('/api/organizer-events/publish')
      .set('Cookie', cookie)
      .send(form)
      .expect(201);
    expect(published.body).toMatchObject({
      status: 'PUBLISHED', registrationMode, registrationDeadline: base.registrationDeadline,
    });
  });

  it.each([
    ['edit', 'edit'],
    ['edit', 'publish'],
    ['publish', 'publish'],
  ] as const)(
    'allows only one simultaneous %s / %s using the same snapshot',
    async (first, second) => {
      const draft = await createDraft();
      const service = app.get(OrganizerEventsService);
      const findOne = service.findOne.bind(service);
      let release!: () => void;
      const bothRead = new Promise<void>((resolve) => {
        release = resolve;
      });
      let arrivals = 0;
      // Hold both requests after their reads so they genuinely compete on one version.
      const read = vi
        .spyOn(service, 'findOne')
        .mockImplementation(async (userId, id) => {
          const snapshot = await findOne(userId, id);
          if (++arrivals === 2) release();
          await bothRead;
          return snapshot;
        });
      const actions = [first, second];
      try {
        const responses = await Promise.all(
          actions.map((action, index) =>
            action === 'publish'
              ? request(app.getHttpServer())
                  .post(`${path(draft.body.id)}/publish`)
                  .set('Cookie', cookie)
              : request(app.getHttpServer())
                  .patch(path(draft.body.id))
                  .set('Cookie', cookie)
                  .send({
                    title: `Competing edit ${index}`,
                    categoryIds: [categoryIds[1]],
                  }),
          ),
        );
        expect(
          responses.map((response) => response.status).sort((a, b) => a - b),
        ).toEqual([200, 409]);
        const winner = responses.findIndex(
          (response) => response.status === 200,
        );
        const saved = await prisma.event.findUniqueOrThrow({
          where: { id: draft.body.id },
        });
        expect(saved.status).toBe(
          actions[winner] === 'publish' ? 'PUBLISHED' : 'DRAFT',
        );
        expect(saved.title).toBe(
          actions[winner] === 'publish'
            ? base.title
            : `Competing edit ${winner}`,
        );
        expect(await links(draft.body.id)).toEqual([
          categoryIds[actions[winner] === 'publish' ? 0 : 1],
        ]);
      } finally {
        release();
        read.mockRestore();
      }
    },
  );

  it('rolls back event fields and links if PostgreSQL rejects category persistence', async () => {
    const draft = await createDraft();
    const before = await prisma.event.findUniqueOrThrow({
      where: { id: draft.body.id },
    });
    const count = await prisma.event.count({ where: { createdById: ownerId } });
    const name = `fail_s301_${randomUUID().replaceAll('-', '')}`;
    // Match the existing failure-injection convention; identifiers are generated UUIDs.
    await prisma.$executeRawUnsafe(
      `CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Injected S3-01 category persistence failure'; END $$`,
    );
    try {
      await prisma.$executeRawUnsafe(
        `CREATE TRIGGER ${name} BEFORE INSERT ON event_categories FOR EACH ROW WHEN (NEW.category_id = '${categoryIds[1]}'::uuid) EXECUTE FUNCTION ${name}()`,
      );
      const service = app.get(OrganizerEventsService);
      await expect(
        service.update(ownerId, draft.body.id, {
          title: 'Must roll back',
          categoryIds: [categoryIds[1]!],
        }),
      ).rejects.toThrow();
      expect(
        await prisma.event.findUniqueOrThrow({ where: { id: draft.body.id } }),
      ).toEqual(before);
      expect(await links(draft.body.id)).toEqual([categoryIds[0]]);
      await expect(
        service.publish(ownerId, { ...base, categoryIds: [categoryIds[1]!] }),
      ).rejects.toThrow();
      expect(
        await prisma.event.count({ where: { createdById: ownerId } }),
      ).toBe(count);
    } finally {
      await prisma.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS ${name} ON event_categories`,
      );
      await prisma.$executeRawUnsafe(`DROP FUNCTION ${name}()`);
    }
  });

  it.each(['approval', 'suspension'])(
    'rejects the existing JWT after %s changes',
    async (change) => {
      const draft = await createDraft();
      try {
        if (change === 'approval') {
          await prisma.organization.updateMany({
            where: { ownerId },
            data: { verificationStatus: 'REJECTED' },
          });
        } else {
          await prisma.user.update({
            where: { id: ownerId },
            data: { status: 'SUSPENDED' },
          });
        }
        await request(app.getHttpServer())
          .get(path(draft.body.id))
          .set('Cookie', cookie)
          .expect(403);
        await request(app.getHttpServer())
          .patch(path(draft.body.id))
          .set('Cookie', cookie)
          .send({ categoryIds: [] })
          .expect(403);
        await request(app.getHttpServer())
          .post(`${path(draft.body.id)}/publish`)
          .set('Cookie', cookie)
          .expect(403);
        await request(app.getHttpServer())
          .post('/api/organizer-events/publish')
          .set('Cookie', cookie)
          .send({ ...base, categoryIds })
          .expect(403);
        expect(await links(draft.body.id)).toEqual([categoryIds[0]]);
        expect(
          await prisma.event.findUniqueOrThrow({
            where: { id: draft.body.id },
          }),
        ).toMatchObject({ status: 'DRAFT' });
      } finally {
        await prisma.organization.updateMany({
          where: { ownerId },
          data: { verificationStatus: 'APPROVED' },
        });
        await prisma.user.update({
          where: { id: ownerId },
          data: { status: 'ACTIVE' },
        });
      }
    },
  );

  it('keeps referenced and foreign covers and cleans up successful replacements and removals', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=', 'base64');
    const upload = async () => {
      const result = await request(app.getHttpServer()).post('/api/organizer-event-images')
        .set('Cookie', cookie).attach('file', png, { filename: 'cover.png', contentType: 'image/png' }).expect(201);
      const url = String(result.body.url);
      return { url, path: new URL(url).pathname };
    };
    const first = await upload();
    const replacement = await upload();
    await request(app.getHttpServer()).get(first.path).expect(200).expect('Content-Type', 'image/png');
    await request(app.getHttpServer()).delete(first.path).set('Cookie', otherCookie).expect(404);
    await request(app.getHttpServer()).post('/api/organizer-events').set('Cookie', otherCookie)
      .send({ ...base, categoryIds, imageUrl: first.url }).expect(400);

    const draft = await createDraft({ imageUrl: first.url });
    const shared = await createDraft({ imageUrl: first.url });
    await request(app.getHttpServer()).delete(first.path).set('Cookie', cookie).expect(409);
    const patch = (id: string, body: object) => request(app.getHttpServer()).patch(path(id)).set('Cookie', cookie).send(body);
    await patch(draft.body.id, { imageUrl: replacement.url, endDate: base.startDate }).expect(400);
    expect(await prisma.event.findUnique({ where: { id: draft.body.id } })).toMatchObject({ imageUrl: first.url });
    await request(app.getHttpServer()).get(first.path).expect(200);
    const saved = await patch(draft.body.id, { imageUrl: replacement.url }).expect(200);
    expect(saved.body.imageUrl).toBe(replacement.url);
    await request(app.getHttpServer()).get(first.path).expect(200);
    await request(app.getHttpServer()).delete(path(shared.body.id)).set('Cookie', cookie).expect(204);
    await request(app.getHttpServer()).get(first.path).expect(404);
    const removed = await patch(draft.body.id, { imageUrl: null }).expect(200);
    expect(removed.body.imageUrl).toBeNull();
    await request(app.getHttpServer()).get(replacement.path).expect(404);
    await patch(draft.body.id, { imageUrl: replacement.url }).expect(400);

    const liveCover = await upload();
    const published = await request(app.getHttpServer()).post('/api/organizer-events/publish').set('Cookie', cookie)
      .send({ ...base, categoryIds, imageUrl: liveCover.url }).expect(201);
    await patch(published.body.id, { imageUrl: null }).expect(200);
    await request(app.getHttpServer()).get(liveCover.path).expect(404);

    const contested = await upload();
    const [attachment, deletion] = await Promise.all([
      request(app.getHttpServer()).post('/api/organizer-events').set('Cookie', cookie)
        .send({ ...base, categoryIds, imageUrl: contested.url }),
      request(app.getHttpServer()).delete(contested.path).set('Cookie', cookie),
    ]);
    if (attachment.status === 201) {
      expect(deletion.status).toBe(409);
      await request(app.getHttpServer()).get(contested.path).expect(200);
    } else {
      expect([attachment.status, deletion.status]).toEqual([400, 204]);
      await request(app.getHttpServer()).get(contested.path).expect(404);
    }

    const orphan = await upload();
    await request(app.getHttpServer()).delete(orphan.path).set('Cookie', cookie).expect(204);
    await request(app.getHttpServer()).delete(orphan.path).set('Cookie', cookie).expect(204);
    await request(app.getHttpServer()).get(orphan.path).expect(404);
  });

  it('keeps an unregistered legacy upload on disk when its reference is cleared', async () => {
    const filename = `${randomUUID()}.png`;
    const imagePath = `/api/organizer-event-images/${filename}`;
    await writeFile(join(imageDirectory, filename), 'legacy fixture');
    const draft = await createDraft({ imageUrl: `https://localhost:8443${imagePath}` });
    await request(app.getHttpServer()).patch(path(draft.body.id)).set('Cookie', cookie).send({ imageUrl: null }).expect(200);
    await request(app.getHttpServer()).delete(imagePath).set('Cookie', cookie).expect(404);
    await request(app.getHttpServer()).get(imagePath).expect(200);
  });

});
