import { NotificationDeliveryService } from '../src/notifications/notification-delivery.service.js';
import { vi } from 'vitest';
import { NotificationsService } from '../src/notifications/notifications.service.js';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApplication } from '../src/config/application.js';
import { validateEnvironment } from '../src/config/environment.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=',
  'base64',
);
const base = '/api/student/social';
type Fixture = { id: string; cookie: string };

describe('Student avatar and friend APIs', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const ids: string[] = [];
  let alice: Fixture;
  let bob: Fixture;
  let outsider: Fixture;

  async function student(firstName: string): Promise<Fixture> {
    const user = await prisma.user.create({
      data: {
        firstName,
        lastName: 'Social Fixture',
        email: `social-${randomUUID()}@example.test`,
        role: 'STUDENT',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash: 'unused-fixture',
        studentProfile: { create: {} },
      },
    });
    ids.push(user.id);
    return {
      id: user.id,
      cookie: `access_token=${await app.get(JwtService).signAsync({ sub: user.id })}`,
    };
  }

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test'))
      throw new Error('Use an isolated TEST_DATABASE_URL ending in _test');
    process.env.DATABASE_URL = url;
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    app.use(cookieParser());
    configureApplication(app, validateEnvironment());
    await app.init();
    prisma = app.get(PrismaService);
  }, 30000);

  beforeEach(async () => {
    [alice, bob, outsider] = await Promise.all([
      student('Alice'),
      student('Bob'),
      student('Casey'),
    ]);
  });

  afterEach(async () => {
    if (prisma && ids.length) {
      await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
      await prisma.studentProfile.deleteMany({ where: { userId: { in: ids } } });
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
      ids.length = 0;
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  const http = () => request(app.getHttpServer());
  const send = (from: Fixture, to: Fixture) =>
    http().post(`${base}/requests/${to.id}`).set('Cookie', from.cookie);
  const accept = (by: Fixture, id: string) =>
    http().post(`${base}/requests/${id}/accept`).set('Cookie', by.cookie);

  it('persists one unread notification for the recipient and publishes after commit', async () => {
    const deliveries: { userId: string; notificationId: string }[] = [];
    const unsubscribe = app.get(NotificationDeliveryService).subscribe((delivery) => deliveries.push(delivery));
    try {
      await send(alice, bob).expect(201);
      expect(deliveries).toHaveLength(1);
      expect(deliveries[0].userId).toBe(bob.id);
      const saved = await prisma.notification.findUniqueOrThrow({
        where: { id: deliveries[0].notificationId },
      });
      expect(saved).toMatchObject({
        userId: bob.id, type: 'FRIEND_REQUEST', isRead: false,
        title: 'New friend request',
      });
      expect(saved.message).toContain('Alice Social Fixture');
      const inbox = await http().get('/api/notifications').set('Cookie', bob.cookie).expect(200);
      expect(inbox.body).toEqual([expect.objectContaining({ id: saved.id })]);
      for (const viewer of [alice, outsider]) {
        await http().get('/api/notifications').set('Cookie', viewer.cookie).expect(200, []);
      }
      await send(alice, bob).expect(409);
      expect(deliveries).toHaveLength(1);
      expect(await prisma.notification.count({ where: { userId: bob.id } })).toBe(1);
    } finally {
      unsubscribe();
    }
  });

  it('rolls back the request when notification persistence fails', async () => {
    const create = vi.spyOn(app.get(NotificationsService), 'create')
      .mockRejectedValueOnce(new Error('Notification persistence failure'));
    const publish = vi.spyOn(app.get(NotificationDeliveryService), 'publish');
    try {
      await send(alice, bob).expect(500);
      expect(await prisma.studentFriendship.count({ where: { sentById: alice.id } })).toBe(0);
      expect(await prisma.notification.count({ where: { userId: bob.id } })).toBe(0);
      expect(publish).not.toHaveBeenCalled();
    } finally {
      create.mockRestore();
      publish.mockRestore();
    }
    await send(alice, bob).expect(201);
  });

  it('keeps acceptance retryable if its notification cannot be saved', async () => {
    const { body } = await send(alice, bob).expect(201);
    const create = vi.spyOn(app.get(NotificationsService), 'create')
      .mockRejectedValueOnce(new Error('Notification persistence failure'));
    const publish = vi.spyOn(app.get(NotificationDeliveryService), 'publish');
    try {
      await accept(bob, body.id).expect(500);
      expect(publish).not.toHaveBeenCalled();
      expect(await prisma.notification.count({ where: { userId: alice.id } })).toBe(0);
    } finally {
      create.mockRestore();
      publish.mockRestore();
    }
    await accept(bob, body.id).expect(204);
  });

  it('searches by display name, protects user fields, and rejects anonymous and suspended access', async () => {
    await http().get(`${base}/search?q=Alice`).expect(401);
    const result = await http()
      .get(`${base}/search`)
      .query({ q: 'bob social' })
      .set('Cookie', alice.cookie)
      .expect(200);
    expect(result.body).toEqual([{ id: bob.id, name: 'Bob Social Fixture' }]);
    await prisma.user.update({
      where: { id: bob.id },
      data: { status: 'SUSPENDED' },
    });
    await http().get(`${base}/friends`).set('Cookie', bob.cookie).expect(403);
    await send(alice, bob).expect(404);
  });

  it('keeps one pending row when requests cross and allows acceptance only by its recipient', async () => {
    await send(alice, alice).expect(400);
    const [first, second] = await Promise.all([
      send(alice, bob),
      send(bob, alice),
    ]);
    expect(
      [first.status, second.status].sort((left, right) => left - right),
    ).toEqual([201, 409]);
    const winner = first.status === 201 ? first : second;
    const sender = first.status === 201 ? alice : bob;
    const recipient = first.status === 201 ? bob : alice;
    const notices = await prisma.notification.findMany({ where: { userId: { in: [alice.id, bob.id] } } });
    expect(notices).toEqual([expect.objectContaining({ userId: recipient.id, type: 'FRIEND_REQUEST' })]);
    const id = String(winner.body.id);
    await send(sender, recipient).expect(409);
    await accept(outsider, id).expect(404);
    await accept(sender, id).expect(404);
    const incoming = await http()
      .get(`${base}/friends`)
      .set('Cookie', recipient.cookie)
      .expect(200);
    expect(incoming.body).toEqual([
      expect.objectContaining({ state: 'incoming', requestId: id }),
    ]);
    const deliveries: { userId: string; notificationId: string }[] = [];
    const unsubscribe = app.get(NotificationDeliveryService).subscribe(item => deliveries.push(item));
    try {
      const responses = await Promise.all([accept(recipient, id), accept(recipient, id)]);
      expect(responses.map(response => response.status).sort((a, b) => a - b)).toEqual([204, 404]);
      const saved = await prisma.notification.findMany({
        where: { type: 'FRIEND_REQUEST_ACCEPTED', userId: { in: [sender.id, recipient.id, outsider.id] } },
      });
      expect(saved).toEqual([expect.objectContaining({ userId: sender.id, isRead: false })]);
      expect(deliveries).toEqual([{ userId: sender.id, notificationId: saved[0].id }]);
    } finally {
      unsubscribe();
    }
    for (const [viewer, other] of [
      [alice, bob],
      [bob, alice],
    ] as const) {
      const list = await http()
        .get(`${base}/friends`)
        .set('Cookie', viewer.cookie)
        .expect(200);
      expect(list.body).toEqual([
        expect.objectContaining({
          state: 'friend',
          person: expect.objectContaining({ id: other.id }),
        }),
      ]);
    }
  });

  it('keeps a saved avatar on invalid replacement, restricts reads, and removes its bytes', async () => {
    const upload = (
      file: Buffer,
      name = 'avatar.png',
      contentType = 'image/png',
    ) =>
      http()
        .post(`${base}/avatar`)
        .set('Cookie', alice.cookie)
        .attach('avatar', file, { filename: name, contentType });
    const stored = await upload(png).expect(200);
    const avatar = String(stored.body.avatarUrl);
    await http()
      .get(avatar)
      .set('Cookie', alice.cookie)
      .expect(200)
      .expect('Cache-Control', 'private, no-store');
    await http().get(avatar).set('Cookie', bob.cookie).expect(404);
    await http()
      .delete(`${base}/avatar/${alice.id}`)
      .set('Cookie', bob.cookie)
      .expect(404);
    await upload(Buffer.from('renamed application')).expect(400);
    await upload(png, 'avatar.gif', 'image/gif').expect(400);
    await upload(Buffer.alloc(2 * 1024 * 1024 + 1)).expect(413);
    const original = await http()
      .get(`${base}/avatar`)
      .set('Cookie', alice.cookie)
      .expect(200);
    expect(original.body.avatarUrl).toBe(avatar);
    const replacement = await upload(png).expect(200);
    expect(replacement.body.avatarUrl).not.toBe(avatar);
    const pending = await send(alice, bob).expect(201);
    await accept(bob, String(pending.body.id)).expect(204);
    await http()
      .get(String(replacement.body.avatarUrl))
      .set('Cookie', bob.cookie)
      .expect(200);
    await http()
      .delete(`${base}/avatar`)
      .set('Cookie', alice.cookie)
      .expect(200);
    await http()
      .delete(`${base}/avatar`)
      .set('Cookie', alice.cookie)
      .expect(200);
    expect(
      await prisma.studentAvatar.count({ where: { userId: alice.id } }),
    ).toBe(0);
    await http().get(avatar).set('Cookie', bob.cookie).expect(404);
  });
});
