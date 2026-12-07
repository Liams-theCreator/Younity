import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApplication } from '../src/config/application.js';
import { validateEnvironment } from '../src/config/environment.js';
import { MailService } from '../src/auth/mail/mail.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { vi } from 'vitest';

const smtpTestEnabled = process.env.EVENT_REMOVAL_SMTP_TEST === '1';

describe('Admin event moderation: real PostgreSQL and JWT HTTP', () => {
  let app: INestApplication;
  let db: PrismaService;
  let jwt: JwtService;
  let adminCookie: string;
  let studentCookie: string;
  let adminId: string;
  const userIds: string[] = [];
  const organizationIds: string[] = [];
  const eventIds: string[] = [];
  const mail = { sendEventRemovalEmail: vi.fn().mockResolvedValue(undefined) };

  async function user(role: 'ADMIN' | 'ORGANIZER' | 'STUDENT') {
    const result = await db.user.create({
      data: {
        firstName: role,
        lastName: 'Moderation test',
        email: `${randomUUID()}@example.invalid`,
        passwordHash: 'not-a-login-hash',
        role,
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
      },
    });
    userIds.push(result.id);
    return result;
  }

  async function eventFixture() {
    const owner = await user('ORGANIZER');
    const student = await user('STUDENT');
    await db.studentProfile.create({
      data: { userId: student.id, interests: ['HACKATHONS', 'AI_DATA'] },
    });
    const organization = await db.organization.create({
      data: {
        ownerId: owner.id,
        orgName: 'Moderation Test Club',
        type: 'STUDENT_CLUB',
        representativeFullName: 'Organizer Test',
        academicPosition: 'Student',
        phoneNumber: '+212000000000',
        verificationStatus: 'APPROVED',
      },
    });
    organizationIds.push(organization.id);
    const event = await db.event.create({
      data: {
        organizationId: organization.id,
        createdById: owner.id,
        title: `Moderation event ${randomUUID()}`,
        description: 'An event used by the moderation integration test.',
        format: 'HYBRID',
        onlineUrl: 'https://example.test/meeting',
        location: 'Campus hall',
        startDate: new Date(Date.now() + 7 * 86_400_000),
        endDate: new Date(Date.now() + 7 * 86_400_000 + 3_600_000),
        registrationDeadline: new Date(Date.now() + 6 * 86_400_000),
        capacity: 20,
        registrationMode: 'AUTOMATIC',
        status: 'PUBLISHED',
      },
    });
    eventIds.push(event.id);
    const booking = await db.eventRegistration.create({
      data: { eventId: event.id, studentId: student.id, status: 'CONFIRMED' },
    });
    return { event, owner, student, booking };
  }

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error('Dedicated TEST_DATABASE_URL ending in _test required');
    }
    process.env.DATABASE_URL = url;
    const testingModule = Test.createTestingModule({ imports: [AppModule] });
    if (!smtpTestEnabled) {
      testingModule.overrideProvider(MailService).useValue(mail);
    }
    const module = await testingModule.compile();
    app = module.createNestApplication();
    app.use(cookieParser());
    configureApplication(app, validateEnvironment());
    await app.init();
    db = app.get(PrismaService);
    jwt = app.get(JwtService);
    adminId = (
      await db.user.create({
        data: {
          firstName: 'Admin',
          lastName: 'Moderation test',
          email: `${randomUUID()}@example.invalid`,
          passwordHash: 'not-a-login-hash',
          role: 'ADMIN',
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
        },
      })
    ).id;
    userIds.push(adminId);
    const student = await user('STUDENT');
    await db.studentProfile.create({
      data: { userId: student.id, interests: ['HACKATHONS', 'AI_DATA'] },
    });
    adminCookie = `access_token=${await jwt.signAsync({ sub: adminId })}`;
    studentCookie = `access_token=${await jwt.signAsync({ sub: student.id })}`;
  });

  afterAll(async () => {
    if (db) {
      const eventWhere = { eventId: { in: eventIds } };
      await db.notification.deleteMany({ where: eventWhere });
      await db.attendance.deleteMany({ where: { booking: eventWhere } });
      await db.eventRegistration.deleteMany({ where: eventWhere });
      await db.eventCategory.deleteMany({
        where: { eventId: { in: eventIds } },
      });
      await db.event.deleteMany({ where: { id: { in: eventIds } } });
      await db.organization.deleteMany({
        where: { id: { in: organizationIds } },
      });
      await db.studentProfile.deleteMany({
        where: { userId: { in: userIds } },
      });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await app?.close();
  });

  it('lists and reads the shape consumed by the admin moderation page', async () => {
    const { event } = await eventFixture();
    const list = await request(app.getHttpServer())
      .get('/api/admin/events')
      .set('Cookie', adminCookie)
      .expect(200);
    expect(list.body).toContainEqual(
      expect.objectContaining({
        id: event.id,
        title: event.title,
        organizerName: 'Moderation Test Club',
        status: 'PUBLISHED',
      }),
    );
    await request(app.getHttpServer())
      .get(`/api/admin/events/${event.id}`)
      .set('Cookie', adminCookie)
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          id: event.id,
          description: 'An event used by the moderation integration test.',
          canRemove: true,
          removalReason: null,
        });
      });
    await request(app.getHttpServer())
      .get('/api/admin/events')
      .set('Cookie', studentCookie)
      .expect(403);
  });

  it('protects list, detail and removal from anonymous, student and organizer requests', async () => {
    const { event, owner } = await eventFixture();
    const ownerCookie = `access_token=${await jwt.signAsync({ sub: owner.id })}`;
    for (const cookie of [null, studentCookie, ownerCookie]) {
      const client = request(app.getHttpServer());
      for (const makeRequest of [
        () => client.get('/api/admin/events'),
        () => client.get(`/api/admin/events/${event.id}`),
        () => client.post(`/api/admin/events/${event.id}/removal`).send({ reason: 'Policy violation' }),
      ]) {
        const req = makeRequest();
        if (cookie) req.set('Cookie', cookie);
        await req.expect(cookie ? 403 : 401);
      }
    }
    expect((await db.event.findUniqueOrThrow({ where: { id: event.id } })).removedAt).toBeNull();
  });

  it('requires a reason, removes publicly, emails the organizer, and preserves bookings', async () => {
    const { event, booking, owner } = await eventFixture();
    await request(app.getHttpServer())
      .post(`/api/admin/events/${event.id}/removal`)
      .set('Cookie', adminCookie)
      .send({ reason: '   ' })
      .expect(400);

    const reason = 'This event violates Younity requirements.';
    await request(app.getHttpServer())
      .post(`/api/admin/events/${event.id}/removal`)
      .set('Cookie', studentCookie)
      .send({ reason })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/admin/events/${event.id}/removal`)
      .set('Cookie', adminCookie)
      .send({ reason })
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          id: event.id,
          status: 'REMOVED',
          canRemove: false,
          removalReason: reason,
          emailDelivery: 'SENT',
        });
      });

    const attendeeCookie = `access_token=${await jwt.signAsync({ sub: booking.studentId })}`;
    const ownerCookie = `access_token=${await jwt.signAsync({ sub: owner.id })}`;
    await request(app.getHttpServer())
      .get(`/api/student/bookings/${booking.id}/ticket`).set('Cookie', attendeeCookie)
      .expect(409).expect(({ body }) => expect(body.code).toBe('EVENT_REMOVED'));
    await request(app.getHttpServer())
      .get(`/api/events/${event.id}/my-booking/join`).set('Cookie', attendeeCookie).expect(404);
    await request(app.getHttpServer())
      .patch(`/api/organizer-events/${event.id}`).set('Cookie', ownerCookie)
      .send({ title: 'Edited event' }).expect(409);
    await request(app.getHttpServer())
      .post(`/api/organizer-events/${event.id}/publish`).set('Cookie', ownerCookie).expect(409);

    if (!smtpTestEnabled) {
      expect(mail.sendEventRemovalEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          recipient: owner.email,
          eventTitle: event.title,
          reason,
        }),
      );
    }
    expect(
      await db.event.findUniqueOrThrow({ where: { id: event.id } }),
    ).toMatchObject({ removedById: adminId, removalReason: reason });
    expect(
      await db.eventRegistration.findUniqueOrThrow({
        where: {
          studentId_eventId: {
            studentId: booking.studentId,
            eventId: event.id,
          },
        },
      }),
    ).toMatchObject({ id: booking.id, status: 'CONFIRMED' });
    await request(app.getHttpServer())
      .get(`/api/events/${event.id}`)
      .expect(404);
    await request(app.getHttpServer())
      .get('/api/events')
      .expect(200)
      .expect(({ body }) => {
        expect(body.items).not.toContainEqual(
          expect.objectContaining({ id: event.id }),
        );
      });
    await request(app.getHttpServer())
      .get(`/api/events/${event.id}/my-booking`)
      .set('Cookie', studentCookie)
      .expect(404);
    await request(app.getHttpServer())
      .post(`/api/events/${event.id}/my-booking`)
      .set('Cookie', studentCookie)
      .expect(404);
    await request(app.getHttpServer())
      .post(`/api/admin/events/${event.id}/removal`)
      .set('Cookie', adminCookie)
      .send({ reason })
      .expect(409);
  });

  it.skipIf(smtpTestEnabled)(
    'keeps the committed removal when SMTP delivery fails',
    async () => {
      const { event } = await eventFixture();
      mail.sendEventRemovalEmail.mockRejectedValueOnce(
        new Error('SMTP unavailable'),
      );
      await request(app.getHttpServer())
        .post(`/api/admin/events/${event.id}/removal`)
        .set('Cookie', adminCookie)
        .send({ reason: 'Policy violation' })
        .expect(200)
        .expect(({ body }) => expect(body.emailDelivery).toBe('FAILED'));
      expect(
        await db.event.findUniqueOrThrow({ where: { id: event.id } }),
      ).toMatchObject({
        removedById: adminId,
        removalReason: 'Policy violation',
      });
    },
  );

  it.skipIf(!smtpTestEnabled)(
    'delivers the event title and reason to the organizer test inbox',
    async () => {
      const { event, owner } = await eventFixture();
      const reason = 'Test inbox delivery for event moderation.';
      await request(app.getHttpServer())
        .post(`/api/admin/events/${event.id}/removal`)
        .set('Cookie', adminCookie)
        .send({ reason })
        .expect(200)
        .expect(({ body }) => expect(body.emailDelivery).toBe('SENT'));

      const inboxUrl = new URL(
        '/api/v1/search',
        process.env.MAILPIT_API_URL ?? 'http://127.0.0.1:8025',
      );
      inboxUrl.searchParams.set('query', `to:${owner.email}`);
      const search = await fetch(inboxUrl, {
        signal: AbortSignal.timeout(5000),
      });
      expect(search.ok).toBe(true);
      const inbox = (await search.json()) as {
        messages: { ID: string }[];
      };
      expect(inbox.messages).toHaveLength(1);
      const messageResponse = await fetch(
        new URL(`/api/v1/message/${inbox.messages[0]!.ID}`, inboxUrl),
        { signal: AbortSignal.timeout(5000) },
      );
      expect(messageResponse.ok).toBe(true);
      const message = (await messageResponse.json()) as { Text: string };
      expect(message.Text).toContain(event.title);
      expect(message.Text).toContain(reason);
    },
  );
});
