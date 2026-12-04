import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApplication } from '../src/config/application.js';
import { validateEnvironment } from '../src/config/environment.js';
import type { UserRole } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('admin account management', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: Awaited<ReturnType<typeof account>>;
  const ids: string[] = [];
  const base = '/api/admin/users';

  async function account(role: UserRole) {
    const user = await prisma.user.create({
      data: {
        firstName: 'Account',
        lastName: 'Fixture',
        email: `issue48-${randomUUID()}@example.test`,
        passwordHash: 'test-fixture',
        emailVerifiedAt: new Date(),
        status: 'ACTIVE',
        role,
      },
    });
    ids.push(user.id);
    return {
      ...user,
      cookie: `access_token=${await app.get(JwtService).signAsync({ sub: user.id })}`,
    };
  }

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error('Use an isolated TEST_DATABASE_URL ending in _test');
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
    admin = await account('ADMIN');
  }, 30000);

  afterAll(async () => {
    try {
      if (!prisma) return;
      await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
      await prisma.organization.deleteMany({ where: { ownerId: { in: ids } } });
      await prisma.studentProfile.deleteMany({
        where: { userId: { in: ids } },
      });
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
    } finally {
      await app?.close();
    }
  });

  function client() {
    return request(app.getHttpServer());
  }

  it('searches accounts and saves names without exposing credential fields', async () => {
    const student = await account('STUDENT');
    const list = await client()
      .get(base)
      .query({ q: student.email })
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(list.body.items).toEqual([
      expect.objectContaining({ id: student.id, email: student.email }),
    ]);
    const nameSearch = await client()
      .get(base)
      .query({ q: 'account fixture' })
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(nameSearch.body.items).toContainEqual(
      expect.objectContaining({ id: student.id }),
    );
    const detail = await client()
      .get(`${base}/${student.id}`)
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(detail.body).not.toHaveProperty('passwordHash');
    const edited = await client()
      .patch(`${base}/${student.id}`)
      .set('Cookie', admin.cookie)
      .send({ firstName: 'Edited', lastName: 'Student' })
      .expect(200);
    expect(edited.body).toMatchObject({
      firstName: 'Edited',
      lastName: 'Student',
    });
    await client()
      .patch(`${base}/${student.id}`)
      .set('Cookie', admin.cookie)
      .send({ firstName: ' ', lastName: 'Student' })
      .expect(400);
  });

  it.each(['STUDENT', 'ORGANIZER'] as const)(
    'denies all management endpoints to %s',
    async (role) => {
      const user = await account(role);
      const path = `${base}/${admin.id}`;
      await client().get(base).set('Cookie', user.cookie).expect(403);
      await client().get(path).set('Cookie', user.cookie).expect(403);
      await client()
        .patch(path)
        .set('Cookie', user.cookie)
        .send({ firstName: 'A', lastName: 'B' })
        .expect(403);
      await client()
        .patch(`${path}/role`)
        .set('Cookie', user.cookie)
        .send({ role: 'STUDENT' })
        .expect(403);
      await client().delete(path).set('Cookie', user.cookie).expect(403);
    },
  );

  it('takes role changes from the database with the existing JWT and requires organizer approval', async () => {
    const student = await account('STUDENT');
    const path = `${base}/${student.id}`;
    await client()
      .patch(`${path}/role`)
      .set('Cookie', admin.cookie)
      .send({ role: 'ADMIN' })
      .expect(400);
    await client()
      .patch(`${path}/role`)
      .set('Cookie', admin.cookie)
      .send({ role: 'ORGANIZER' })
      .expect(200);
    const pending = await client()
      .get('/api/auth/me')
      .set('Cookie', student.cookie)
      .expect(200);
    expect(pending.body).toMatchObject({
      role: 'ORGANIZER',
      status: 'PENDING',
      organization: { verificationStatus: 'PENDING' },
      onboarding: {
        complete: false,
        nextStep: 'COMPLETE_ORGANIZER_APPLICATION',
      },
    });
    await client()
      .get('/api/organizer-events')
      .set('Cookie', student.cookie)
      .expect(403);
    await client()
      .patch(`${path}/role`)
      .set('Cookie', admin.cookie)
      .send({ role: 'STUDENT' })
      .expect(200);
    const current = await client()
      .get('/api/auth/me')
      .set('Cookie', student.cookie)
      .expect(200);
    expect(current.body).toMatchObject({ role: 'STUDENT', status: 'ACTIVE' });
    expect(
      await prisma.studentProfile.findUnique({ where: { userId: student.id } }),
    ).not.toBeNull();
    const unsubmitted = await prisma.organization.findFirstOrThrow({
      where: { ownerId: student.id },
    });
    await prisma.organization.update({
      where: { id: unsubmitted.id },
      data: { verificationStatus: 'APPROVED' },
    });
    await client()
      .patch(`${path}/role`)
      .set('Cookie', admin.cookie)
      .send({ role: 'ORGANIZER' })
      .expect(200);
    await client()
      .get('/api/organizer-events')
      .set('Cookie', student.cookie)
      .expect(200);
    await client()
      .patch(`${path}/role`)
      .set('Cookie', admin.cookie)
      .send({ role: 'STUDENT' })
      .expect(200);
    await client()
      .get('/api/organizer-events')
      .set('Cookie', student.cookie)
      .expect(403);
  });

  it('deletes a promoted account with only an unused pending organization', async () => {
    const student = await account('STUDENT');
    const path = `${base}/${student.id}`;
    await client()
      .patch(`${path}/role`)
      .set('Cookie', admin.cookie)
      .send({ role: 'ORGANIZER' })
      .expect(200);
    await client()
      .patch(`${path}/deactivation`)
      .set('Cookie', admin.cookie)
      .expect(200);
    const reactivated = await client()
      .patch(`${path}/reactivation`)
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(reactivated.body.status).toBe('PENDING');
    await client()
      .get('/api/organizer-events')
      .set('Cookie', student.cookie)
      .expect(403);
    await client().delete(path).set('Cookie', admin.cookie).expect(204);
    expect(
      await prisma.organization.count({ where: { ownerId: student.id } }),
    ).toBe(0);
    await client()
      .get('/api/auth/me')
      .set('Cookie', student.cookie)
      .expect(401);
  });

  it('deletes eligible accounts and keeps accounts with linked history', async () => {
    const student = await account('STUDENT');
    await prisma.studentProfile.create({ data: { userId: student.id } });
    await client()
      .delete(`${base}/${student.id}`)
      .set('Cookie', admin.cookie)
      .expect(204);
    await client()
      .get('/api/auth/me')
      .set('Cookie', student.cookie)
      .expect(401);
    const organizer = await account('ORGANIZER');
    await prisma.organization.create({
      data: {
        ownerId: organizer.id,
        orgName: 'Retained fixture',
        type: 'COMMUNITY',
        representativeFullName: 'Example Organizer',
        academicPosition: '',
        phoneNumber: '',
        verificationStatus: 'APPROVED',
      },
    });
    await prisma.studentProfile.create({ data: { userId: organizer.id } });
    await client()
      .delete(`${base}/${organizer.id}`)
      .set('Cookie', admin.cookie)
      .expect(409);
    expect(
      await prisma.user.findUnique({ where: { id: organizer.id } }),
    ).not.toBeNull();
    expect(
      await prisma.studentProfile.findUnique({
        where: { userId: organizer.id },
      }),
    ).not.toBeNull();
    await client()
      .patch(`${base}/${organizer.id}/deactivation`)
      .set('Cookie', organizer.cookie)
      .expect(403);
    const suspended = await client()
      .patch(`${base}/${organizer.id}/deactivation`)
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(suspended.body.status).toBe('SUSPENDED');
    expect(
      await prisma.organization.count({ where: { ownerId: organizer.id } }),
    ).toBe(1);
    await client()
      .get('/api/auth/me')
      .set('Cookie', organizer.cookie)
      .expect(403)
      .expect(({ body }) => expect(body.code).toBe('ACCOUNT_SUSPENDED'));
    await client()
      .patch(`${base}/${admin.id}/deactivation`)
      .set('Cookie', admin.cookie)
      .expect(409);
    await client()
      .delete(`${base}/${admin.id}`)
      .set('Cookie', admin.cookie)
      .expect(409);
    await client()
      .patch(`${base}/${organizer.id}/reactivation`)
      .set('Cookie', organizer.cookie)
      .expect(403);
    const restored = await client()
      .patch(`${base}/${organizer.id}/reactivation`)
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(restored.body.status).toBe('ACTIVE');
    await client()
      .get('/api/organizer-events')
      .set('Cookie', organizer.cookie)
      .expect(200);
  });
});
