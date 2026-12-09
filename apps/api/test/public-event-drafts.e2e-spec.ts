import { execFile, execFileSync } from 'node:child_process';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { OpenAPIObject, OperationObject } from '@nestjs/swagger';
import { AppModule } from '../src/app.module.js';
import { configureApplication } from '../src/config/application.js';
import { validateEnvironment } from '../src/config/environment.js';
import { OrganizerEventsService } from '../src/organizer-events/organizer-events.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { issueDraftKey, revokeDraftKey } from '../src/public-api/draft-key.js';
import { DRAFT_KEY_LIMIT } from '../src/public-api/api-key.guard.js';

describe('public event drafts over HTTPS', () => {
  const drafts = '/api/v1/event-drafts';
  const dashboard = '/api/organizer-events';
  const input = {
    title: 'Open day',
    description: 'Meet the organizers',
    format: 'IN_PERSON',
    startDate: new Date(Date.now() + 7 * 86400000).toISOString(),
    endDate: new Date(Date.now() + 8 * 86400000).toISOString(),
    registrationMode: 'EXTERNAL',
  };
  const optional = {
    location: 'Main hall',
    onlineUrl: 'https://example.test/meet',
    externalRegistrationUrl: 'https://example.test/register',
    imageUrl: 'https://example.test/poster.png',
    registrationDeadline: input.startDate,
    capacity: 25,
  };
  let app: INestApplication;
  let db: PrismaService;
  let cert: Buffer;
  let owner: string;
  let cookie: string;
  let categoryId: string;
  const users: string[] = [];
  const keyFor = async (userId: string) => {
    const key = await issueDraftKey(db, userId);
    if (!key) throw new Error('Fixture organizer ineligible');
    return key;
  };
  function call(
    method: 'get' | 'post' | 'put' | 'delete' | 'patch',
    path: string,
    secret?: string,
  ) {
    const req = request(app.getHttpServer())[method](path).ca(cert);
    return secret ? req.set('X-API-Key', secret) : req;
  }
  const cli = (command: string, id: string) =>
    promisify(execFile)(
      'npm',
      ['run', '--silent', 'draft-key', '--', command, id],
      { env: { ...process.env, DOTENV_CONFIG_QUIET: 'true' } },
    );

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error(
        'An explicit isolated TEST_DATABASE_URL ending in _test is required',
      );
    }
    process.env.DATABASE_URL = url;
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const dir = mkdtempSync(join(tmpdir(), 'younity-drafts-tls-'));
    try {
      const keyfile = join(dir, 'tls.key');
      const certfile = join(dir, 'tls.crt');
      execFileSync(
        'openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-days',
          '1',
          '-subj',
          '/CN=localhost',
          '-addext',
          'subjectAltName=IP:127.0.0.1,DNS:localhost',
          '-keyout',
          keyfile,
          '-out',
          certfile,
        ],
        { stdio: 'ignore' },
      );
      cert = readFileSync(certfile);
      app = module.createNestApplication({
        httpsOptions: { key: readFileSync(keyfile), cert },
      });
    } finally {
      rmSync(dir, { recursive: true });
    }
    app.use(cookieParser());
    configureApplication(app, validateEnvironment());
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    for (let i = 0; i < 2; i++) {
      const user = await db.user.create({
        data: {
          email: `drafts-${randomUUID()}@example.test`,
          firstName: 'Test',
          lastName: 'Organizer',
          passwordHash: 'unused',
          status: 'ACTIVE',
          role: 'ORGANIZER',
          emailVerifiedAt: new Date(),
          ownedOrganizations: {
            create: {
              orgName: 'Test organization',
              type: 'COMMUNITY',
              representativeFullName: 'Test Organizer',
              academicPosition: 'Organizer',
              phoneNumber: '123456789',
              verificationStatus: 'APPROVED',
            },
          },
        },
      });
      users.push(user.id);
    }
    owner = users[0];
    cookie =
      'access_token=' + (await app.get(JwtService).signAsync({ sub: owner }));
    const category = await db.category.create({
      data: { name: randomUUID(), slug: randomUUID() },
    });
    categoryId = category.id;
  });

  afterAll(async () => {
    try {
      if (db) {
        const events = { createdById: { in: users } };
        const eventIds = (await db.event.findMany({
          where: events,
          select: { id: true },
        })).map(({ id }) => id);
        await db.notification.deleteMany({
          where: {
            OR: [
              { userId: { in: users } },
              { eventId: { in: eventIds } },
            ],
          },
        });
        await db.eventCategory.deleteMany({ where: { event: events } });
        await db.event.deleteMany({ where: events });
        if (categoryId) await db.category.delete({ where: { id: categoryId } });
        await db.organization.deleteMany({ where: { ownerId: { in: users } } });
        await db.user.deleteMany({ where: { id: { in: users } } });
      }
    } finally {
      await app?.close();
    }
  });

  it('creates, lists, reads, fully replaces and deletes the same dashboard draft', async () => {
    const { secret } = await keyFor(owner);
    const created = await call('post', drafts, secret)
      .send({ ...input, ...optional, categoryIds: [categoryId] })
      .expect(201);
    const path = drafts + '/' + created.body.id;
    expect(created.body).toMatchObject({
      createdById: owner,
      status: 'DRAFT',
      categoryIds: [categoryId],
    });
    const list = await call('get', drafts, secret).expect(200);
    expect(list.body).toEqual(
      (await call('get', dashboard).set('Cookie', cookie).expect(200)).body,
    );
    expect(list.body.drafts).toContainEqual(
      expect.objectContaining({ id: created.body.id }),
    );
    expect((await call('get', path, secret).expect(200)).body).toEqual(
      created.body,
    );
    await call('put', path, secret).send({ title: 'Partial' }).expect(400);
    await call('put', path, secret)
      .send({ ...input, categoryIds: [randomUUID()] })
      .expect(400);
    expect((await call('get', path, secret)).body).toEqual(created.body);
    const updated = await call('put', path, secret)
      .send({ ...input, title: 'Replaced' })
      .expect(200);
    expect(updated.body).toMatchObject({
      id: created.body.id,
      title: 'Replaced',
      status: 'DRAFT',
      categoryIds: [],
      ...Object.fromEntries(
        Object.keys(optional).map((field) => [field, null]),
      ),
    });
    expect(
      (
        await call('get', dashboard + '/' + created.body.id).set(
          'Cookie',
          cookie,
        )
      ).body,
    ).toEqual(updated.body);
    await call('put', path, secret)
      .send({ ...input, categoryIds: [categoryId] })
      .expect(200);
    await call('delete', path, secret).expect(204).expect('');
    await call('get', path, secret).expect(404);
    expect(
      await db.eventCategory.count({ where: { eventId: created.body.id } }),
    ).toBe(0);
  });

  it('accepts drafts without online or external registration links but rejects malformed links', async () => {
    const { secret } = await keyFor(owner);
    const onlineDraft = { ...input, format: 'ONLINE' };
    const created = await call('post', drafts, secret).send(onlineDraft).expect(201);
    expect(created.body).toMatchObject({ status: 'DRAFT', onlineUrl: null, externalRegistrationUrl: null });
    await call('put', drafts + '/' + created.body.id, secret)
      .send({ ...onlineDraft, onlineUrl: '', externalRegistrationUrl: '  ' })
      .expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ id: created.body.id, onlineUrl: null, externalRegistrationUrl: null }));
    await call('post', drafts, secret)
      .send({ ...onlineDraft, externalRegistrationUrl: 'not-a-url' })
      .expect(400);
  });

  it('issues, lists and revokes keys through the organizer session and creates a dashboard draft', async () => {
    const keys = '/api/organizer-api-keys';
    const otherCookie =
      'access_token=' +
      (await app.get(JwtService).signAsync({ sub: users[1] }));
    await call('get', keys).expect(401);
    await call('post', keys).expect(401);
    const { body: issued } = await call('post', keys)
      .set('Cookie', cookie)
      .expect(201)
      .expect('Cache-Control', 'no-store');
    const { body: list } = await call('get', keys)
      .set('Cookie', cookie)
      .expect(200);
    const metadata = list.keys.find(
      (key: { id: string }) => key.id === issued.id,
    );
    expect(metadata).toEqual({
      id: issued.id,
      createdAt: expect.any(String),
      revokedAt: null,
    });
    expect(
      (await call('get', keys).set('Cookie', otherCookie).expect(200)).body,
    ).toEqual({ keys: [] });
    await call('delete', keys + '/' + issued.id)
      .set('Cookie', otherCookie)
      .expect(404);

    const { body: draft } = await call('post', drafts, issued.secret)
      .send(input)
      .expect(201);
    const { body: overview } = await call('get', '/api/organizer/dashboard')
      .set('Cookie', cookie)
      .expect(200);
    expect(overview.drafts).toContainEqual(
      expect.objectContaining({ id: draft.id }),
    );
    await call('delete', keys + '/' + issued.id)
      .set('Cookie', cookie)
      .expect(204);
    await call('get', drafts, issued.secret).expect(401);
    const { body: updated } = await call('get', keys)
      .set('Cookie', cookie)
      .expect(200);
    expect(updated.keys).toContainEqual({
      ...metadata,
      revokedAt: expect.any(String),
    });
    await db.event.delete({ where: { id: draft.id } });
  });

  it('rejects missing, unknown and CLI-revoked keys on every route, even with a website cookie', async () => {
    const result = await cli('issue', owner);
    const key = JSON.parse(result.stdout) as { id: string; secret: string };
    const stored = await db.organizerApiKey.findUniqueOrThrow({
      where: { id: key.id },
    });
    expect(stored.keyHash).toBe(
      createHash('sha256').update(key.secret).digest('hex'),
    );
    expect(JSON.stringify(stored).includes(key.secret)).toBe(false);
    await call('get', drafts, key.secret).expect(200);
    await cli('revoke', key.id);
    const path = drafts + '/' + randomUUID();
    for (const secret of [
      undefined,
      randomBytes(32).toString('base64url'),
      key.secret,
    ]) {
      for (const [method, url] of [
        ['get', drafts],
        ['post', drafts],
        ['get', path],
        ['put', path],
        ['delete', path],
      ] as const) {
        await call(method, url, secret).set('Cookie', cookie).expect(401);
      }
    }
  });

  it('isolates owners, rejects server-managed input and protects a dashboard-published event', async () => {
    const { secret } = await keyFor(owner);
    const other = await keyFor(users[1]);
    const body = { ...input, ...optional, categoryIds: [categoryId] };
    for (const field of [
      { status: 'PUBLISHED' },
      { createdById: users[1] },
      { organizationId: randomUUID() },
    ]) {
      await call('post', drafts, secret)
        .send({ ...body, ...field })
        .expect(400);
    }
    const created = await call('post', drafts, secret).send(body).expect(201);
    const path = drafts + '/' + created.body.id;
    expect(
      (await call('get', drafts, other.secret).expect(200)).body.drafts,
    ).toEqual([]);
    await call('get', path, other.secret).expect(404);
    await call('put', path, other.secret).send(input).expect(404);
    await call('delete', path, other.secret).expect(404);
    await call('get', dashboard, secret).expect(401);
    const editor = dashboard + '/' + created.body.id;
    await call('patch', editor)
      .set('Cookie', cookie)
      .send({ title: 'Reviewed' })
      .expect(200);
    const service = app.get(OrganizerEventsService);
    const find = service.findDraft.bind(service);
    // Publish between the replacement read and its database write.
    const read = vi
      .spyOn(service, 'findDraft')
      .mockImplementationOnce(async (userId, id) => {
        const snapshot = await find(userId, id);
        await call('post', editor + '/publish')
          .set('Cookie', cookie)
          .expect(200);
        return snapshot;
      });
    try {
      await call('put', path, secret).send(input).expect(409);
    } finally {
      read.mockRestore();
    }
    await call('get', path, secret).expect(404);
    await call('put', path, secret).send(input).expect(404);
    await call('delete', path, secret).expect(409);
    const listed = (await call('get', drafts, secret)).body.drafts as {
      id: string;
    }[];
    expect(listed.some((draft) => draft.id === created.body.id)).toBe(false);
    expect(
      (await call('get', editor).set('Cookie', cookie)).body,
    ).toMatchObject({
      status: 'PUBLISHED',
      title: 'Reviewed',
      categoryIds: [categoryId],
    });
  });

  it('rechecks approval, role, active status and email verification for issuance and use', async () => {
    const { secret } = await keyFor(owner);
    async function denied() {
      expect((await issueDraftKey(db, owner)) === null).toBe(true);
      await call('get', drafts, secret).expect(403);
    }
    try {
      await db.organization.updateMany({
        where: { ownerId: owner },
        data: { verificationStatus: 'REJECTED' },
      });
      await denied();
      await db.organization.updateMany({
        where: { ownerId: owner },
        data: { verificationStatus: 'APPROVED' },
      });
      for (const data of [
        { role: 'STUDENT' },
        { status: 'SUSPENDED' },
        { emailVerifiedAt: null },
      ] as const) {
        await db.user.update({ where: { id: owner }, data });
        await denied();
        await db.user.update({
          where: { id: owner },
          data: {
            role: 'ORGANIZER',
            status: 'ACTIVE',
            emailVerifiedAt: new Date(),
          },
        });
      }
    } finally {
      await db.user.update({
        where: { id: owner },
        data: {
          role: 'ORGANIZER',
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
        },
      });
      await db.organization.updateMany({
        where: { ownerId: owner },
        data: { verificationStatus: 'APPROVED' },
      });
    }
  });

  it('counts concurrent requests per verified key, independently of sibling keys and across routes', async () => {
    const key = await keyFor(owner);
    const sibling = await keyFor(owner);
    const results = await Promise.all(
      Array.from({ length: DRAFT_KEY_LIMIT + 1 }, () =>
        call('get', drafts, key.secret).then((response) => response.status),
      ),
    );
    expect(results.filter((status) => status === 200)).toHaveLength(
      DRAFT_KEY_LIMIT,
    );
    expect(results.filter((status) => status === 429)).toHaveLength(1);
    await call('post', drafts, key.secret)
      .send(input)
      .expect(429)
      .expect('Retry-After', '60');
    await call('get', drafts, sibling.secret).expect(200);
    await db.organizerApiKey.update({
      where: { id: key.id },
      data: { windowEndsAt: new Date(0) },
    });
    await call('get', drafts, key.secret).expect(200);
    await revokeDraftKey(db, key.id);
    await call('get', drafts, key.secret).expect(401);
  });

  it('serves the Swagger security scheme, examples and error responses for all five routes', async () => {
    const { body } = await call('get', '/api/docs-json').expect(200);
    const doc = body as OpenAPIObject;
    expect(doc.components?.securitySchemes?.draftKey).toMatchObject({
      type: 'apiKey',
      in: 'header',
      name: 'X-API-Key',
    });
    expect(doc.components?.schemas?.CreateOrganizerEventDto).toMatchObject({
      properties: {
        categoryIds: {
          type: 'array',
          items: { type: 'string', format: 'uuid' },
        },
        location: { type: 'string', nullable: true },
        capacity: { type: 'integer', nullable: true },
        registrationDeadline: {
          type: 'string',
          format: 'date-time',
          nullable: true,
        },
      },
    });
    for (const [path, method, success] of [
      [drafts, 'get', '200'],
      [drafts, 'post', '201'],
      [drafts + '/{id}', 'get', '200'],
      [drafts + '/{id}', 'put', '200'],
      [drafts + '/{id}', 'delete', '204'],
    ] as const) {
      const op = doc.paths[path]?.[method] as OperationObject;
      expect(op.security).toContainEqual({ draftKey: [] });
      for (const code of [success, '401', '403', '429'])
        expect(op.responses[code]).toBeDefined();
      if (success !== '204')
        expect(JSON.stringify(op.responses[success])).toContain(
          'Campus open day',
        );
      if (method === 'post' || method === 'put')
        expect(JSON.stringify(op.requestBody)).toContain('Campus open day');
    }
  });
});
