import test from 'node:test';
import assert from 'node:assert/strict';
import crypto, { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import request from 'supertest';
import bcrypt from 'bcryptjs';

import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { normalizeRole } from '../src/config/rbac.js';
import { UserRepository } from '../src/repositories/user-repository.js';
import { SupportRepository } from '../src/repositories/support-repository.js';
import { createPasswordResetMailer } from '../src/services/mail-service.js';
import { createAvatarStorage } from '../src/services/avatar-storage.js';
import { detectAvatarImage } from '../src/utils/avatar-image.js';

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
  authRateLimitMax: 20,
  authRateLimitWindowMs: 60_000,
  passwordResetTtlMinutes: 15,
  avatarMaxBytes: 1024 * 1024,
  smtp: null,
  cloudinary: null,
};

const readyPool = { query: async () => ({ rows: [{ '?column?': 1 }] }) };
const VALID_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
const VALID_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const VALID_WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0x00, 0x00, 0x00]), Buffer.from('WEBP'), Buffer.from('VP8 ')]);

function publicUser(row) {
  const {
    password_hash: _passwordHash,
    session_version: _sessionVersion,
    password_updated_at: _passwordUpdatedAt,
    last_login_at: _lastLoginAt,
    avatar_public_id: _avatarPublicId,
    ...rest
  } = row;
  return { ...rest, role: normalizeRole(rest.role) ?? rest.role };
}

class InMemoryPhase4Repo {
  constructor() {
    this.users = new Map();
    this.resetTokens = new Map();
    this.auditLogs = [];
  }

  seedUser({
    id = randomUUID(),
    email,
    passwordHash,
    full_name = 'Phase 4 User',
    role = 'CUSTOMER',
    status = 'ACTIVE',
    session_version = 1,
    avatar_url = null,
    avatar_public_id = null,
  }) {
    const now = new Date().toISOString();
    const user = {
      id,
      email: email.toLowerCase(),
      password_hash: passwordHash,
      full_name,
      phone: null,
      avatar_url,
      avatar_public_id,
      preferred_language: 'vi',
      role,
      status,
      session_version,
      password_updated_at: null,
      last_login_at: null,
      created_at: now,
      updated_at: now,
    };
    this.users.set(id, user);
    return user;
  }

  async findByEmail(email) {
    return [...this.users.values()].find((u) => u.email === email.toLowerCase()) ?? null;
  }

  async findPublicById(id) {
    const user = this.users.get(id);
    return user ? publicUser(user) : null;
  }

  async findAuthStateById(id) {
    const user = this.users.get(id);
    return user ? { id: user.id, role: user.role, status: user.status, session_version: user.session_version } : null;
  }

  async findCredentialsById(id) {
    return this.users.get(id) ?? null;
  }

  async touchLastLogin(id) {
    const user = this.users.get(id);
    if (user) user.last_login_at = new Date().toISOString();
  }

  async updateAvatar(id, { avatarUrl, avatarPublicId = null }, { actorId = id, requestId = null } = {}) {
    const user = this.users.get(id);
    if (!user) return null;
    const previousAvatarPublicId = user.avatar_public_id ?? null;
    user.avatar_url = avatarUrl;
    user.avatar_public_id = avatarPublicId;
    user.updated_at = new Date().toISOString();
    this.auditLogs.push({
      actor_id: actorId,
      action: avatarUrl ? 'USER_AVATAR_UPDATED' : 'USER_AVATAR_REMOVED',
      target_type: 'user',
      target_id: id,
      request_id: requestId,
    });
    return { user: publicUser(user), previousAvatarPublicId };
  }

  async createPasswordResetToken(userId, { tokenHash, expiresAt, requestedIp = null, requestId = null }) {
    for (const token of this.resetTokens.values()) {
      if (token.user_id === userId && !token.used_at) {
        token.used_at = new Date().toISOString();
      }
    }
    this.resetTokens.set(tokenHash, {
      id: randomUUID(),
      user_id: userId,
      token_hash: tokenHash,
      expires_at: expiresAt instanceof Date ? expiresAt.toISOString() : expiresAt,
      used_at: null,
      requested_ip: requestedIp,
      created_at: new Date().toISOString(),
    });
    this.auditLogs.push({
      actor_id: userId,
      action: 'PASSWORD_RESET_REQUESTED',
      target_type: 'user',
      target_id: userId,
      request_id: requestId,
    });
  }

  async resetPasswordWithToken(tokenHash, passwordHash, { requestId = null } = {}) {
    const record = this.resetTokens.get(tokenHash);
    if (!record || record.used_at || new Date(record.expires_at).getTime() <= Date.now()) {
      return { outcome: 'INVALID_RESET_TOKEN' };
    }
    const user = this.users.get(record.user_id);
    if (!user || user.status !== 'ACTIVE') {
      return { outcome: 'ACCOUNT_LOCKED' };
    }
    user.password_hash = passwordHash;
    user.password_updated_at = new Date().toISOString();
    user.session_version += 1;
    user.updated_at = new Date().toISOString();
    for (const token of this.resetTokens.values()) {
      if (token.user_id === user.id && !token.used_at) {
        token.used_at = new Date().toISOString();
      }
    }
    this.auditLogs.push({
      actor_id: user.id,
      action: 'PASSWORD_RESET_COMPLETED',
      target_type: 'user',
      target_id: user.id,
      request_id: requestId,
    });
    return { outcome: 'OK', user };
  }
}

class InMemorySupportCloseRepo {
  constructor(userRepo) {
    this.userRepo = userRepo;
    this.tickets = new Map();
    this.history = new Map();
  }

  seedTicket({ id = randomUUID(), ticket_code = 'SUP-CLOSE1', customer_id, status = 'RESOLVED' }) {
    const now = new Date().toISOString();
    const ticket = {
      id,
      ticket_code,
      customer_id,
      assigned_to: null,
      category: 'COMPLAINT',
      priority: 'HIGH',
      booking_code: null,
      subject: 'Cần xác nhận đóng ticket',
      description: 'Mô tả chi tiết ticket cần đóng bởi khách hàng.',
      status,
      resolution_note: 'Đã xử lý xong',
      resolved_at: now,
      closed_at: null,
      created_at: now,
      updated_at: now,
    };
    this.tickets.set(id, ticket);
    this.history.set(id, []);
    return ticket;
  }

  async getTicketDetail(ticketId) {
    const t = this.tickets.get(ticketId);
    if (!t) return null;
    const customer = this.userRepo.users.get(t.customer_id);
    return {
      ...t,
      customer_name: customer?.full_name ?? null,
      customer_email: customer?.email ?? null,
      messages: [],
      history: this.history.get(ticketId) ?? [],
    };
  }

  async updateStatus(ticketId, { actorId, status, note }) {
    const t = this.tickets.get(ticketId);
    if (!t) return { outcome: 'NOT_FOUND' };
    const fromStatus = t.status;
    t.status = status;
    t.closed_at = status === 'CLOSED' ? new Date().toISOString() : null;
    t.updated_at = new Date().toISOString();
    const hist = this.history.get(ticketId) ?? [];
    hist.push({
      id: randomUUID(),
      ticket_id: ticketId,
      actor_id: actorId,
      action: 'STATUS_CHANGED',
      from_status: fromStatus,
      to_status: status,
      note,
      created_at: t.updated_at,
    });
    return { outcome: 'OK', ticket: await this.getTicketDetail(ticketId) };
  }
}

test('K03/K05 optional adapters stay disabled cleanly when env credentials are absent', () => {
  const cfg = loadConfig({
    NODE_ENV: 'test',
    FRONTEND_ORIGIN: 'http://localhost:5173',
    IDENTITY_DATABASE_URL: 'postgres://localhost:5432/cloudstay',
    JWT_SECRET: 'a'.repeat(32),
    JWT_ISSUER: 'cloudstay',
    JWT_AUDIENCE: 'cloudstay-users',
    INTERNAL_SERVICE_KEY: 'b'.repeat(24),
  });
  assert.equal(cfg.smtp, null);
  assert.equal(cfg.cloudinary, null);
  assert.equal(createPasswordResetMailer(cfg).enabled, false);
  assert.equal(createAvatarStorage(cfg).enabled, false);
});

test('K03: unconfigured SMTP returns 503 EMAIL_SERVICE_NOT_CONFIGURED instead of pretending success', async () => {
  const repository = new InMemoryPhase4Repo();
  const app = createApp({ pool: readyPool, config: baseConfig, repository });

  const res = await request(app)
    .post('/api/v1/auth/forgot-password')
    .send({ email: 'missing@cloudstay.local' });

  assert.equal(res.status, 503);
  assert.equal(res.body.error.code, 'EMAIL_SERVICE_NOT_CONFIGURED');
  assert.equal(res.body.data, undefined);
});

test('K03: full secure forgot/reset password flow stores only SHA-256 hash, prevents enumeration, revokes old JWTs, enforces single-use & rate limit', async () => {
  const repository = new InMemoryPhase4Repo();
  const passwordHash = await bcrypt.hash('OldPassword123!', 4);
  const customer = repository.seedUser({ email: 'k03@cloudstay.local', passwordHash });

  const sentEmails = [];
  const mailAdapter = {
    enabled: true,
    async sendPasswordReset(payload) {
      sentEmails.push(payload);
    },
  };

  const limitedConfig = { ...baseConfig, authRateLimitEnabled: true, authRateLimitMax: 5 };
  const app = createApp({
    pool: readyPool,
    config: limitedConfig,
    repository,
    mailAdapter,
  });

  // Login with old password first
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'k03@cloudstay.local', password: 'OldPassword123!' });
  assert.equal(loginRes.status, 200);
  const oldJwt = loginRes.body.data.access_token;

  // Non-existent email returns exact same 200 shape without sending email
  const missingReq = await request(app)
    .post('/api/v1/auth/forgot-password')
    .send({ email: 'nobody@cloudstay.local' });
  assert.equal(missingReq.status, 200);
  assert.equal(missingReq.body.data.accepted, true);
  assert.equal(sentEmails.length, 0);

  // Existing email sends reset link once and stores ONLY SHA-256 hash
  const validReq = await request(app)
    .post('/api/v1/auth/forgot-password')
    .send({ email: 'k03@cloudstay.local' });
  assert.equal(validReq.status, 200);
  assert.equal(validReq.body.data.accepted, true);
  assert.equal(JSON.stringify(validReq.body).includes('token='), false);
  assert.equal(sentEmails.length, 1);

  const resetUrl = new URL(sentEmails[0].resetUrl);
  const rawToken = resetUrl.searchParams.get('token');
  assert.ok(rawToken && rawToken.length >= 32);

  const expectedHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  assert.equal(repository.resetTokens.has(rawToken), false);
  assert.equal(repository.resetTokens.has(expectedHash), true);

  // Rate limit triggers after 5 attempts on forgot-password; newest token supersedes prior token
  for (let i = 0; i < 4; i += 1) {
    const r = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'k03@cloudstay.local' });
    assert.equal(r.status, 200);
  }
  const rateLimitedRes = await request(app)
    .post('/api/v1/auth/forgot-password')
    .send({ email: 'k03@cloudstay.local' });
  assert.equal(rateLimitedRes.status, 429);
  assert.equal(rateLimitedRes.body.error.code, 'RATE_LIMITED');

  // Superseded token from 1st request is rejected cleanly
  const supersededRes = await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ token: rawToken, new_password: 'NewPassword456!' });
  assert.equal(supersededRes.status, 400);
  assert.equal(supersededRes.body.error.code, 'INVALID_RESET_TOKEN');

  const latestRawToken = new URL(sentEmails[sentEmails.length - 1].resetUrl).searchParams.get('token');
  assert.ok(latestRawToken && latestRawToken !== rawToken);

  // Complete password reset with latest valid token
  const resetRes = await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ token: latestRawToken, new_password: 'NewPassword456!' });
  assert.equal(resetRes.status, 200);
  assert.equal(resetRes.body.data.reset, true);
  assert.equal(resetRes.body.data.reauthentication_required, true);

  // Old JWT is immediately revoked on Identity Service
  const oldJwtMe = await request(app)
    .get('/api/v1/users/me')
    .set('Authorization', `Bearer ${oldJwt}`);
  assert.equal(oldJwtMe.status, 401);
  assert.equal(oldJwtMe.body.error.code, 'SESSION_REVOKED');

  // Single-use: reusing the same reset token fails cleanly
  const reuseRes = await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ token: latestRawToken, new_password: 'AnotherPassword789!' });
  assert.equal(reuseRes.status, 400);
  assert.equal(reuseRes.body.error.code, 'INVALID_RESET_TOKEN');

  // Expired token is rejected
  const expiredToken = crypto.randomBytes(32).toString('base64url');
  const expiredHash = crypto.createHash('sha256').update(expiredToken).digest('hex');
  repository.resetTokens.set(expiredHash, {
    id: randomUUID(),
    user_id: customer.id,
    token_hash: expiredHash,
    expires_at: new Date(Date.now() - 10_000).toISOString(),
    used_at: null,
  });
  const expiredRes = await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ token: expiredToken, new_password: 'AnotherPassword789!' });
  assert.equal(expiredRes.status, 400);
  assert.equal(expiredRes.body.error.code, 'INVALID_RESET_TOKEN');

  // New password logs in cleanly
  const newLoginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'k03@cloudstay.local', password: 'NewPassword456!' });
  assert.equal(newLoginRes.status, 200);
  assert.ok(newLoginRes.body.data.access_token);
});

test('K05: avatar validator rejects SVG & spoofed executables, enforces size limit & 503 when storage unconfigured, and works end-to-end when storage adapter is enabled', async () => {
  assert.equal(detectAvatarImage(VALID_JPEG)?.mime, 'image/jpeg');
  assert.equal(detectAvatarImage(VALID_PNG)?.mime, 'image/png');
  assert.equal(detectAvatarImage(VALID_WEBP)?.mime, 'image/webp');
  assert.equal(detectAvatarImage(Buffer.from('<svg onload="alert(1)"></svg>')), null);
  assert.equal(detectAvatarImage(Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00')), null);

  const repository = new InMemoryPhase4Repo();
  const passwordHash = await bcrypt.hash('AvatarPass123!', 4);
  const customer = repository.seedUser({ email: 'k05@cloudstay.local', passwordHash });

  // Unconfigured storage still validates image then cleanly returns 503
  const appNoStorage = createApp({ pool: readyPool, config: baseConfig, repository });
  const loginRes = await request(appNoStorage)
    .post('/api/v1/auth/login')
    .send({ email: 'k05@cloudstay.local', password: 'AvatarPass123!' });
  const token = loginRes.body.data.access_token;

  const svgRes = await request(appNoStorage)
    .post('/api/v1/users/me/avatar')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), {
      filename: 'evil.svg',
      contentType: 'image/svg+xml',
    });
  assert.equal(svgRes.status, 415);

  const spoofedExeRes = await request(appNoStorage)
    .post('/api/v1/users/me/avatar')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00'), {
      filename: 'fake.png',
      contentType: 'image/png',
    });
  assert.equal(spoofedExeRes.status, 415);
  assert.equal(spoofedExeRes.body.error.code, 'UNSUPPORTED_MEDIA_TYPE');

  const tooLargeRes = await request(appNoStorage)
    .post('/api/v1/users/me/avatar')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', Buffer.concat([VALID_PNG, Buffer.alloc(1024 * 1024 + 128)]), {
      filename: 'huge.png',
      contentType: 'image/png',
    });
  assert.equal(tooLargeRes.status, 413);
  assert.equal(tooLargeRes.body.error.code, 'FILE_TOO_LARGE');

  const noStorageValidRes = await request(appNoStorage)
    .post('/api/v1/users/me/avatar')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', VALID_PNG, { filename: 'avatar.png', contentType: 'image/png' });
  assert.equal(noStorageValidRes.status, 503);
  assert.equal(noStorageValidRes.body.error.code, 'STORAGE_NOT_CONFIGURED');

  // Enabled storage uploads, hides internal publicId, destroys prior asset on replace & delete
  const destroyed = [];
  let seq = 0;
  const mockStorage = {
    enabled: true,
    async uploadAvatar({ userId }) {
      seq += 1;
      return {
        url: `https://res.cloudinary.com/demo/image/upload/v1/cloudstay/avatars/${userId}/av-${seq}.png`,
        publicId: `cloudstay/avatars/${userId}/av-${seq}`,
      };
    },
    async destroyAvatar(publicId) {
      destroyed.push(publicId);
    },
  };

  const appWithStorage = createApp({
    pool: readyPool,
    config: baseConfig,
    repository,
    avatarStorage: mockStorage,
  });

  const firstUpload = await request(appWithStorage)
    .post('/api/v1/users/me/avatar')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', VALID_PNG, { filename: 'avatar1.png', contentType: 'image/png' });
  assert.equal(firstUpload.status, 200);
  assert.match(firstUpload.body.data.avatar_url, /av-1\.png/);
  assert.equal(firstUpload.body.data.avatar_public_id, undefined);

  const secondUpload = await request(appWithStorage)
    .post('/api/v1/users/me/avatar')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', VALID_JPEG, { filename: 'avatar2.jpg', contentType: 'image/jpeg' });
  assert.equal(secondUpload.status, 200);
  assert.match(secondUpload.body.data.avatar_url, /av-2\.png/);
  assert.deepEqual(destroyed, [`cloudstay/avatars/${customer.id}/av-1`]);

  const removeRes = await request(appWithStorage)
    .delete('/api/v1/users/me/avatar')
    .set('Authorization', `Bearer ${token}`);
  assert.equal(removeRes.status, 200);
  assert.equal(removeRes.body.data.avatar_url, null);
  assert.deepEqual(destroyed, [
    `cloudstay/avatars/${customer.id}/av-1`,
    `cloudstay/avatars/${customer.id}/av-2`,
  ]);
});

test('K13/K14 customer close endpoint enforces ownership and closed state', async () => {
  const repository = new InMemoryPhase4Repo();
  const passHash = await bcrypt.hash('CustomerPass123!', 4);
  const owner = repository.seedUser({ email: 'owner@cloudstay.local', passwordHash: passHash });
  const intruder = repository.seedUser({ email: 'other@cloudstay.local', passwordHash: passHash });

  const supportRepository = new InMemorySupportCloseRepo(repository);
  const ticket = supportRepository.seedTicket({ customer_id: owner.id, status: 'RESOLVED' });

  const app = createApp({ pool: readyPool, config: baseConfig, repository, supportRepository });

  const ownerLogin = await request(app).post('/api/v1/auth/login').send({ email: 'owner@cloudstay.local', password: 'CustomerPass123!' });
  const intruderLogin = await request(app).post('/api/v1/auth/login').send({ email: 'other@cloudstay.local', password: 'CustomerPass123!' });

  const forbiddenClose = await request(app)
    .post(`/api/v1/support/tickets/${ticket.id}/close`)
    .set('Authorization', `Bearer ${intruderLogin.body.data.access_token}`)
    .send({});
  assert.equal(forbiddenClose.status, 403);

  const okClose = await request(app)
    .post(`/api/v1/support/tickets/${ticket.id}/close`)
    .set('Authorization', `Bearer ${ownerLogin.body.data.access_token}`)
    .send({ note: 'Đã hài lòng với hướng xử lý' });
  assert.equal(okClose.status, 200);
  assert.equal(okClose.body.data.status, 'CLOSED');

  const alreadyClosed = await request(app)
    .post(`/api/v1/support/tickets/${ticket.id}/close`)
    .set('Authorization', `Bearer ${ownerLogin.body.data.access_token}`)
    .send({});
  assert.equal(alreadyClosed.status, 409);
  assert.equal(alreadyClosed.body.error.code, 'TICKET_CLOSED');
});

test('Migration 004 and UserRepository parameterize SQL cleanly', async () => {
  const migrationSql = await readFile(
    new URL('../db/migrations/004_password_reset_and_avatar.sql', import.meta.url),
    'utf8',
  );
  assert.match(migrationSql, /identity\.password_reset_tokens/i);
  assert.match(migrationSql, /token_hash\s+text\s+NOT\s+NULL\s+UNIQUE/i);
  assert.match(migrationSql, /avatar_public_id/i);

  const queries = [];
  const repo = new UserRepository({
    async connect() {
      return {
        async query(sql, params) {
          queries.push({ sql, params });
          if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
          if (sql.includes('RETURNING')) {
            return { rows: [{ id: 'u1', email: 'a@b.c', full_name: 'A', role: 'CUSTOMER', status: 'ACTIVE', preferred_language: 'vi', created_at: '', updated_at: '' }] };
          }
          return { rows: [] };
        },
        release() {},
      };
    },
    async query(sql, params) {
      queries.push({ sql, params });
      return { rows: [] };
    },
  });

  await repo.createPasswordResetToken(randomUUID(), {
    tokenHash: 'hash123',
    expiresAt: new Date(Date.now() + 60_000),
    requestedIp: '127.0.0.1',
  });
  const resetQuery = queries.find((q) => q.sql.includes('INSERT INTO identity.password_reset_tokens'));
  assert.ok(resetQuery && resetQuery.sql.includes('$1') && resetQuery.sql.includes('$2'));
  assert.equal(typeof SupportRepository, 'function');
});
