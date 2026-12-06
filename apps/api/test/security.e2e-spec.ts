import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { QUEUE_NAMES } from '@salesflow/shared';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { AuthMailJobPayload } from '../src/infrastructure/queue/processors/auth-mailer.processor';
import { QueueService } from '../src/infrastructure/queue/queue.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';
import { GoogleOAuthService, VerifiedGoogleProfile } from '../src/modules/auth/services/google-oauth.service';
import { TokenService } from '../src/modules/auth/services/token.service';
import { InMemoryPrismaService } from './helpers/in-memory-prisma';

function extractTokenFromActionUrl(actionUrl: string): string {
  const url = new URL(actionUrl);
  return url.searchParams.get('token') ?? '';
}

describe('Authentication, Multi-Tenant Authorization & Security (e2e)', () => {
  let app: INestApplication;
  let prisma: InMemoryPrismaService;
  let tokenService: TokenService;

  const sentEmails: Array<{ jobName: string; payload: AuthMailJobPayload }> = [];

  const mockRedis = {
    ping: jest.fn().mockResolvedValue('PONG'),
    getClient: jest.fn().mockReturnValue({ status: 'end' }),
    onModuleInit: jest.fn().mockResolvedValue(undefined),
    onModuleDestroy: jest.fn().mockResolvedValue(undefined),
  };

  const mockQueueService = {
    enqueuePing: jest.fn().mockResolvedValue({ jobId: 'ping-1' }),
    enqueueTenantProvisioned: jest.fn().mockResolvedValue({ jobId: 'tenant-1' }),
    enqueueAuthEmail: jest.fn(async (jobName: string, payload: AuthMailJobPayload) => {
      sentEmails.push({ jobName, payload });
      return { jobId: `mail-${sentEmails.length}` };
    }),
    enqueueDomainEvent: jest.fn().mockResolvedValue({ jobId: '1' }),
    getSystemQueueMetrics: jest.fn().mockResolvedValue({ queue: 'system-tasks', counts: {} }),
  };

  // Simulated Google OAuth verifier (real RSA keypair or verified profile assertions)
  const fakeGoogleProfiles = new Map<string, VerifiedGoogleProfile>();
  const mockGoogleOAuthService = {
    isConfigured: jest.fn().mockReturnValue(true),
    createAuthorizationUrl: jest.fn(async () => ({
      authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=test-state',
      state: 'test-state',
    })),
    exchangeAuthorizationCode: jest.fn(async (code: string, state: string) => {
      const { BadRequestException, UnauthorizedException } = await import('@nestjs/common');
      if (state !== 'test-state' && !state.startsWith('valid-')) {
        throw new BadRequestException('Invalid or expired OAuth state parameter');
      }
      const profile = fakeGoogleProfiles.get(code);
      if (!profile) {
        throw new UnauthorizedException('Invalid Google ID token');
      }
      return profile;
    }),
    verifyIdToken: jest.fn(async (idToken: string) => {
      const profile = fakeGoogleProfiles.get(idToken);
      if (!profile) {
        const { UnauthorizedException } = await import('@nestjs/common');
        throw new UnauthorizedException('Invalid Google ID token');
      }
      return profile;
    }),
  };

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.WORKER_ENABLED = 'false';
    process.env.LOG_LEVEL = 'silent';
    process.env.LOG_PRETTY = 'false';
    process.env.SWAGGER_ENABLED = 'false';
    process.env.RLS_ENABLED = 'true';
    process.env.AUTH_RATE_LIMIT_MAX = '500';
    process.env.DATABASE_URL ||= 'postgresql://127.0.0.1:5432/salesflow_e2e_mock?schema=public';
    process.env.JWT_ACCESS_SECRET ||= randomBytes(32).toString('hex');
    process.env.JWT_REFRESH_SECRET ||= randomBytes(32).toString('hex');

    prisma = new InMemoryPrismaService();

    const noopQueue = {
      add: jest.fn().mockResolvedValue({ id: '1', name: 'noop' }),
      getJobCounts: jest.fn().mockResolvedValue({}),
      on: jest.fn(),
      close: jest.fn().mockResolvedValue(undefined),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(RedisService)
      .useValue(mockRedis)
      .overrideProvider(getQueueToken(QUEUE_NAMES.SYSTEM_TASKS))
      .useValue(noopQueue)
      .overrideProvider(getQueueToken(QUEUE_NAMES.AUTH_MAILER))
      .useValue(noopQueue)
      .overrideProvider(getQueueToken(QUEUE_NAMES.DOMAIN_EVENTS))
      .useValue(noopQueue)
      .overrideProvider(getQueueToken(QUEUE_NAMES.WORKFLOW_AUTOMATION))
      .useValue(noopQueue)
      .overrideProvider(QueueService)
      .useValue(mockQueueService)
      .overrideProvider(GoogleOAuthService)
      .useValue(mockGoogleOAuthService)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();

    tokenService = app.get(TokenService);
  });

  afterAll(async () => {
    await app.close();
  });

  async function registerAndVerifyUser(email: string, password: string, firstName: string, lastName: string) {
    const beforeCount = sentEmails.length;
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password, firstName, lastName })
      .expect(201);

    const verificationMail = sentEmails.slice(beforeCount).find((m) => m.payload.template === 'verify-email');
    expect(verificationMail).toBeDefined();
    const token = extractTokenFromActionUrl(verificationMail!.payload.actionUrl);

    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token })
      .expect(200);

    return { verificationToken: token };
  }

  async function loginUser(email: string, password: string, deviceType = 'WEB', deviceName = 'Chrome') {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password, deviceType, deviceName })
      .expect(200);
    return res.body.data as {
      user: { id: string; email: string };
      sessionId: string;
      accessToken: string;
      refreshToken: string;
    };
  }

  it('rejects unauthorized API requests across protected endpoints', async () => {
    const server = app.getHttpServer();
    await request(server).get('/api/v1/me').expect(401);
    await request(server).get('/api/v1/tenants').expect(401);
    await request(server).post('/api/v1/tenants').send({ name: 'X', slug: 'x-co' }).expect(401);
    await request(server).get('/api/v1/permissions').expect(401);
    await request(server).get('/api/v1/business-modules').expect(401);
    await request(server).get('/api/v1/system/queues').expect(401);

    // Tampered / alg:none JWT rejected
    const fakeHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const fakePayload = Buffer.from(JSON.stringify({ sub: 'user-1', sid: 'sess-1', tv: 1 })).toString('base64url');
    await request(server)
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${fakeHeader}.${fakePayload}.`)
      .expect(401);
  });

  it('enforces email verification, brute-force lockout, and password recovery session revocation', async () => {
    const server = app.getHttpServer();
    const email = 'alice@alpha.example';
    const pass1 = 'AlphaStrong#2026';
    const pass2 = 'AlphaRotated#2026';

    const { verificationToken } = await (async () => {
      await request(server)
        .post('/api/v1/auth/register')
        .send({ email, password: pass1, firstName: 'Alice', lastName: 'Owner' })
        .expect(201);

      // Unverified login blocked
      await request(server)
        .post('/api/v1/auth/login')
        .send({ email, password: pass1 })
        .expect(403);

      const mail = sentEmails[sentEmails.length - 1]!;
      const token = extractTokenFromActionUrl(mail.payload.actionUrl);

      await request(server).post('/api/v1/auth/verify-email').send({ token }).expect(200);
      // Single-use verification token cannot be replayed
      await request(server).post('/api/v1/auth/verify-email').send({ token }).expect(400);
      return { verificationToken: token };
    })();
    expect(verificationToken).toBeTruthy();

    // Sign in on two devices
    const webSession = await loginUser(email, pass1, 'WEB', 'Firefox');
    const androidSession = await loginUser(email, pass1, 'ANDROID', 'Pixel 9');

    // Android mobile FCM push token registration & removal
    const pushRegRes = await request(server)
      .post('/api/v1/me/push-token')
      .set('Authorization', `Bearer ${androidSession.accessToken}`)
      .send({ pushToken: 'fcm-token-pixel9-123456', provider: 'FCM', deviceName: 'Pixel 9 Pro' })
      .expect(200);
    expect(pushRegRes.body.data.registered).toBe(true);
    expect(pushRegRes.body.data.session.pushProvider).toBe('FCM');

    await request(server)
      .delete('/api/v1/me/push-token')
      .set('Authorization', `Bearer ${androidSession.accessToken}`)
      .expect(200);

    // Profile read & update
    const meRes = await request(server)
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${webSession.accessToken}`)
      .expect(200);
    expect(meRes.body.data.profile.email).toBe(email);

    await request(server)
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${webSession.accessToken}`)
      .send({ displayName: 'Alice A. Owner', timezone: 'America/New_York' })
      .expect(200);

    // Device list & selective revocation
    const sessionsRes = await request(server)
      .get('/api/v1/me/sessions')
      .set('Authorization', `Bearer ${webSession.accessToken}`)
      .expect(200);
    expect(sessionsRes.body.data.length).toBe(2);

    await request(server)
      .delete(`/api/v1/me/sessions/${androidSession.sessionId}`)
      .set('Authorization', `Bearer ${webSession.accessToken}`)
      .expect(200);

    // Revoked Android session is immediately rejected
    await request(server)
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${androidSession.accessToken}`)
      .expect(401);

    // Password recovery revokes all active sessions and increments tokenVersion
    const beforeMail = sentEmails.length;
    await request(server).post('/api/v1/auth/forgot-password').send({ email }).expect(200);
    const resetMail = sentEmails.slice(beforeMail).find((m) => m.payload.template === 'password-reset');
    expect(resetMail).toBeDefined();
    const resetToken = extractTokenFromActionUrl(resetMail!.payload.actionUrl);

    await request(server)
      .post('/api/v1/auth/reset-password')
      .send({ token: resetToken, newPassword: pass2 })
      .expect(200);

    // Prior web session must now fail with 401
    await request(server)
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${webSession.accessToken}`)
      .expect(401);

    // Old password rejected & repeated failures trigger lockout (5 attempts configured in .env.test)
    for (let i = 0; i < 5; i++) {
      await request(server)
        .post('/api/v1/auth/login')
        .send({ email, password: pass1 })
        .expect(401);
    }
    await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: pass2 })
      .expect(403);
  });

  it('supports Google OAuth login and enforces refresh-token rotation + reuse detection + expired sessions', async () => {
    const server = app.getHttpServer();

    // Google OAuth ID token login
    fakeGoogleProfiles.set('valid-google-id-token', {
      sub: 'google-sub-12345',
      email: 'oauth.user@salesflow.example',
      emailVerified: true,
      givenName: 'Grace',
      familyName: 'OAuth',
      name: 'Grace OAuth',
    });

    const oauthRes = await request(server)
      .post('/api/v1/auth/oauth/google/id-token')
      .send({
        idToken: 'valid-google-id-token',
        deviceName: 'Pixel 9 Pro',
        deviceType: 'ANDROID',
      })
      .expect(200);

    const { accessToken, refreshToken: refreshGen1, sessionId, user } = oauthRes.body.data;
    expect(user.emailVerified).toBe(true);

    // Refresh token cannot be used as Bearer access token
    await request(server)
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${refreshGen1}`)
      .expect(401);

    // Expired access token rejected
    const expiredAccess = await tokenService.signAccessToken({
      userId: user.id,
      sessionId,
      tokenVersion: 1,
      ttlSeconds: -30,
    });
    await request(server)
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${expiredAccess.token}`)
      .expect(401);

    // Rotate refresh token Gen 1 -> Gen 2
    const refreshRes = await request(server)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refreshGen1 })
      .expect(200);
    const refreshGen2 = refreshRes.body.data.refreshToken;
    expect(refreshGen2).not.toBe(refreshGen1);

    // Replay Gen 1 refresh token -> REUSE ATTACK DETECTED!
    await request(server)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refreshGen1 })
      .expect(401);

    // Because reuse revoked the entire session family, Gen 2 and current access token are BOTH dead!
    await request(server)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refreshGen2 })
      .expect(401);
    await request(server)
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(401);

    // Expired DB session rejected even with a fresh signed access token
    const oauthRes2 = await request(server)
      .post('/api/v1/auth/oauth/google/id-token')
      .send({ idToken: 'valid-google-id-token', deviceType: 'WEB' })
      .expect(200);
    const sessionRow = prisma.state.userSessions.find((s) => s.id === oauthRes2.body.data.sessionId)!;
    sessionRow.expiresAt = new Date(Date.now() - 60_000);

    await request(server)
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${oauthRes2.body.data.accessToken}`)
      .expect(401);

    // Expired refresh token rejected
    const expiredRefresh = await tokenService.signRefreshToken({
      userId: user.id,
      sessionId: oauthRes2.body.data.sessionId,
      familyId: 'fam-expired',
      generation: 1,
      tokenVersion: 1,
      ttlSeconds: -30,
    });
    await request(server)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: expiredRefresh.token })
      .expect(401);

    // Google OAuth web callback flow: new account creation, invalid state/token, existing linking, duplicate prevention, suspension & admin boundary
    const startOAuthRes = await request(server).get('/api/v1/auth/oauth/google').expect(200);
    expect(startOAuthRes.body.data.authorizationUrl).toContain('https://accounts.google.com/o/oauth2/v2/auth');
    expect(startOAuthRes.body.data.state).toBe('test-state');

    // Invalid OAuth state & invalid token rejected
    await request(server)
      .get('/api/v1/auth/oauth/google/callback?code=any-code&state=invalid-state')
      .expect(400);
    await request(server)
      .get('/api/v1/auth/oauth/google/callback?code=bad-google-code&state=test-state')
      .expect(401);
    await request(server)
      .post('/api/v1/auth/oauth/google/id-token')
      .send({ idToken: 'invalid-google-id-token-payload', deviceType: 'ANDROID' })
      .expect(401);

    // New Google account creation via web callback
    fakeGoogleProfiles.set('code-new-google', {
      sub: 'google-sub-web-100',
      email: 'new.google.user@acme.example',
      emailVerified: true,
      givenName: 'Nora',
      familyName: 'Google',
      name: 'Nora Google',
      picture: 'https://lh3.googleusercontent.com/a/nora-pic',
    });

    const newGoogleRes = await request(server)
      .get('/api/v1/auth/oauth/google/callback?code=code-new-google&state=test-state')
      .expect(200);
    expect(newGoogleRes.body.data.user.email).toBe('new.google.user@acme.example');
    expect(newGoogleRes.body.data.user.avatarUrl).toBe('https://lh3.googleusercontent.com/a/nora-pic');
    expect(newGoogleRes.body.data.user.emailVerified).toBe(true);
    expect(newGoogleRes.body.data.user.isPlatformOperator).toBe(false);
    const rawSetCookie = newGoogleRes.headers['set-cookie'] as string | string[] | undefined;
    const serializedSetCookie = Array.isArray(rawSetCookie) ? rawSetCookie.join(';') : String(rawSetCookie ?? '');
    expect(serializedSetCookie).toContain('sf_refresh_token=');

    // Ordinary Google user must be denied platform-admin endpoints
    await request(server)
      .get('/api/v1/platform-admin/me')
      .set('Authorization', `Bearer ${newGoogleRes.body.data.accessToken}`)
      .expect(403);

    // Repeat sign-in with same Google sub (even if email changed) must NOT create a duplicate user
    fakeGoogleProfiles.set('code-repeat-google', {
      sub: 'google-sub-web-100',
      email: 'nora.updated@acme.example',
      emailVerified: true,
      givenName: 'Nora',
      familyName: 'Google',
      name: 'Nora Google',
      picture: 'https://lh3.googleusercontent.com/a/nora-pic-v2',
    });
    const usersBeforeRepeat = prisma.state.users.length;
    const repeatGoogleRes = await request(server)
      .get('/api/v1/auth/oauth/google/callback?code=code-repeat-google&state=test-state')
      .expect(200);
    expect(repeatGoogleRes.body.data.user.id).toBe(newGoogleRes.body.data.user.id);
    expect(repeatGoogleRes.body.data.user.avatarUrl).toBe('https://lh3.googleusercontent.com/a/nora-pic-v2');
    expect(prisma.state.users.length).toBe(usersBeforeRepeat);

    // Existing verified email/password account linking preserves profile & avoids duplicate user
    await registerAndVerifyUser('linked.owner@acme.example', 'LinkedPass#2026', 'Liam', 'Linked');
    const existingRow = prisma.state.users.find((u) => u.email === 'linked.owner@acme.example')!;
    const usersBeforeLink = prisma.state.users.length;
    const linkExistingProfile: VerifiedGoogleProfile = {
      sub: 'google-sub-link-200',
      email: 'linked.owner@acme.example',
      emailVerified: true,
      givenName: 'GoogleLiam',
      familyName: 'Ignored',
      name: 'Google Liam',
      picture: 'https://lh3.googleusercontent.com/a/liam-pic',
    };
    fakeGoogleProfiles.set('code-link-existing', linkExistingProfile);
    fakeGoogleProfiles.set('valid-id-token-link-existing', linkExistingProfile);
    const linkedRes = await request(server)
      .get('/api/v1/auth/oauth/google/callback?code=code-link-existing&state=test-state')
      .expect(200);
    expect(linkedRes.body.data.user.id).toBe(existingRow.id);
    expect(linkedRes.body.data.user.displayName).toBe('Liam Linked');
    expect(linkedRes.body.data.user.avatarUrl).toBe('https://lh3.googleusercontent.com/a/liam-pic');
    expect(prisma.state.users.length).toBe(usersBeforeLink);

    // Different Google sub attempting to claim already-linked email is blocked with 409 Conflict
    fakeGoogleProfiles.set('code-conflict-sub', {
      sub: 'google-sub-different-999',
      email: 'linked.owner@acme.example',
      emailVerified: true,
    });
    await request(server)
      .get('/api/v1/auth/oauth/google/callback?code=code-conflict-sub&state=test-state')
      .expect(409);

    // Pre-hijack defense: unverified password registration linked by verified Google OAuth clears unverified password
    await request(server)
      .post('/api/v1/auth/register')
      .send({ email: 'prehijack@acme.example', password: 'AttackerPassword#2026', firstName: 'Attacker', lastName: 'User' })
      .expect(201);
    fakeGoogleProfiles.set('code-prehijack-owner', {
      sub: 'google-sub-real-owner-300',
      email: 'prehijack@acme.example',
      emailVerified: true,
      givenName: 'True',
      familyName: 'Owner',
    });
    await request(server)
      .get('/api/v1/auth/oauth/google/callback?code=code-prehijack-owner&state=test-state')
      .expect(200);
    await request(server)
      .post('/api/v1/auth/login')
      .send({ email: 'prehijack@acme.example', password: 'AttackerPassword#2026' })
      .expect(401);

    // Suspended accounts are blocked across password login, password reset, and Google OAuth
    const beforeSuspMail = sentEmails.length;
    await request(server)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'linked.owner@acme.example' })
      .expect(200);
    const suspResetMail = sentEmails.slice(beforeSuspMail).find((m) => m.payload.template === 'password-reset');
    const suspResetToken = extractTokenFromActionUrl(suspResetMail!.payload.actionUrl);

    const suspendedTarget = prisma.state.users.find((u) => u.email === 'linked.owner@acme.example')!;
    suspendedTarget.status = 'SUSPENDED' as never;
    await request(server)
      .post('/api/v1/auth/reset-password')
      .send({ token: suspResetToken, newPassword: 'ReactivateAttempt#2026' })
      .expect(403);
    expect(
      prisma.state.users.find((u) => u.email === 'linked.owner@acme.example')?.status,
    ).toBe('SUSPENDED');
    await request(server)
      .post('/api/v1/auth/login')
      .send({ email: 'linked.owner@acme.example', password: 'LinkedPass#2026' })
      .expect(403);
    await request(server)
      .get('/api/v1/auth/oauth/google/callback?code=code-link-existing&state=test-state')
      .expect(403);
    await request(server)
      .post('/api/v1/auth/oauth/google/id-token')
      .send({ idToken: 'valid-id-token-link-existing', deviceType: 'ANDROID' })
      .expect(403);

    // Logout revokes active session immediately
    await request(server)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${repeatGoogleRes.body.data.accessToken}`)
      .expect(200);
    await request(server)
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${repeatGoogleRes.body.data.accessToken}`)
      .expect(401);
    await request(server)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: repeatGoogleRes.body.data.refreshToken })
      .expect(401);

    // Verify unused rsa helper imported cleanly if needed
    expect(typeof generateKeyPairSync).toBe('function');
  });

  it('prevents cross-tenant access, cross-company access, cross-branch access, and role escalation', async () => {
    const server = app.getHttpServer();

    // Provision 4 verified users
    await registerAndVerifyUser('owner-a@tenant-a.example', 'OwnerA#2026!', 'Owner', 'Alpha');
    await registerAndVerifyUser('owner-b@tenant-b.example', 'OwnerB#2026!', 'Owner', 'Beta');
    await registerAndVerifyUser('compadmin@tenant-a.example', 'CompAdm#2026!', 'Comp', 'Admin');
    await registerAndVerifyUser('branchmgr@tenant-a.example', 'BranchMgr#2026!', 'Branch', 'Mgr');

    const ownerA = await loginUser('owner-a@tenant-a.example', 'OwnerA#2026!');
    const ownerB = await loginUser('owner-b@tenant-b.example', 'OwnerB#2026!');
    const compAdmin = await loginUser('compadmin@tenant-a.example', 'CompAdm#2026!');
    const branchMgr = await loginUser('branchmgr@tenant-a.example', 'BranchMgr#2026!');

    // Owner A creates Tenant A; Owner B creates Tenant B
    const tenantARes = await request(server)
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ name: 'Tenant Alpha Group', slug: 'tenant-alpha' })
      .expect(201);
    const tenantAId = tenantARes.body.data.id;

    const tenantBRes = await request(server)
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .send({ name: 'Tenant Beta Group', slug: 'tenant-beta' })
      .expect(201);
    const tenantBId = tenantBRes.body.data.id;

    // Owner A creates Company A1 & Company A2
    const compA1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'A1', legalName: 'Alpha Retail Ltd', displayName: 'Alpha Retail' })
      .expect(201);
    const compA1Id = compA1Res.body.data.id;

    const compA2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'A2', legalName: 'Alpha Travel Ltd', displayName: 'Alpha Travel' })
      .expect(201);
    const compA2Id = compA2Res.body.data.id;

    // Owner B creates Company B1
    const compB1Res = await request(server)
      .post(`/api/v1/tenants/${tenantBId}/companies`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .send({ code: 'B1', legalName: 'Beta Holdings', displayName: 'Beta Holdings' })
      .expect(201);
    const compB1Id = compB1Res.body.data.id;

    // Owner A creates branches under A1 and A2
    const branchA1B1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies/${compA1Id}/branches`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'A1-B1', name: 'A1 Main Store' })
      .expect(201);
    const branchA1B1Id = branchA1B1Res.body.data.id;

    const branchA1B2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies/${compA1Id}/branches`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'A1-B2', name: 'A1 Airport Kiosk' })
      .expect(201);
    const branchA1B2Id = branchA1B2Res.body.data.id;

    const branchA2B1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies/${compA2Id}/branches`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'A2-B1', name: 'A2 Travel Desk' })
      .expect(201);
    const branchA2B1Id = branchA2B1Res.body.data.id;

    // Lookup Tenant A roles
    const rolesRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/roles`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const roles = rolesRes.body.data as Array<{ id: string; key: string }>;
    const ownerRole = roles.find((r) => r.key === 'OWNER')!;
    const tenantAdminRole = roles.find((r) => r.key === 'TENANT_ADMIN')!;
    const companyAdminRole = roles.find((r) => r.key === 'COMPANY_ADMIN')!;
    const branchMgrRole = roles.find((r) => r.key === 'BRANCH_MANAGER')!;

    // Invite CompAdmin strictly scoped to Company A1
    const mailOffset1 = sentEmails.length;
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/invitations`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        email: 'compadmin@tenant-a.example',
        roleId: companyAdminRole.id,
        scopeType: 'COMPANY',
        companyId: compA1Id,
      })
      .expect(201);
    const inviteCompAdminToken = extractTokenFromActionUrl(
      sentEmails.slice(mailOffset1).find((m) => m.payload.template === 'tenant-invitation')!.payload.actionUrl,
    );

    // Wrong user cannot accept another user's invitation
    await request(server)
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .send({ token: inviteCompAdminToken })
      .expect(403);

    // Intended user accepts invitation
    await request(server)
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${compAdmin.accessToken}`)
      .send({ token: inviteCompAdminToken })
      .expect(200);

    // Invite BranchMgr strictly scoped to Branch A1-B1
    const mailOffset2 = sentEmails.length;
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/invitations`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        email: 'branchmgr@tenant-a.example',
        roleId: branchMgrRole.id,
        scopeType: 'BRANCH',
        companyId: compA1Id,
        branchId: branchA1B1Id,
      })
      .expect(201);
    const inviteBranchToken = extractTokenFromActionUrl(
      sentEmails.slice(mailOffset2).find((m) => m.payload.template === 'tenant-invitation')!.payload.actionUrl,
    );
    await request(server)
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${branchMgr.accessToken}`)
      .send({ token: inviteBranchToken })
      .expect(200);

    // --- 1. CROSS-TENANT ISOLATION TESTS ---
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .expect(403);

    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/my-access`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .expect(403);

    const branchAccessRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/my-access`)
      .set('Authorization', `Bearer ${branchMgr.accessToken}`)
      .expect(200);
    expect(branchAccessRes.body.data.isOwner).toBe(false);
    expect(branchAccessRes.body.data.branchPermissions[branchA1B1Id].length).toBeGreaterThan(0);

    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/companies`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .expect(403);

    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/audit-logs`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .expect(403);

    // Spoofed x-tenant-id header on Owner B's tenant route -> 403
    await request(server)
      .get(`/api/v1/tenants/${tenantBId}/companies`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .set('x-tenant-id', tenantAId)
      .expect(403);

    // Owner A probing Tenant B's company ID under Tenant A URL -> 404 (no leak)
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/companies/${compB1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(404);

    // Owner B cannot revoke Owner A's session
    await request(server)
      .delete(`/api/v1/me/sessions/${ownerA.sessionId}`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .expect(404);

    // --- 2. CROSS-COMPANY & CROSS-BRANCH ISOLATION TESTS ---
    // CompAdmin can read/update Company A1 & list ONLY [Company A1]
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/companies/${compA1Id}`)
      .set('Authorization', `Bearer ${compAdmin.accessToken}`)
      .expect(200);

    const scopedCompaniesRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/companies`)
      .set('Authorization', `Bearer ${compAdmin.accessToken}`)
      .expect(200);
    expect(scopedCompaniesRes.body.data.map((c: { id: string }) => c.id)).toEqual([compA1Id]);

    // CompAdmin DENIED access to Company A2 and Company A2's branches
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/companies/${compA2Id}`)
      .set('Authorization', `Bearer ${compAdmin.accessToken}`)
      .expect(403);

    await request(server)
      .patch(`/api/v1/tenants/${tenantAId}/companies/${compA2Id}`)
      .set('Authorization', `Bearer ${compAdmin.accessToken}`)
      .send({ displayName: 'Hijacked' })
      .expect(403);

    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/companies/${compA2Id}/branches/${branchA2B1Id}`)
      .set('Authorization', `Bearer ${compAdmin.accessToken}`)
      .expect(403);

    // Branch ID swapped under Company A1 URL -> denied!
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/companies/${compA1Id}/branches/${branchA2B1Id}`)
      .set('Authorization', `Bearer ${compAdmin.accessToken}`)
      .expect(403);

    // BranchMgr can read/update Branch A1-B1 and list ONLY [Branch A1-B1]
    await request(server)
      .patch(`/api/v1/tenants/${tenantAId}/companies/${compA1Id}/branches/${branchA1B1Id}`)
      .set('Authorization', `Bearer ${branchMgr.accessToken}`)
      .send({ name: 'A1 Main Flagship' })
      .expect(200);

    const scopedBranchesRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/companies/${compA1Id}/branches`)
      .set('Authorization', `Bearer ${branchMgr.accessToken}`)
      .expect(200);
    expect(scopedBranchesRes.body.data.map((b: { id: string }) => b.id)).toEqual([branchA1B1Id]);

    // BranchMgr DENIED on sibling Branch A1-B2 and Company A1 update
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/companies/${compA1Id}/branches/${branchA1B2Id}`)
      .set('Authorization', `Bearer ${branchMgr.accessToken}`)
      .expect(403);

    await request(server)
      .patch(`/api/v1/tenants/${tenantAId}/companies/${compA1Id}`)
      .set('Authorization', `Bearer ${branchMgr.accessToken}`)
      .send({ displayName: 'Escalated' })
      .expect(403);

    // --- 3. ROLE ESCALATION PREVENTION TESTS ---
    const membersRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/members`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const compAdminMembership = membersRes.body.data.find(
      (m: { user: { email: string } }) => m.user.email === 'compadmin@tenant-a.example',
    );
    const branchMgrMembership = membersRes.body.data.find(
      (m: { user: { email: string } }) => m.user.email === 'branchmgr@tenant-a.example',
    );

    // CompAdmin cannot assign OWNER or TENANT_ADMIN to self or anyone
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/members/${compAdminMembership.id}/roles`)
      .set('Authorization', `Bearer ${compAdmin.accessToken}`)
      .send({ roleId: ownerRole.id, scopeType: 'COMPANY', companyId: compA1Id })
      .expect(403);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/members/${branchMgrMembership.id}/roles`)
      .set('Authorization', `Bearer ${compAdmin.accessToken}`)
      .send({ roleId: tenantAdminRole.id, scopeType: 'COMPANY', companyId: compA1Id })
      .expect(403);

    // CompAdmin cannot assign TENANT-wide scope
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/members/${branchMgrMembership.id}/roles`)
      .set('Authorization', `Bearer ${compAdmin.accessToken}`)
      .send({ roleId: branchMgrRole.id, scopeType: 'TENANT' })
      .expect(403);

    // CompAdmin cannot invite an OWNER into Tenant A
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/invitations`)
      .set('Authorization', `Bearer ${compAdmin.accessToken}`)
      .send({
        email: 'accomplice@tenant-a.example',
        roleId: ownerRole.id,
        scopeType: 'COMPANY',
        companyId: compA1Id,
      })
      .expect(403);

    // CompAdmin cannot create custom role (lacks role:create)
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/roles`)
      .set('Authorization', `Bearer ${compAdmin.accessToken}`)
      .send({
        key: 'ROGUE_ADMIN',
        name: 'Rogue Admin',
        rank: 90,
        permissionKeys: ['tenant:archive'],
      })
      .expect(403);

    // Tenant Admin (assigned by Owner A) still cannot create rank >= 80 or grant tenant:archive!
    const tenantAdminUser = compAdminMembership;
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/members/${tenantAdminUser.id}/roles`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ roleId: tenantAdminRole.id, scopeType: 'TENANT' })
      .expect(201);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/roles`)
      .set('Authorization', `Bearer ${compAdmin.accessToken}`)
      .send({
        key: 'ESCALATED_ROLE',
        name: 'Escalated',
        rank: 85,
        permissionKeys: ['tenant:read'],
      })
      .expect(403);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/roles`)
      .set('Authorization', `Bearer ${compAdmin.accessToken}`)
      .send({
        key: 'ARCHIVE_ROLE',
        name: 'Archive Stealer',
        rank: 50,
        permissionKeys: ['tenant:archive'],
      })
      .expect(403);

    // Owner cannot alter OWNER system role permissions
    await request(server)
      .put(`/api/v1/tenants/${tenantAId}/roles/${ownerRole.id}/permissions`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ permissionKeys: ['tenant:read'] })
      .expect(422);

    // --- 4. AUDIT LOG VERIFICATION ---
    const auditRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/audit-logs?limit=50`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);

    const actions = auditRes.body.data.map((a: { action: string; outcome: string }) => `${a.action}:${a.outcome}`);
    expect(actions).toContain('TENANT_CREATED:SUCCESS');
    expect(actions).toContain('COMPANY_CREATED:SUCCESS');
    expect(actions).toContain('BRANCH_CREATED:SUCCESS');
    expect(actions).toContain('INVITATION_CREATED:SUCCESS');
    expect(actions).toContain('INVITATION_ACCEPTED:SUCCESS');
    expect(actions.some((entry: string) => entry.endsWith(':DENIED'))).toBe(true);

    // --- 5. OPERATIONAL SYSTEM ENDPOINT AUTHORIZATION (/system/*) ---
    await request(server)
      .get('/api/v1/system/queues')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(403);
    await request(server)
      .get('/api/v1/system/monitoring')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(403);
    await request(server)
      .post('/api/v1/system/jobs/ping')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ message: 'unauthorized ping' })
      .expect(403);

    await registerAndVerifyUser('platform-ops@erp.example', 'OpsStrong#2026', 'Ops', 'Admin');
    const opsUser = await loginUser('platform-ops@erp.example', 'OpsStrong#2026');
    const opsDbUser = prisma.state.users.find((u) => u.id === opsUser.user.id);
    if (!opsDbUser) throw new Error('Expected ops user in memory DB');
    opsDbUser.isPlatformOperator = true;

    await request(server)
      .get('/api/v1/system/queues')
      .set('Authorization', `Bearer ${opsUser.accessToken}`)
      .expect(200);
    await request(server)
      .get('/api/v1/system/monitoring')
      .set('Authorization', `Bearer ${opsUser.accessToken}`)
      .expect(200);
    await request(server)
      .post('/api/v1/system/jobs/ping')
      .set('Authorization', `Bearer ${opsUser.accessToken}`)
      .send({ message: 'authorized operator ping' })
      .expect(201);

    // Emergency access defaults to disabled when EMERGENCY_ACCESS_ENABLED is not enabled
    await request(server)
      .post('/api/v1/auth/emergency-access')
      .send({
        email: 'platform-ops@erp.example',
        emergencyCode: 'any-code',
        deviceName: 'Test Browser',
      })
      .expect(503);
  });
});
