import { once } from 'node:events';
import WebSocket from 'ws';
import { NotificationDeliveryService } from '../src/notifications/notification-delivery.service.js';
import { randomUUID, createHash, createHmac } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { MailService } from '../src/auth/mail/mail.service.js';
import { RESEND_REQUEST_LIMIT } from '../src/auth/guards/resend-rate-limit.guard.js';
import { configureApplication } from '../src/config/application.js';
import { validateEnvironment } from '../src/config/environment.js';

const password = 'Verification-password-2026!';
const mail = { sendPasswordResetEmail: vi.fn().mockResolvedValue(undefined), sendVerificationEmail: vi.fn() };
const codeSecret = 'email-verification-e2e-fixture-key';
const hash = (userId: string, code: string) => createHmac('sha256', codeSecret).update(userId + ':' + code).digest('hex');

describe('registration and email verification with PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const ids: string[] = [];
  const previousOrigin = process.env.FRONTEND_ORIGIN;

  const input = () => ({ firstName: 'Email', lastName: 'Verification', email: `verification-${randomUUID()}@example.test`, password });
  async function register() {
    const credentials = input();
    const response = await request(app.getHttpServer()).post('/api/auth/register/student').send(credentials).expect(201);
    ids.push(response.body.id);
    return { credentials, user: response.body };
  }
  let testIp = 40;
  const lastCode = (): string => mail.sendVerificationEmail.mock.lastCall![1];
  const verify = (code: string | number, email = mail.sendVerificationEmail.mock.lastCall![0]) =>
    request(app.getHttpServer()).post('/api/email-verification/verify-email')
      .set('X-Forwarded-For', `192.0.2.${testIp}`).send({ email, code });
  const resend = (credentials: { email: string }) => request(app.getHttpServer()).post('/api/auth/resend-verification').send({ email: credentials.email });
  const status = (recoveryToken: string) => request(app.getHttpServer()).post('/api/email-verification/recovery-status').send({ recoveryToken });
  const retry = (recoveryToken: string) => request(app.getHttpServer()).post('/api/email-verification/retry').send({ recoveryToken });

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !decodeURIComponent(new URL(url).pathname).endsWith('_test')) throw new Error('Use a dedicated TEST_DATABASE_URL ending in _test');
    process.env.DATABASE_URL = url;
    process.env.EMAIL_VERIFICATION_CODE_SECRET = codeSecret;
    process.env.FRONTEND_ORIGIN = 'https://localhost:8443';
    const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(MailService).useValue(mail).compile();
    app = module.createNestApplication();
    app.use(cookieParser());
    configureApplication(app, validateEnvironment());
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
  });
  beforeEach(() => { testIp++; mail.sendVerificationEmail.mockReset().mockResolvedValue(undefined); });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.emailVerificationToken.deleteMany({ where: { userId: { in: ids } } });
        const application = { submittedById: { in: ids } };
        await prisma.decisionEmail.deleteMany({ where: { decision: { application } } });
        await prisma.applicationDecision.deleteMany({ where: { application } });
        await prisma.organizationApplication.deleteMany({ where: { submittedById: { in: ids } } });
        await prisma.organization.deleteMany({ where: { ownerId: { in: ids } } });
        await prisma.studentProfile.deleteMany({ where: { userId: { in: ids } } });
        await prisma.user.deleteMany({ where: { id: { in: ids } } });
      }
    } finally {
      if (app) await app.close();
      if (previousOrigin === undefined) delete process.env.FRONTEND_ORIGIN;
      else process.env.FRONTEND_ORIGIN = previousOrigin;
    }
  });

  it.each(['logout', 'suspension', 'reset', 'rotation', 'expiry', 'legacy logout'])(
    'blocks delivery on an established socket after %s',
    async reason => {
      const { user } = await register();
      await verify(lastCode()).expect(200);
      const origin = 'https://localhost:8443';
      const claims = reason === 'legacy logout' ? { sub: user.id } : { sub: user.id, sid: randomUUID() };
      const cookie = 'access_token=' + await jwt.signAsync(claims, { expiresIn: reason === 'expiry' ? 3 : 120 });
      const http = request(app.getHttpServer());
      const address = await app.getUrl();
      const ws = new WebSocket(address.replace('http:', 'ws:') + '/api/socket.io/?EIO=4&transport=websocket',
        { origin, headers: { Cookie: cookie } });
      const received: string[] = [];
      ws.on('message', data => {
        if (Buffer.isBuffer(data)) received.push(data.toString('utf8'));
      });
      const publish = () => app.get(NotificationDeliveryService).publish([{ userId: user.id, notificationId: randomUUID() }]);
      const extend = () => http.post('/api/auth/extend').set('Origin', origin).set('X-Session-User', user.id).set('Cookie', cookie);
      try {
        await once(ws, 'open');
        ws.send('40');
        await vi.waitFor(() => expect(received.some(frame => frame.startsWith('40'))).toBe(true));
        publish();
        await vi.waitFor(() => expect(received.some(frame => frame.includes('notification.created'))).toBe(true));
        const closed = once(ws, 'close');
        if (reason === 'suspension') {
          await prisma.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED' } });
          await extend().expect(403);
        } else if (reason === 'reset') {
          await prisma.user.update({ where: { id: user.id }, data: { sessionVersion: { increment: 1 } } });
          await extend().expect(401);
        } else if (reason === 'rotation') {
          await extend().expect(204);
        } else if (reason !== 'expiry') {
          if (reason === 'legacy logout') await extend().expect(403);
          await http.post('/api/auth/logout').set('Cookie', cookie).expect(204);
          await extend().expect(401);
        }
        // Logout must disconnect an idle socket without needing a delivery.
        if (reason === 'rotation' || reason === 'suspension' || reason === 'reset') publish();
        await closed;
        expect(received.filter(frame => frame.includes('notification.created'))).toHaveLength(1);
      } finally {
        ws.terminate();
      }
    },
  );

  it('rotates only live sessions, permits ten renewals and revokes the chain on logout', async () => {
    const { credentials, user } = await register();
    await verify(lastCode()).expect(200);
    const http = request(app.getHttpServer());
    const login = await http.post('/api/auth/login').send({ email: credentials.email, password }).expect(200);
    let cookie = login.get('Set-Cookie')![0]!.split(';')[0]!;
    const extend = (value: string, origin = 'https://localhost:8443') =>
      http.post('/api/auth/extend').set('Cookie', value).set('Origin', origin).set('X-Session-User', user.id);
    await extend(cookie, 'https://example.test').expect(403);
    await http.post('/api/auth/extend').set('Cookie', cookie).set('X-Session-User', user.id).expect(403);
    await http.post('/api/auth/extend').set('Cookie', cookie).set('Origin', 'https://localhost:8443')
      .set('X-Session-User', randomUUID()).expect(403);
    await extend('access_token=invalid').expect(401);
    const expired = await jwt.signAsync({ sub: user.id, sid: randomUUID() }, { expiresIn: -1 });
    await extend('access_token=' + expired).expect(401);
    await http.post('/api/auth/logout').set('Cookie', cookie).set('Origin', 'https://example.test').expect(403);
    const race = await Promise.all([extend(cookie), extend(cookie)]);
    expect(race.map(r => r.status).sort((a, b) => a - b)).toEqual([204, 401]);
    await extend(cookie).expect(401);
    cookie = race.find(r => r.status === 204)!.get('Set-Cookie')![0]!.split(';')[0]!;
    await extend(cookie).set('X-Session-Extensions', '10').expect(409);
    await http.get('/api/auth/admin-check').set('Cookie', cookie).expect(403);
    for (let i = 1; i < 10; ++i) {
      const next = await extend(cookie).expect(204);
      cookie = next.get('Set-Cookie')![0]!.split(';')[0]!;
    }
    await extend(cookie).expect(403);
    await http.post('/api/auth/logout').set('Cookie', cookie).expect(204);
    await http.get('/api/auth/me').set('Cookie', cookie).expect(204);
    await extend(cookie).expect(401);
  });

  it('resets a password once, expires links and revokes prior sessions', async () => {
    const { credentials, user } = await register();
    const { email } = credentials;
    const post = (path: string, body: object) =>
      request(app.getHttpServer()).post('/api/auth/' + path).send(body);
    const forgot = () => post('forgot-password', { email });
    await post('forgot-password', { email: input().email }).expect(204);
    await forgot().expect(204);
    expect(mail.sendPasswordResetEmail).not.toHaveBeenCalled();
    await verify(lastCode()).expect(200);
    const login = await post('login', { email, password }).expect(200);
    const cookie = login.get('Set-Cookie')![0]!.split(';')[0]!;
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', cookie).expect(200);
    await forgot().expect(204);
    await forgot().expect(204);
    expect(mail.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    const token = mail.sendPasswordResetEmail.mock.calls[0]![1];
    const where = { id: user.id };
    expect((await prisma.user.findUniqueOrThrow({ where })).resetTokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    const next = 'New-Password-2026!';
    const reset = () => post('reset-password', { token, password: next });
    await post('reset-password', { token, password: 'weak' }).expect(400);
    expect((await Promise.all([reset(), reset()])).map(r => r.status).sort((a, b) => a - b)).toEqual([204, 400]);
    await reset().expect(400);
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', cookie).expect(204);
    await request(app.getHttpServer()).post('/api/auth/extend').set('Cookie', cookie)
      .set('Origin', 'https://localhost:8443').set('X-Session-User', user.id).expect(401);
    await post('login', { email, password }).expect(401);
    await post('login', { email, password: next }).expect(200);
    await forgot().expect(204);
    await prisma.user.update({ where, data: { resetExpiresAt: new Date(0) } });
    await post('reset-password', { token: mail.sendPasswordResetEmail.mock.calls[1]![1], password }).expect(400);
  });

  it.each(['student', 'organizer'])('requires email verification before %s login and existing-cookie access', async (role) => {
    const data = { ...input(), ...(role === 'organizer' ? { organizationName: 'Verification Club', type: 'STUDENT_CLUB', representativeFullName: 'Email Verification', academicPosition: 'Coordinator', phoneNumber: '+212612345678' } : {}) };
    const created = await request(app.getHttpServer()).post(`/api/auth/register/${role}`).send(data).expect(201);
    ids.push(created.body.id);
    expect(created.body.verificationEmailSent).toBe(true);
    expect(created.body.passwordHash).toBeUndefined();
    const credentials = { email: data.email, password };
    const denied = await request(app.getHttpServer()).post('/api/auth/login').send(credentials).expect(403);
    expect(denied.body.code).toBe('EMAIL_NOT_VERIFIED');
    expect(denied.headers['set-cookie']).toBeUndefined();
    const cookie = `access_token=${await jwt.signAsync({ sub: created.body.id })}`;
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', cookie).expect(403);
    const token = lastCode();
    const saved = await prisma.emailVerificationToken.findUniqueOrThrow({ where: { tokenHash: hash(created.body.id, token) } });
    expect(saved.expiresAt.getTime() - saved.createdAt.getTime()).toBeGreaterThan(590000);
    expect(saved.expiresAt.getTime() - saved.createdAt.getTime()).toBeLessThanOrEqual(600000);
    const verification = await verify(token).expect(200);
    expect(verification.headers['set-cookie']).toBeUndefined();
    await verify(token).expect(400);
    const login = await request(app.getHttpServer()).post('/api/auth/login').send(credentials).expect(200);
    expect(login.headers['set-cookie']).toBeDefined();
    const me = await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', cookie).expect(200);
    expect(me.body.status).toBe(role === 'organizer' ? 'PENDING' : 'ACTIVE');
    if (role === 'organizer') expect(me.body.organization.verificationStatus).toBe('PENDING');
    await resend(credentials).expect(200);
  });

  it.each(['student', 'organizer'])('resumes %s onboarding from the registration browser', async (role) => {
    const details = role === 'organizer' ? {
      organizationName: 'Resume Club', type: 'STUDENT_CLUB', representativeFullName: 'Email Verification',
      academicPosition: 'Coordinator', phoneNumber: '+212612345678',
    } : {};
    const created = await request(app.getHttpServer()).post(`/api/auth/register/${role}`).send({ ...input(), ...details }).expect(201);
    ids.push(created.body.id);

    const registration = created.get('Set-Cookie')?.find((cookie) => cookie.startsWith('registration_verification='));
    expect(registration).toContain('HttpOnly');
    expect(registration).toContain('Secure');
    const registrationCookie = registration!.split(';', 1)[0]!;
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', registrationCookie).expect(204);
    expect(await prisma.organizationApplication.count({ where: { submittedById: created.body.id } })).toBe(0);

    const token = lastCode();
    const confirmed = await verify(token).set('Cookie', registrationCookie).expect(200);
    expect(confirmed.body).toEqual({ message: 'Email verified successfully.', sessionCreated: true });
    const session = confirmed.get('Set-Cookie')?.find((cookie) => cookie.startsWith('access_token='));
    expect(session).toContain('HttpOnly');
    expect(session).toContain('Secure');

    const me = await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', session!.split(';', 1)[0]!).expect(200);
    expect(me.body.id).toBe(created.body.id);
    expect(me.body.onboarding).toEqual({
      complete: role === 'organizer',
      nextStep: role === 'student' ? 'SELECT_INTERESTS' : 'NONE',
    });
    await verify(token).set('Cookie', registrationCookie).expect(400);
    if (role === 'organizer') {
      expect(me.body.organization.verificationStatus).toBe('PENDING');
      const applications = await prisma.organizationApplication.findMany({
        where: { submittedById: created.body.id },
        include: { organization: true },
      });
      expect(applications).toHaveLength(1);
      expect(applications[0]).toMatchObject({
        id: me.body.organization.application.id,
        status: 'PENDING',
        revision: 1,
        organization: { orgName: details.organizationName, phoneNumber: details.phoneNumber },
      });
      await request(app.getHttpServer()).patch('/api/organizer-applications/draft')
        .set('Cookie', session!.split(';', 1)[0]!).send({ academicPosition: 'Updated role' }).expect(409);
    }
  });

  it('verifies an email without signing in when the registration cookie belongs to another account', async () => {
    const { user: other } = await register();
    await register();
    const registration = `registration_verification=${other.verificationRecoveryToken}`;
    const response = await verify(lastCode()).set('Cookie', registration).expect(200);
    expect(response.body).toEqual({ message: 'Email verified successfully.' });
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('publishes the signup proof and only replaces it in admin review after resubmission', async () => {
    const original = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aFfsAAAAASUVORK5CYII=', 'base64');
    const replacement = Buffer.from('%PDF-1.4\nOrganizer replacement\n%%EOF');
    const credentials = {
      ...input(),
      organizationName: 'Proof Campus Club',
      type: 'STUDENT_CLUB',
      representativeFullName: 'Email Verification',
      academicPosition: 'Coordinator',
      phoneNumber: '+212612345678',
    };
    const registerWithProof = () => request(app.getHttpServer())
      .post('/api/auth/register/organizer').field(credentials);
    await registerWithProof().attach('proof', Buffer.from('Invalid document'), 'affiliation.png').expect(400);
    expect(await prisma.user.count({ where: { email: credentials.email } })).toBe(0);

    const created = await registerWithProof().attach('proof', original, 'affiliation.png').expect(201);
    ids.push(created.body.id);
    expect(await prisma.organizationApplication.count({ where: { submittedById: created.body.id } })).toBe(0);
    const registration = created.get('Set-Cookie')!.find((cookie) => cookie.startsWith('registration_verification='))!.split(';', 1)[0]!;
    const verified = await verify(lastCode()).set('Cookie', registration).expect(200);
    const organizerCookie = verified.get('Set-Cookie')!.find((cookie) => cookie.startsWith('access_token='))!.split(';', 1)[0]!;
    const session = await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', organizerCookie).expect(200);
    const applicationId: string = session.body.organization.application.id;
    const admin = await prisma.user.create({ data: {
      email: `proof-admin-${randomUUID()}@example.test`, firstName: 'Proof', lastName: 'Reviewer',
      role: 'ADMIN', status: 'ACTIVE', emailVerifiedAt: new Date(), passwordHash: 'proof-review-fixture',
    } });
    ids.push(admin.id);
    const adminCookie = `access_token=${await jwt.signAsync({ sub: admin.id })}`;
    const review = () => request(app.getHttpServer()).get(`/api/admin/applications/${applicationId}/review`).set('Cookie', adminCookie).expect(200);
    const proofRoute = (proofId: string) => `/api/admin/applications/${applicationId}/proof/${proofId}`;
    const readProof = (proofId: string) => request(app.getHttpServer()).get(proofRoute(proofId)).set('Cookie', adminCookie);
    const originalProof = (await review()).body.organization.proof;
    expect(originalProof).toEqual({ id: expect.any(String), name: 'affiliation.png', mediaType: 'image/png' });
    await request(app.getHttpServer()).get(proofRoute(originalProof.id)).expect(401);
    await request(app.getHttpServer()).get(proofRoute(originalProof.id)).set('Cookie', organizerCookie).expect(403);
    await request(app.getHttpServer()).get(`/api/admin/applications/${randomUUID()}/proof/${originalProof.id}`).set('Cookie', adminCookie).expect(404);
    const preview = await readProof(originalProof.id).expect('Content-Type', 'image/png')
      .expect('Content-Disposition', /^inline; filename="affiliation\.png"/)
      .expect('Cache-Control', 'private, no-store').expect(200);
    expect(preview.body).toEqual(original);

    await request(app.getHttpServer()).post(`/api/admin/applications/${applicationId}/request-changes`)
      .set('Cookie', adminCookie).send({ reason: 'Please update your affiliation document.', expectedRevision: 1 }).expect(201);
    const saved = await request(app.getHttpServer()).patch('/api/organizer-applications/draft').set('Cookie', organizerCookie)
      .field('changes', JSON.stringify({ academicPosition: 'Faculty Advisor' }))
      .attach('proof', replacement, 'updated-affiliation.pdf').expect(200);
    const draftProof = saved.body.draft.proof;
    expect(draftProof).toEqual({ id: expect.any(String), name: 'updated-affiliation.pdf', mediaType: 'application/pdf' });
    expect((await request(app.getHttpServer()).get('/api/organizer-applications/draft').set('Cookie', organizerCookie).expect(200)).body.draft.proof).toEqual(draftProof);
    expect((await review()).body.organization.proof).toEqual(originalProof);
    await readProof(draftProof.id).expect(404);
    await readProof(originalProof.id).expect(200);

    const stranger = await prisma.user.create({ data: {
      email: `proof-organizer-${randomUUID()}@example.test`, firstName: 'Other', lastName: 'Organizer',
      role: 'ORGANIZER', status: 'PENDING', emailVerifiedAt: new Date(), passwordHash: 'proof-owner-fixture',
    } });
    ids.push(stranger.id);
    const strangerCookie = `access_token=${await jwt.signAsync({ sub: stranger.id })}`;
    await request(app.getHttpServer()).get('/api/organizer-applications/draft').set('Cookie', strangerCookie).expect(200)
      .expect(({ body }) => expect(body.draft).toBeNull());
    await request(app.getHttpServer()).patch('/api/organizer-applications/draft').set('Cookie', strangerCookie)
      .send({ removeProof: true, draftOwnerId: created.body.id }).expect(400);
    await request(app.getHttpServer()).patch('/api/organizer-applications/draft').set('Cookie', strangerCookie)
      .send({ removeProof: true }).expect(200);
    expect(await prisma.organizerProof.findUnique({ where: { id: String(draftProof.id) } })).not.toBeNull();

    await request(app.getHttpServer()).patch('/api/organizer-applications/draft').set('Cookie', organizerCookie)
      .send({ removeProof: true }).expect(200)
      .expect(({ body }) => expect(body.draft).not.toHaveProperty('proof'));
    expect(await prisma.organizerProof.findUnique({ where: { id: String(draftProof.id) } })).toBeNull();
    await readProof(originalProof.id).expect(200);

    await request(app.getHttpServer()).patch('/api/organizer-applications/draft').set('Cookie', organizerCookie)
      .attach('proof', Buffer.from('not a PDF'), 'invalid.pdf').expect(400);
    const reattached = await request(app.getHttpServer()).patch('/api/organizer-applications/draft').set('Cookie', organizerCookie)
      .attach('proof', replacement, 'updated-affiliation.pdf').expect(200);
    const submittedProof = reattached.body.draft.proof;
    await request(app.getHttpServer()).post('/api/organizer-applications/submit').set('Cookie', organizerCookie).expect(201);
    expect((await review()).body).toMatchObject({ id: applicationId, revision: 2, status: 'PENDING',
      organization: { academicPosition: 'Faculty Advisor', proof: submittedProof } });
    await readProof(originalProof.id).expect(404);
    await request(app.getHttpServer()).get(proofRoute(submittedProof.id)).expect(401);
    await request(app.getHttpServer()).get(proofRoute(submittedProof.id)).set('Cookie', organizerCookie).expect(403);
    const download = await request(app.getHttpServer()).get(proofRoute(submittedProof.id)).query({ download: 1 })
      .set('Cookie', adminCookie).buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect('Content-Type', 'application/pdf')
      .expect('Content-Disposition', /^attachment; filename="updated-affiliation\.pdf"/).expect(200);
    expect(download.body).toEqual(replacement);

    await request(app.getHttpServer()).post(`/api/admin/applications/${applicationId}/request-changes`)
      .set('Cookie', adminCookie).send({ reason: 'Submit without a proof if it is unavailable.', expectedRevision: 2 }).expect(201);
    await request(app.getHttpServer()).patch('/api/organizer-applications/draft').set('Cookie', organizerCookie)
      .send({ removeProof: true }).expect(200);
    await readProof(submittedProof.id).expect(200);
    await request(app.getHttpServer()).post('/api/organizer-applications/submit').set('Cookie', organizerCookie).expect(201);
    await readProof(submittedProof.id).expect(404);
    const withoutProof = await review();
    expect(withoutProof.body.organization.proofUrl).toBeNull();
    expect(withoutProof.body.organization.proof ?? null).toBeNull();
  });

  async function passCooldown(userId: string) {
    await prisma.emailVerificationToken.updateMany({
      where: { userId }, data: { createdAt: new Date(Date.now() - 61_000) },
    });
  }

  it('rate limits issuance, invalidates an active code on resend and serializes concurrent requests', async () => {
    const { credentials, user } = await register();
    const oldCode = lastCode();
    const recovery = user.verificationRecoveryToken;
    expect((await status(recovery).expect(200)).body.expiresAt).toBe(user.verificationExpiresAt);
    await resend(credentials).expect(200);
    await retry(recovery).expect(429);
    expect(mail.sendVerificationEmail).toHaveBeenCalledTimes(1);

    await passCooldown(user.id);
    const tabs = await Promise.all([retry(recovery), retry(recovery)]);
    expect(tabs.map((tab) => tab.status).sort((a, b) => a - b)).toEqual([200, 429]);
    expect(mail.sendVerificationEmail).toHaveBeenCalledTimes(2);
    expect(lastCode()).not.toBe(oldCode);
    await verify(oldCode).expect(400);
    expect(await prisma.emailVerificationToken.count({ where: { userId: user.id, usedAt: null } })).toBe(1);
    const verified = await Promise.all([verify(lastCode()), verify(lastCode())]);
    expect(verified.map((result) => result.status).sort((a, b) => a - b)).toEqual([200, 400]);
    expect(await prisma.emailVerificationToken.count({ where: { userId: user.id, usedAt: null } })).toBe(0);
    expect((await status(recovery).expect(200)).body.verified).toBe(true);
  });

  it('retires a failed delivery and allows the existing registration to retry after cooldown', async () => {
    mail.sendVerificationEmail.mockRejectedValueOnce(new Error('SMTP unavailable'));
    const { credentials, user } = await register();
    expect(user.verificationEmailSent).toBe(false);
    expect(user.verificationExpiresAt).toBeNull();
    await verify(lastCode()).expect(400);
    await retry(user.verificationRecoveryToken).expect(429);
    await passCooldown(user.id);
    const sent = await retry(user.verificationRecoveryToken).expect(200);
    expect(Date.parse(sent.body.expiresAt)).toBeGreaterThan(Date.now());
    expect(await prisma.user.count({ where: { email: credentials.email } })).toBe(1);
    await verify(lastCode()).expect(200);
  });

  it('rejects user IDs, email overrides, login tokens and forged/expired recovery capabilities as private ownership proof', async () => {
    const { user, credentials } = await register();
    const before = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    for (const path of ['recovery-status', 'retry']) {
      await request(app.getHttpServer()).post(`/api/email-verification/${path}`).send({ userId: user.id }).expect(400);
      await request(app.getHttpServer()).post(`/api/email-verification/${path}`).send({ recoveryToken: user.verificationRecoveryToken, email: 'override@example.test' }).expect(400);
      await request(app.getHttpServer()).post(`/api/email-verification/${path}`).send({ recoveryToken: await jwt.signAsync({ sub: user.id }) }).expect(401);
      await request(app.getHttpServer()).post(`/api/email-verification/${path}`).send({ recoveryToken: await jwt.signAsync({ userId: user.id }, { audience: 'email-verification-recovery', expiresIn: -1 }) }).expect(401);
      const fake = user.verificationRecoveryToken.split('.');
      fake[2] = 'a'.repeat(43);
      await request(app.getHttpServer()).post(`/api/email-verification/${path}`).send({ recoveryToken: fake.join('.') }).expect(401);
    }
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', `access_token=${user.verificationRecoveryToken}`).expect(204);
    await request(app.getHttpServer()).post('/api/auth/resend-verification').set('X-Forwarded-For', '192.0.2.32').send({ email: credentials.email, userId: user.id }).expect(400);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.email).toBe(before.email);
    expect(after.passwordHash).toBe(before.passwordHash);
    expect(after.emailVerifiedAt).toBeNull();
    expect(mail.sendVerificationEmail).toHaveBeenCalledTimes(1);
  });

  it('rejects expired codes and numeric inputs and accepts a leading zero as a string', async () => {
    const { user } = await register();
    const row = await prisma.emailVerificationToken.findFirstOrThrow({ where: { userId: user.id } });
    await prisma.emailVerificationToken.update({
      where: { id: row.id }, data: { tokenHash: hash(user.id, '084217'), expiresAt: new Date(Date.now() - 1000) },
    });
    await verify('084217').expect(400);
    await verify('bad').expect(400);
    await prisma.emailVerificationToken.update({
      where: { id: row.id }, data: { expiresAt: new Date(Date.now() + 60_000) },
    });
    await verify(84217).expect(400);
    await verify('084217').expect(200);
  });

  it('persists five concurrent failed attempts and refuses even the correct code afterward', async () => {
    const { user } = await register();
    const correct = lastCode();
    const wrong = correct === '000000' ? '000001' : '000000';
    const results = await Promise.all(Array.from({ length: 6 }, () => verify(wrong)));
    expect(results.map(({ status }) => status)).toEqual(Array(6).fill(400));
    const row = await prisma.emailVerificationToken.findFirstOrThrow({ where: { userId: user.id } });
    expect(row.failedAttempts).toBe(5);
    await verify(correct).expect(400);
    await passCooldown(user.id);
    await retry(user.verificationRecoveryToken).expect(200);
    await verify(lastCode()).expect(200);
  });

  it('returns the same response for unknown, verified, suspended, cooling-down and failed-delivery addresses', async () => {
    const expected = { message: 'If this address belongs to an account awaiting verification, check your inbox.' };
    const { credentials, user } = await register();
    expect((await resend(credentials).expect(200)).body).toEqual(expected);
    expect(mail.sendVerificationEmail).toHaveBeenCalledTimes(1);
    expect((await resend({ email: `unknown-${randomUUID()}@example.test` }).expect(200)).body).toEqual(expected);
    await verify(lastCode()).expect(200);
    expect((await resend(credentials).expect(200)).body).toEqual(expected);
    await prisma.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED', emailVerifiedAt: null } });
    expect((await resend(credentials).expect(200)).body).toEqual(expected);
    expect(mail.sendVerificationEmail).toHaveBeenCalledTimes(1);
    await prisma.user.update({ where: { id: user.id }, data: { status: 'ACTIVE' } });
    await passCooldown(user.id);
    mail.sendVerificationEmail.mockRejectedValueOnce(new Error('SMTP unavailable'));
    expect((await resend(credentials).expect(200)).body).toEqual(expected);
    expect(await prisma.emailVerificationToken.count({ where: { userId: user.id, usedAt: null } })).toBe(0);
    await passCooldown(user.id);
    expect((await resend({ email: ` ${credentials.email.toUpperCase()} ` }).expect(200)).body).toEqual(expected);
    expect(mail.sendVerificationEmail).toHaveBeenCalledTimes(3);
    await verify(lastCode()).expect(200);
  });

  it('validates an email-only DTO while keeping password validation on login', async () => {
    for (const body of [{}, { email: 'bad' }, { email: 123 }, { email: 'a'.repeat(256) + '@example.test' }, { email: 'student@example.test', password }, { email: 'student@example.test', userId: randomUUID() }]) {
      await request(app.getHttpServer()).post('/api/auth/resend-verification').send(body).expect(400);
    }
    await request(app.getHttpServer()).post('/api/auth/login').send({ email: 'student@example.test' }).expect(400);
    const docs = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    expect(docs.body.components.schemas.ResendVerificationDto.required).toEqual(['email']);
    expect(Object.keys(docs.body.components.schemas.ResendVerificationDto.properties)).toEqual(['email']);
  });

  it('rate limits public requests independently of address existence', async () => {
    for (let i = 0; i < RESEND_REQUEST_LIMIT; i++) {
      await request(app.getHttpServer()).post('/api/auth/resend-verification').set('X-Forwarded-For', '192.0.2.8').send({ email: `unknown-${i}@example.test` }).expect(200);
    }
    const response = await request(app.getHttpServer()).post('/api/auth/resend-verification').set('X-Forwarded-For', '192.0.2.8').send({ email: 'another@example.test' }).expect(429);
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('replaces a legacy pending link and sends only to the stored recipient', async () => {
    const { credentials, user } = await register();
    await prisma.emailVerificationToken.updateMany({
      where: { userId: user.id }, data: { failedAttempts: null },
    });
    await verify(lastCode()).expect(400);
    await resend({ email: 'typo-' + credentials.email }).expect(200);
    expect(mail.sendVerificationEmail).toHaveBeenCalledTimes(1);
    await resend(credentials).expect(200);
    expect(mail.sendVerificationEmail).toHaveBeenLastCalledWith(credentials.email, expect.stringMatching(/^[0-9]{6}$/));
    await verify(lastCode()).expect(200);
  });

  it('rate limits verification requests from an IP', async () => {
    for (let i = 0; i < RESEND_REQUEST_LIMIT; i++) {
      await verify('000000', 'unknown@example.test').expect(400);
    }
    await verify('000000', 'unknown@example.test').expect(429);
  });
});
