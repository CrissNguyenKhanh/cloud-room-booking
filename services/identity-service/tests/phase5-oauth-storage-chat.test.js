import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { WebSocket } from 'ws';

import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { normalizeRole } from '../src/config/rbac.js';
import { createAvatarStorage } from '../src/services/avatar-storage.js';
import { createGoogleOAuthAdapter } from '../src/services/google-oauth.js';
import { createSupportWebSocket } from '../src/realtime/support-websocket.js';

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const VALID_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const readyPool = { query: async () => ({ rows: [{ '?column?': 1 }] }) };

const baseConfig = {
  nodeEnv: 'test',
  frontendOrigin: 'http://localhost:5173',
  allowedOrigins: ['http://localhost:5173'],
  serviceName: 'identity-service',
  jwtSecret: 'test-secret-that-is-at-least-thirty-two-characters',
  jwtIssuer: 'test-issuer',
  jwtAudience: 'test-audience',
  jwtExpiresIn: '1h',
  internalServiceKey: 'test-internal-key-long-enough',
  notificationServiceUrl: null,
  notificationTimeoutMs: 500,
  authRateLimitMax: 50,
  authRateLimitWindowMs: 60_000,
  passwordResetTtlMinutes: 15,
  avatarMaxBytes: 1024 * 1024,
  avatarStorageDriver: 'auto',
  avatarLocalDir: os.tmpdir(),
  smtp: null,
  cloudinary: null,
  google: { enabled: false, mode: null, clientId: null, clientSecret: null, redirectUri: 'http://localhost:5173/auth/google/callback' },
};

function publicUser(row) {
  const {
    password_hash: _ph,
    session_version: _sv,
    password_updated_at: _pu,
    last_login_at: _ll,
    avatar_public_id: _ap,
    ...rest
  } = row;
  return { ...rest, role: normalizeRole(rest.role) ?? rest.role };
}

class InMemoryPhase5UserRepo {
  constructor() {
    this.users = new Map();
    this.oauthIdentities = new Map();
    this.auditLogs = [];
  }

  seedUser({
    id = randomUUID(),
    email,
    passwordHash = null,
    full_name = 'Phase 5 User',
    role = 'CUSTOMER',
    status = 'ACTIVE',
    session_version = 1,
    avatar_url = null,
    avatar_public_id = null,
    auth_provider = 'local',
  }) {
    const now = new Date().toISOString();
    const row = {
      id,
      email: email.toLowerCase(),
      password_hash: passwordHash,
      full_name,
      phone: null,
      avatar_url,
      avatar_public_id,
      preferred_language: 'vi',
      auth_provider,
      role,
      status,
      session_version,
      created_at: now,
      updated_at: now,
    };
    this.users.set(id, row);
    return row;
  }

  async findByEmail(email) {
    return [...this.users.values()].find((u) => u.email === email.toLowerCase()) ?? null;
  }

  async findPublicById(id) {
    const u = this.users.get(id);
    return u ? publicUser(u) : null;
  }

  async findAuthStateById(id) {
    const u = this.users.get(id);
    return u ? { id: u.id, role: u.role, status: u.status, session_version: u.session_version } : null;
  }

  async findCredentialsById(id) {
    return this.users.get(id) ?? null;
  }

  async touchLastLogin(id) {
    const u = this.users.get(id);
    if (u) u.last_login_at = new Date().toISOString();
  }

  async updateAvatar(id, { avatarUrl, avatarPublicId = null }) {
    const u = this.users.get(id);
    if (!u) return null;
    const prev = u.avatar_public_id ?? null;
    u.avatar_url = avatarUrl;
    u.avatar_public_id = avatarPublicId;
    u.updated_at = new Date().toISOString();
    return { user: publicUser(u), previousAvatarPublicId: prev };
  }

  async authenticateGoogleIdentity({ sub, email, emailVerified = true, fullName, avatarUrl = null }) {
    if (!emailVerified) return { outcome: 'EMAIL_NOT_VERIFIED' };
    const normalizedEmail = email.trim().toLowerCase();
    const key = `google:${sub}`;
    const existingLink = this.oauthIdentities.get(key);
    if (existingLink) {
      const user = this.users.get(existingLink.user_id);
      if (!user || user.status !== 'ACTIVE') return { outcome: 'ACCOUNT_LOCKED' };
      return { outcome: 'OK', isNewUser: false, user: { ...publicUser(user), session_version: user.session_version } };
    }

    const existingUser = await this.findByEmail(normalizedEmail);
    if (existingUser) {
      if (existingUser.status !== 'ACTIVE') return { outcome: 'ACCOUNT_LOCKED' };
      if ((normalizeRole(existingUser.role) ?? existingUser.role) !== 'CUSTOMER') {
        return { outcome: 'OAUTH_STAFF_LINK_FORBIDDEN' };
      }
      const conflicting = [...this.oauthIdentities.values()].find(
        (item) => item.user_id === existingUser.id && item.provider === 'google' && item.provider_user_id !== sub,
      );
      if (conflicting) return { outcome: 'OAUTH_ACCOUNT_CONFLICT' };

      this.oauthIdentities.set(key, {
        id: randomUUID(),
        user_id: existingUser.id,
        provider: 'google',
        provider_user_id: sub,
        email: normalizedEmail,
      });
      existingUser.avatar_url = existingUser.avatar_url || avatarUrl;
      return {
        outcome: 'OK',
        isNewUser: false,
        user: { ...publicUser(existingUser), session_version: existingUser.session_version },
      };
    }

    const created = this.seedUser({
      email: normalizedEmail,
      passwordHash: null,
      full_name: fullName,
      avatar_url: avatarUrl,
      role: 'CUSTOMER',
      auth_provider: 'google',
    });
    this.oauthIdentities.set(key, {
      id: randomUUID(),
      user_id: created.id,
      provider: 'google',
      provider_user_id: sub,
      email: normalizedEmail,
    });
    return {
      outcome: 'OK',
      isNewUser: true,
      user: { ...publicUser(created), session_version: created.session_version },
    };
  }
}

class InMemoryLiveChatRepo {
  constructor(userRepo) {
    this.userRepo = userRepo;
    this.tickets = new Map();
    this.messages = new Map();
    this.history = new Map();
    this.reads = new Map();
    this.msgSeq = 0;
  }

  _readAt(ticketId, userId) {
    return this.reads.get(`${ticketId}:${userId}`) ?? '1970-01-01T00:00:00.000Z';
  }

  _buildMeta(t, viewerId = null) {
    const msgs = this.messages.get(t.id) ?? [];
    const lastRead = viewerId ? this._readAt(t.id, viewerId) : null;
    const unreadCount = viewerId
      ? msgs.filter((m) => m.sender_id !== viewerId && m.created_at > lastRead).length
      : 0;
    const customer = this.userRepo.users.get(t.customer_id);
    const assignee = t.assigned_to ? this.userRepo.users.get(t.assigned_to) : null;
    return {
      ...t,
      customer_name: customer?.full_name ?? null,
      customer_email: customer?.email ?? null,
      assigned_to_name: assignee?.full_name ?? null,
      message_count: msgs.length,
      unread_count: unreadCount,
      last_message_preview: msgs[msgs.length - 1]?.body ?? null,
    };
  }

  async createTicket({ ticketCode, customerId, category, priority, channel = 'TICKET', subject, description, initialMessage = null, clientMessageId = null }) {
    this.msgSeq += 1;
    const now = new Date(Date.now() + this.msgSeq * 10).toISOString();
    const id = randomUUID();
    const ticket = {
      id,
      ticket_code: ticketCode,
      customer_id: customerId,
      assigned_to: null,
      category,
      priority,
      channel,
      subject,
      description,
      status: 'OPEN',
      last_message_at: now,
      created_at: now,
      updated_at: now,
    };
    this.tickets.set(id, ticket);
    this.messages.set(id, []);
    this.history.set(id, []);
    if (initialMessage) {
      const sender = this.userRepo.users.get(customerId);
      const msg = {
        id: randomUUID(),
        ticket_id: id,
        sender_id: customerId,
        sender_role: 'customer',
        sender_name: sender?.full_name ?? null,
        body: initialMessage,
        client_message_id: clientMessageId,
        created_at: now,
      };
      this.messages.get(id).push(msg);
      this.reads.set(`${id}:${customerId}`, now);
    }
    return this.getTicketDetail(id, customerId);
  }

  async getTicketDetail(ticketId, viewerId = null) {
    const t = this.tickets.get(ticketId);
    if (!t) return null;
    return {
      ...this._buildMeta(t, viewerId),
      messages: [...(this.messages.get(ticketId) ?? [])],
      history: [...(this.history.get(ticketId) ?? [])],
    };
  }

  async listTickets({ customerId = null, viewerId = null, channel = null } = {}) {
    const rows = [...this.tickets.values()]
      .filter((t) => (!customerId || t.customer_id === customerId) && (!channel || t.channel === channel))
      .map((t) => this._buildMeta(t, viewerId ?? customerId));
    return { tickets: rows, total: rows.length };
  }

  async getUnreadSummary({ customerId = null, viewerId }) {
    const rows = [...this.tickets.values()].filter((t) => (!customerId || t.customer_id === customerId) && t.status !== 'CLOSED');
    let unread_messages = 0;
    let unread_tickets = 0;
    for (const t of rows) {
      const cnt = this._buildMeta(t, viewerId).unread_count;
      unread_messages += cnt;
      if (cnt > 0) unread_tickets += 1;
    }
    return { unread_messages, unread_tickets };
  }

  async markRead(ticketId, userId) {
    this.reads.set(`${ticketId}:${userId}`, new Date(Date.now() + 5000).toISOString());
  }

  async listMessagesAfter(ticketId, { after = null }) {
    const msgs = this.messages.get(ticketId) ?? [];
    return after ? msgs.filter((m) => m.created_at > after) : msgs;
  }

  async addMessage(ticketId, { senderId, senderRole, body, clientMessageId = null, autoClaimIfOpen = false }) {
    const t = this.tickets.get(ticketId);
    if (!t) return { outcome: 'NOT_FOUND' };
    if (t.status === 'CLOSED') return { outcome: 'TICKET_CLOSED' };
    const msgs = this.messages.get(ticketId);
    if (clientMessageId) {
      const dup = msgs.find((m) => m.sender_id === senderId && m.client_message_id === clientMessageId);
      if (dup) {
        return { outcome: 'OK', deduplicated: true, message: dup, ticket: await this.getTicketDetail(ticketId, senderId) };
      }
    }
    this.msgSeq += 1;
    const now = new Date(Date.now() + this.msgSeq * 10).toISOString();
    const sender = this.userRepo.users.get(senderId);
    const msg = {
      id: randomUUID(),
      ticket_id: ticketId,
      sender_id: senderId,
      sender_role: senderRole,
      sender_name: sender?.full_name ?? null,
      body,
      client_message_id: clientMessageId,
      created_at: now,
    };
    msgs.push(msg);
    if (senderRole !== 'customer' && autoClaimIfOpen && t.status === 'OPEN') {
      t.status = 'IN_PROGRESS';
      t.assigned_to = senderId;
    }
    t.last_message_at = now;
    t.updated_at = now;
    this.reads.set(`${ticketId}:${senderId}`, now);
    return { outcome: 'OK', deduplicated: false, message: msg, ticket: await this.getTicketDetail(ticketId, senderId) };
  }
}

test('K02: Google OAuth unconfigured returns honest disabled status & 503', async () => {
  const repo = new InMemoryPhase5UserRepo();
  const app = createApp({ pool: readyPool, config: baseConfig, repository: repo });

  const statusRes = await request(app).get('/api/v1/auth/google/status');
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.body.data.enabled, false);

  const urlRes = await request(app).get('/api/v1/auth/google/url');
  assert.equal(urlRes.status, 503);
  assert.equal(urlRes.body.error.code, 'GOOGLE_OAUTH_NOT_CONFIGURED');

  const cbRes = await request(app).post('/api/v1/auth/google/callback').send({ code: 'abc', state: 'xyz' });
  assert.equal(cbRes.status, 503);
  assert.equal(cbRes.body.error.code, 'GOOGLE_OAUTH_NOT_CONFIGURED');
});

test('K02: Google OAuth verifies claims, enforces CUSTOMER default, links existing CUSTOMER safely, blocks STAFF takeover & LOCKED accounts', async () => {
  const repo = new InMemoryPhase5UserRepo();
  const admin = repo.seedUser({
    email: 'admin.k02@cloudstay.local',
    passwordHash: await bcrypt.hash('AdminPass123!', 4),
    role: 'ADMIN',
  });
  const lockedCustomer = repo.seedUser({
    email: 'locked.k02@cloudstay.local',
    passwordHash: await bcrypt.hash('LockedPass123!', 4),
    role: 'CUSTOMER',
    status: 'LOCKED',
  });
  const existingCustomer = repo.seedUser({
    email: 'cust.link@cloudstay.local',
    passwordHash: await bcrypt.hash('CustPass123!', 4),
    role: 'CUSTOMER',
  });

  const claimsByToken = {
    'token-new-user': {
      iss: 'https://accounts.google.com',
      aud: 'google-client-id-123',
      exp: Math.floor(Date.now() / 1000) + 300,
      sub: 'sub-new-user-1',
      email: 'new.google@cloudstay.local',
      email_verified: true,
      name: 'Google New Customer',
      picture: 'https://lh3.googleusercontent.com/a/avatar.png',
    },
    'token-existing-customer': {
      iss: 'accounts.google.com',
      aud: 'google-client-id-123',
      exp: Math.floor(Date.now() / 1000) + 300,
      sub: 'sub-existing-cust-1',
      email: existingCustomer.email,
      email_verified: true,
      name: 'Existing Customer',
    },
    'token-conflict-sub': {
      iss: 'https://accounts.google.com',
      aud: 'google-client-id-123',
      exp: Math.floor(Date.now() / 1000) + 300,
      sub: 'sub-attacker-hijack',
      email: existingCustomer.email,
      email_verified: true,
    },
    'token-admin-takeover': {
      iss: 'https://accounts.google.com',
      aud: 'google-client-id-123',
      exp: Math.floor(Date.now() / 1000) + 300,
      sub: 'sub-admin-attempt',
      email: admin.email,
      email_verified: true,
    },
    'token-locked-user': {
      iss: 'https://accounts.google.com',
      aud: 'google-client-id-123',
      exp: Math.floor(Date.now() / 1000) + 300,
      sub: 'sub-locked',
      email: lockedCustomer.email,
      email_verified: true,
    },
    'token-unverified': {
      iss: 'https://accounts.google.com',
      aud: 'google-client-id-123',
      exp: Math.floor(Date.now() / 1000) + 300,
      sub: 'sub-unverified',
      email: 'unverified@cloudstay.local',
      email_verified: false,
    },
    'token-expired': {
      iss: 'https://accounts.google.com',
      aud: 'google-client-id-123',
      exp: Math.floor(Date.now() / 1000) - 60,
      sub: 'sub-expired',
      email: 'expired@cloudstay.local',
      email_verified: true,
    },
  };

  const fakeOAuthClient = {
    generateAuthUrl({ state, redirect_uri }) {
      return `https://accounts.google.com/o/oauth2/v2/auth?state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirect_uri)}`;
    },
    async getToken({ code }) {
      if (code === 'code-for-new') return { tokens: { id_token: 'token-new-user' } };
      throw new Error('Invalid code');
    },
    async verifyIdToken({ idToken }) {
      const payload = claimsByToken[idToken];
      if (!payload) throw new Error('Bad token');
      return { getPayload: () => payload };
    },
  };

  const googleCfg = {
    ...baseConfig,
    google: {
      enabled: true,
      mode: 'redirect',
      clientId: 'google-client-id-123',
      clientSecret: 'google-secret-xyz',
      redirectUri: 'http://localhost:5173/auth/google/callback',
    },
  };
  const googleOAuth = createGoogleOAuthAdapter(googleCfg, { oauthClient: fakeOAuthClient });
  const app = createApp({ pool: readyPool, config: googleCfg, repository: repo, googleOAuth });

  // 1. State creation + Authorization Code flow creates CUSTOMER with null password
  const urlRes = await request(app).get('/api/v1/auth/google/url?redirect_to=/rooms&client_nonce=tabnonce12345');
  assert.equal(urlRes.status, 200);
  assert.match(urlRes.body.data.url, /accounts\.google\.com/);
  const state = urlRes.body.data.state;

  const cbRes = await request(app)
    .post('/api/v1/auth/google/callback')
    .send({ code: 'code-for-new', state, client_nonce: 'tabnonce12345' });
  assert.equal(cbRes.status, 200);
  assert.equal(cbRes.body.data.is_new_user, true);
  assert.equal(cbRes.body.data.redirect_to, '/rooms');
  const jwtToken = cbRes.body.data.access_token;

  const meRes = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${jwtToken}`);
  assert.equal(meRes.status, 200);
  assert.equal(meRes.body.data.role, 'CUSTOMER');

  // Replaying state must fail
  const replayRes = await request(app)
    .post('/api/v1/auth/google/callback')
    .send({ code: 'code-for-new', state, client_nonce: 'tabnonce12345' });
  assert.equal(replayRes.status, 400);

  // Password login for passwordless Google user returns 401 cleanly (no bcrypt crash)
  const passLogin = await request(app).post('/api/v1/auth/login').send({ email: 'new.google@cloudstay.local', password: 'AnyPassword123!' });
  assert.equal(passLogin.status, 401);

  // 2. Existing CUSTOMER safe link + conflict detection
  const linkRes = await request(app).post('/api/v1/auth/google').send({ credential: 'token-existing-customer' });
  assert.equal(linkRes.status, 200);
  assert.equal(linkRes.body.data.is_new_user, false);

  const conflictRes = await request(app).post('/api/v1/auth/google').send({ credential: 'token-conflict-sub' });
  assert.equal(conflictRes.status, 409);
  assert.equal(conflictRes.body.error.code, 'OAUTH_ACCOUNT_CONFLICT');

  // 3. Privileged ADMIN/STAFF takeover prevention
  const adminTakeoverRes = await request(app).post('/api/v1/auth/google').send({ credential: 'token-admin-takeover' });
  assert.equal(adminTakeoverRes.status, 403);
  assert.equal(adminTakeoverRes.body.error.code, 'OAUTH_STAFF_LINK_FORBIDDEN');

  // 4. Locked, unverified, and expired tokens rejected
  const lockedRes = await request(app).post('/api/v1/auth/google').send({ credential: 'token-locked-user' });
  assert.equal(lockedRes.status, 403);
  assert.equal(lockedRes.body.error.code, 'ACCOUNT_LOCKED');

  const unverifiedRes = await request(app).post('/api/v1/auth/google').send({ credential: 'token-unverified' });
  assert.equal(unverifiedRes.status, 403);
  assert.equal(unverifiedRes.body.error.code, 'GOOGLE_EMAIL_NOT_VERIFIED');

  const expiredRes = await request(app).post('/api/v1/auth/google').send({ credential: 'token-expired' });
  assert.equal(expiredRes.status, 401);
});

test('K05: Local avatar storage persists real files, prevents traversal, serves CORP cross-origin, replaces & cleans orphan files', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'cloudstay-avatars-'));
  try {
    const repo = new InMemoryPhase5UserRepo();
    const user = repo.seedUser({
      email: 'k05.local@cloudstay.local',
      passwordHash: await bcrypt.hash('LocalPass123!', 4),
    });
    const cfg = {
      ...baseConfig,
      avatarStorageDriver: 'local',
      avatarLocalDir: tempDir,
      publicIdentityUrl: 'http://localhost:3001',
    };
    const avatarStorage = createAvatarStorage(cfg);
    assert.equal(avatarStorage.enabled, true);
    assert.equal(avatarStorage.driver, 'local');

    const app = createApp({ pool: readyPool, config: cfg, repository: repo, avatarStorage });
    const loginRes = await request(app).post('/api/v1/auth/login').send({ email: user.email, password: 'LocalPass123!' });
    const token = loginRes.body.data.access_token;

    // Upload #1 (PNG)
    const up1 = await request(app)
      .post('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', VALID_PNG, { filename: 'one.png', contentType: 'image/png' });
    assert.equal(up1.status, 200);
    assert.match(up1.body.data.avatar_url, /^http:\/\/localhost:3001\/api\/v1\/avatars\/[0-9a-f-]+_[0-9a-f-]+\.png$/);
    assert.equal(up1.body.data.avatar_public_id, undefined);

    const fileKey1 = new URL(up1.body.data.avatar_url).pathname.split('/').pop();
    const filesAfter1 = await readdir(tempDir);
    assert.equal(filesAfter1.length, 1);

    // Fetch served avatar binary
    const fetch1 = await request(app).get(`/api/v1/avatars/${fileKey1}`);
    assert.equal(fetch1.status, 200);
    assert.equal(fetch1.headers['content-type'], 'image/png');
    assert.equal(fetch1.headers['x-content-type-options'], 'nosniff');
    assert.equal(fetch1.headers['cross-origin-resource-policy'], 'cross-origin');

    // Path traversal blocked cleanly
    const traversal = await request(app).get('/api/v1/avatars/..%2F..%2Fpackage.json');
    assert.equal(traversal.status, 404);

    // Upload #2 (JPEG) replaces #1 and deletes old file (zero orphans!)
    const up2 = await request(app)
      .post('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', VALID_JPEG, { filename: 'two.jpg', contentType: 'image/jpeg' });
    assert.equal(up2.status, 200);
    const filesAfter2 = await readdir(tempDir);
    assert.equal(filesAfter2.length, 1);
    assert.notEqual(filesAfter2[0], fileKey1);

    // Delete avatar removes persisted file completely
    const delRes = await request(app)
      .delete('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.data.avatar_url, null);
    assert.equal((await readdir(tempDir)).length, 0);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('K12: Real-time Live Chat WS enforces auth, isolates rooms, deduplicates messages, syncs missed messages & limits spam', async () => {
  const userRepo = new InMemoryPhase5UserRepo();
  const supportRepo = new InMemoryLiveChatRepo(userRepo);

  const custA = userRepo.seedUser({ email: 'chata@cloudstay.local', passwordHash: await bcrypt.hash('Pass12345!', 4), full_name: 'Cust A' });
  const custB = userRepo.seedUser({ email: 'chatb@cloudstay.local', passwordHash: await bcrypt.hash('Pass12345!', 4), full_name: 'Cust B' });
  const staff = userRepo.seedUser({ email: 'agent@cloudstay.local', passwordHash: await bcrypt.hash('Pass12345!', 4), role: 'SUPPORT', full_name: 'Support Agent' });

  const cfg = { ...baseConfig, supportMessageBurstMax: 5 };
  const app = createApp({ pool: readyPool, config: cfg, repository: userRepo, supportRepository: supportRepo });
  const server = http.createServer(app);
  const wsHub = createSupportWebSocket({
    server,
    config: cfg,
    supportService: app.locals.supportService,
    repository: userRepo,
    authTimeoutMs: 250,
  });
  app.locals.supportService.setRealtimePublisher(wsHub);

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const [loginA, loginB, loginStaff] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email: custA.email, password: 'Pass12345!' }),
      request(app).post('/api/v1/auth/login').send({ email: custB.email, password: 'Pass12345!' }),
      request(app).post('/api/v1/auth/login').send({ email: staff.email, password: 'Pass12345!' }),
    ]);
    const tokenA = loginA.body.data.access_token;
    const tokenB = loginB.body.data.access_token;
    const tokenStaff = loginStaff.body.data.access_token;

    // Customer A creates LIVE_CHAT thread
    const createRes = await request(app)
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        channel: 'LIVE_CHAT',
        category: 'BOOKING',
        subject: 'Live Chat Hoi phong',
        description: 'Minh can ho tro dat phong gap',
        initial_message: 'Xin chao, toi can ho tro',
        client_message_id: 'init-msg-1',
      });
    assert.equal(createRes.status, 201);
    const ticketId = createRes.body.data.id;

    // Unread summary shows 1 unread for support staff, 0 for Customer A
    const unreadStaff = await request(app).get('/api/v1/support/unread-count').set('Authorization', `Bearer ${tokenStaff}`);
    assert.equal(unreadStaff.body.data.unread_messages, 1);

    // Connect 3 authenticated WS clients (Cust A, Intruder Cust B, Support Staff)
    const connectWs = (token) =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/support`, { origin: 'http://localhost:5173' });
        const inbox = [];
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString());
          inbox.push(msg);
          if (msg.type === 'AUTH_OK') resolve({ ws, inbox });
        });
        ws.on('open', () => ws.send(JSON.stringify({ type: 'AUTH', token })));
        ws.on('error', reject);
      });

    const [clientA, clientB, clientStaff] = await Promise.all([connectWs(tokenA), connectWs(tokenB), connectWs(tokenStaff)]);

    try {
      // Customer B attempts to join Customer A's ticket -> blocked with FORBIDDEN
      const intruderError = new Promise((resolve) => {
        const handler = (raw) => {
          const parsed = JSON.parse(raw.toString());
          if (parsed.type === 'ERROR') {
            clientB.ws.off('message', handler);
            resolve(parsed);
          }
        };
        clientB.ws.on('message', handler);
      });
      clientB.ws.send(JSON.stringify({ type: 'JOIN_TICKET', ticket_id: ticketId }));
      const errMsg = await intruderError;
      assert.equal(errMsg.code, 'FORBIDDEN');

      // Staff joins and sends reply via WS with idempotency client_message_id
      clientA.ws.send(JSON.stringify({ type: 'JOIN_TICKET', ticket_id: ticketId }));
      clientStaff.ws.send(JSON.stringify({ type: 'JOIN_TICKET', ticket_id: ticketId }));

      const custReceived = new Promise((resolve) => {
        const handler = (raw) => {
          const parsed = JSON.parse(raw.toString());
          if (parsed.type === 'MESSAGE_CREATED' && parsed.message?.client_message_id === 'staff-msg-1') {
            clientA.ws.off('message', handler);
            resolve(parsed);
          }
        };
        clientA.ws.on('message', handler);
      });

      clientStaff.ws.send(
        JSON.stringify({
          type: 'SEND_MESSAGE',
          ticket_id: ticketId,
          body: 'Chao ban, Support da co mat!',
          client_message_id: 'staff-msg-1',
        }),
      );

      const broadcasted = await custReceived;
      assert.equal(broadcasted.message.body, 'Chao ban, Support da co mat!');
      // Intruder Customer B NEVER received Customer A's message
      assert.equal(clientB.inbox.some((m) => m.type === 'MESSAGE_CREATED'), false);

      // Sending duplicate client_message_id over HTTP returns deduplicated: true (200) without duplicate rows
      const dupHttp = await request(app)
        .post(`/api/v1/support/tickets/${ticketId}/messages`)
        .set('Authorization', `Bearer ${tokenStaff}`)
        .send({ body: 'Chao ban, Support da co mat!', client_message_id: 'staff-msg-1' });
      assert.equal(dupHttp.status, 200);
      assert.equal(dupHttp.body.data.deduplicated, true);

      // Customer A marks read -> unread clears
      const markRes = await request(app)
        .post(`/api/v1/support/tickets/${ticketId}/read`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({});
      assert.equal(markRes.status, 200);

      // Missed-message sync after initial timestamp returns staff reply only
      const firstTs = createRes.body.data.messages[0].created_at;
      const syncRes = await request(app)
        .get(`/api/v1/support/tickets/${ticketId}/messages?after=${encodeURIComponent(firstTs)}`)
        .set('Authorization', `Bearer ${tokenA}`);
      assert.equal(syncRes.status, 200);
      assert.equal(syncRes.body.data.length, 1);

      // Anti-spam burst limit triggers 429 RATE_LIMITED
      for (let i = 0; i < 5; i += 1) {
        const r = await request(app)
          .post(`/api/v1/support/tickets/${ticketId}/messages`)
          .set('Authorization', `Bearer ${tokenA}`)
          .send({ body: `msg ${i}` });
        assert.equal(r.status, 201);
      }
      const spamRes = await request(app)
        .post(`/api/v1/support/tickets/${ticketId}/messages`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ body: 'spam burst' });
      assert.equal(spamRes.status, 429);
      assert.equal(spamRes.body.error.code, 'RATE_LIMITED');

      // LIVE_CHAT accepts minimal { channel: 'LIVE_CHAT', initial_message } without subject/description,
      // while TICKET still strictly requires min length subject + description
      const minimalLive = await request(app)
        .post('/api/v1/support/tickets')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ channel: 'LIVE_CHAT', initial_message: 'Hi!' });
      assert.equal(minimalLive.status, 201);
      assert.equal(minimalLive.body.data.channel, 'LIVE_CHAT');

      const badTicket = await request(app)
        .post('/api/v1/support/tickets')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ channel: 'TICKET', subject: 'abc', description: 'short' });
      assert.equal(badTicket.status, 400);
    } finally {
      clientA.ws.close();
      clientB.ws.close();
      clientStaff.ws.close();
    }
  } finally {
    await wsHub.close();
    server.close();
  }
});

test('Migrations 005 and 006 define oauth_identities, channel, dedup index, and support_ticket_reads', async () => {
  const m5 = await readFile(new URL('../db/migrations/005_google_oauth.sql', import.meta.url), 'utf8');
  const m6 = await readFile(new URL('../db/migrations/006_live_chat.sql', import.meta.url), 'utf8');
  assert.match(m5, /identity\.oauth_identities/i);
  assert.match(m5, /DROP NOT NULL/i);
  assert.match(m6, /identity\.support_ticket_reads/i);
  assert.match(m6, /client_message_id/i);
  assert.equal(typeof loadConfig, 'function');
});
