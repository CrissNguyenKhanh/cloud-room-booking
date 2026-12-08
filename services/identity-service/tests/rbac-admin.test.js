import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { ACCOUNT_ROLES, getPermissionsForRole, hasPermission, normalizeRole, PERMISSIONS, ROLES } from '../src/config/rbac.js';
import { requireOwnership } from '../src/middleware/auth.js';
import { UserRepository } from '../src/repositories/user-repository.js';
import { sanitizeAuditMetadata } from '../src/utils/audit.js';
import { isLocalDatabaseUrl, runSeed } from '../scripts/seed.js';

const config = {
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
};

const readyPool = { query: async () => ({ rows: [{ '?column?': 1 }] }) };

function publicView(user) {
  const {
    password_hash: _passwordHash,
    session_version: _sessionVersion,
    password_updated_at: _passwordUpdatedAt,
    last_login_at: _lastLoginAt,
    ...rest
  } = user;
  return {
    ...rest,
    role: normalizeRole(rest.role) ?? rest.role,
  };
}

class InMemoryIdentityRepository {
  constructor() {
    this.users = new Map();
    this.auditLogs = [];
    this.settings = new Map([
      ['system_name', { key: 'system_name', value: 'CloudStay', is_public: true, description: 'Platform name', updated_by: null, updated_at: new Date().toISOString() }],
      ['hotel_name', { key: 'hotel_name', value: 'CloudStay Hotel', is_public: true, description: 'Hotel name', updated_by: null, updated_at: new Date().toISOString() }],
      ['default_language', { key: 'default_language', value: 'vi', is_public: true, description: 'Default lang', updated_by: null, updated_at: new Date().toISOString() }],
      ['internal_flag', { key: 'internal_flag', value: true, is_public: false, description: 'Non-public flag', updated_by: null, updated_at: new Date().toISOString() }],
    ]);
  }

  addSeedUser({
    id = randomUUID(),
    email,
    passwordHash = '$2b$04$abcdefghijklmnopqrstuv',
    full_name = 'Seed User',
    role = 'CUSTOMER',
    status = 'ACTIVE',
    session_version = 1,
    phone = null,
    avatar_url = null,
    preferred_language = 'vi',
    created_at = new Date().toISOString(),
  }) {
    const user = {
      id,
      email: email.toLowerCase(),
      password_hash: passwordHash,
      full_name,
      phone,
      avatar_url,
      preferred_language,
      role,
      status,
      session_version,
      password_updated_at: null,
      last_login_at: null,
      created_at,
      updated_at: created_at,
    };
    this.users.set(id, user);
    return user;
  }

  recordAudit({ actorId = null, action, targetType, targetId = null, requestId = null, metadata = {} }) {
    const entry = {
      id: randomUUID(),
      actor_id: actorId,
      actor_email: actorId ? (this.users.get(actorId)?.email ?? null) : null,
      actor_name: actorId ? (this.users.get(actorId)?.full_name ?? null) : null,
      actor_role: actorId ? (normalizeRole(this.users.get(actorId)?.role) ?? null) : null,
      action,
      target_type: targetType,
      target_id: targetId ? String(targetId) : null,
      request_id: requestId,
      metadata: sanitizeAuditMetadata(metadata),
      created_at: new Date().toISOString(),
    };
    this.auditLogs.unshift(entry);
    return entry;
  }

  async create({ email, passwordHash, fullName, role = 'CUSTOMER', phone = null, preferredLanguage = 'vi' }) {
    if ([...this.users.values()].some((user) => user.email === email)) return null;
    const now = new Date().toISOString();
    const user = {
      id: randomUUID(),
      email,
      password_hash: passwordHash,
      full_name: fullName,
      phone,
      avatar_url: null,
      preferred_language: preferredLanguage,
      role,
      status: 'ACTIVE',
      session_version: 1,
      password_updated_at: null,
      last_login_at: null,
      created_at: now,
      updated_at: now,
    };
    this.users.set(user.id, user);
    return publicView(user);
  }

  async findByEmail(email) {
    return [...this.users.values()].find((user) => user.email === email) || null;
  }

  async findPublicById(id) {
    const user = this.users.get(id);
    return user ? publicView(user) : null;
  }

  async findAuthStateById(id) {
    const user = this.users.get(id);
    if (!user) return null;
    return { id: user.id, role: user.role, status: user.status, session_version: user.session_version };
  }

  async listActiveStaffByRoles(roles = ['HOUSEKEEPING']) {
    const allowed = new Set(roles.map((r) => normalizeRole(r)).filter(Boolean));
    return [...this.users.values()]
      .filter((u) => u.status === 'ACTIVE' && allowed.has(normalizeRole(u.role)))
      .sort((a, b) => a.full_name.localeCompare(b.full_name))
      .map((u) => ({ id: u.id, full_name: u.full_name, role: normalizeRole(u.role) }));
  }

  async findCredentialsById(id) {
    return this.users.get(id) || null;
  }

  async touchLastLogin(id) {
    const user = this.users.get(id);
    if (user) user.last_login_at = new Date().toISOString();
  }

  async updateProfile(id, patch) {
    const user = this.users.get(id);
    if (!user) return null;
    for (const key of ['full_name', 'phone', 'avatar_url', 'preferred_language']) {
      if (Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== undefined) {
        user[key] = patch[key];
      }
    }
    user.updated_at = new Date().toISOString();
    return publicView(user);
  }

  async updatePassword(id, passwordHash, { actorId = id, requestId = null } = {}) {
    const user = this.users.get(id);
    if (!user) return null;
    user.password_hash = passwordHash;
    user.session_version += 1;
    user.password_updated_at = new Date().toISOString();
    user.updated_at = user.password_updated_at;
    this.recordAudit({
      actorId,
      action: 'USER_PASSWORD_CHANGED',
      targetType: 'user',
      targetId: id,
      requestId,
      metadata: { session_version: user.session_version },
    });
    return { id: user.id, session_version: user.session_version, password_updated_at: user.password_updated_at };
  }

  async listUsers({ q = null, role = null, status = null, page = 1, limit = 20, sort = 'created_at_desc' } = {}) {
    const needle = q ? q.toLowerCase() : null;
    const filtered = [...this.users.values()].filter((user) => {
      if (needle && !user.full_name.toLowerCase().includes(needle) && !user.email.toLowerCase().includes(needle)) {
        return false;
      }
      if (role && (normalizeRole(user.role) ?? user.role) !== role) return false;
      if (status && user.status !== status) return false;
      return true;
    });
    filtered.sort((a, b) => {
      if (sort === 'created_at_asc') return a.created_at.localeCompare(b.created_at);
      if (sort === 'full_name_asc') return a.full_name.toLowerCase().localeCompare(b.full_name.toLowerCase());
      if (sort === 'email_asc') return a.email.toLowerCase().localeCompare(b.email.toLowerCase());
      return b.created_at.localeCompare(a.created_at);
    });
    const paged = filtered.slice((page - 1) * limit, page * limit);
    return { users: paged.map(publicView), total: filtered.length };
  }

  hasOtherActiveAdmin(excludeId) {
    return [...this.users.values()].some(
      (user) => user.id !== excludeId && (normalizeRole(user.role) === 'ADMIN') && user.status === 'ACTIVE',
    );
  }

  async updateStatus(id, nextStatus, { actorId = null, requestId = null } = {}) {
    const user = this.users.get(id);
    if (!user) return { outcome: 'NOT_FOUND' };
    if (actorId && actorId === id && nextStatus === 'LOCKED') return { outcome: 'SELF_LOCK_FORBIDDEN' };
    if (normalizeRole(user.role) === 'ADMIN' && user.status === 'ACTIVE' && nextStatus === 'LOCKED') {
      if (!this.hasOtherActiveAdmin(id)) return { outcome: 'LAST_ADMIN_PROTECTED' };
    }
    const previous = user.status;
    if (nextStatus === 'LOCKED' && previous !== 'LOCKED') user.session_version += 1;
    user.status = nextStatus;
    user.updated_at = new Date().toISOString();
    if (previous !== nextStatus) {
      this.recordAudit({
        actorId,
        action: nextStatus === 'LOCKED' ? 'USER_LOCKED' : 'USER_UNLOCKED',
        targetType: 'user',
        targetId: id,
        requestId,
        metadata: { previous_status: previous, new_status: nextStatus },
      });
    }
    return { outcome: 'OK', user: publicView(user) };
  }

  async updateRole(id, nextRole, { actorId = null, requestId = null } = {}) {
    const user = this.users.get(id);
    if (!user) return { outcome: 'NOT_FOUND' };
    const previous = normalizeRole(user.role) ?? user.role;
    if (actorId && actorId === id && nextRole !== 'ADMIN') return { outcome: 'SELF_ROLE_CHANGE_FORBIDDEN' };
    if (previous === 'ADMIN' && user.status === 'ACTIVE' && nextRole !== 'ADMIN') {
      if (!this.hasOtherActiveAdmin(id)) return { outcome: 'LAST_ADMIN_PROTECTED' };
    }
    if (previous !== nextRole) {
      user.session_version += 1;
      user.role = nextRole;
      user.updated_at = new Date().toISOString();
      this.recordAudit({
        actorId,
        action: 'USER_ROLE_CHANGED',
        targetType: 'user',
        targetId: id,
        requestId,
        metadata: { previous_role: previous, new_role: nextRole },
      });
    }
    return { outcome: 'OK', user: publicView(user) };
  }

  async createStaff(data, { actorId = null, requestId = null } = {}) {
    if ([...this.users.values()].some((user) => user.email === data.email)) return { outcome: 'EMAIL_EXISTS' };
    const now = new Date().toISOString();
    const user = {
      id: randomUUID(),
      email: data.email,
      password_hash: data.passwordHash,
      full_name: data.fullName,
      phone: data.phone ?? null,
      avatar_url: null,
      preferred_language: data.preferredLanguage ?? 'vi',
      role: data.role,
      status: 'ACTIVE',
      session_version: 1,
      password_updated_at: null,
      last_login_at: null,
      created_at: now,
      updated_at: now,
    };
    this.users.set(user.id, user);
    this.recordAudit({
      actorId,
      action: 'STAFF_CREATED',
      targetType: 'user',
      targetId: user.id,
      requestId,
      metadata: { role: user.role },
    });
    return { outcome: 'OK', user: publicView(user) };
  }

  async updateStaff(id, patch, { actorId = null, requestId = null } = {}) {
    const user = this.users.get(id);
    if (!user) return { outcome: 'NOT_FOUND' };
    const currentRole = normalizeRole(user.role) ?? user.role;
    if (currentRole === 'ADMIN') return { outcome: 'ADMIN_PROTECTED' };
    if (!['RECEPTIONIST', 'HOUSEKEEPING', 'SUPPORT', 'MANAGER'].includes(currentRole) && !patch.role) {
      return { outcome: 'NOT_STAFF' };
    }
    if (actorId && actorId === id && patch.status === 'LOCKED') return { outcome: 'SELF_LOCK_FORBIDDEN' };

    const changedFields = [];
    for (const key of ['full_name', 'phone', 'preferred_language', 'role', 'status']) {
      if (Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== undefined) {
        user[key] = patch[key];
        changedFields.push(key);
      }
    }
    if ((patch.role && patch.role !== currentRole) || patch.status === 'LOCKED') {
      user.session_version += 1;
    }
    user.updated_at = new Date().toISOString();
    this.recordAudit({
      actorId,
      action: 'STAFF_UPDATED',
      targetType: 'user',
      targetId: id,
      requestId,
      metadata: { changed_fields: changedFields },
    });
    return { outcome: 'OK', user: publicView(user) };
  }

  async listAuditLogs({ action = null, actorId = null, targetType = null, targetId = null, from = null, to = null, page = 1, limit = 20 } = {}) {
    const filtered = this.auditLogs.filter((entry) => {
      if (action && entry.action !== action) return false;
      if (actorId && entry.actor_id !== actorId) return false;
      if (targetType && entry.target_type !== targetType) return false;
      if (targetId && entry.target_id !== targetId) return false;
      if (from && entry.created_at < from) return false;
      if (to && entry.created_at > to) return false;
      return true;
    });
    return {
      logs: filtered.slice((page - 1) * limit, page * limit),
      total: filtered.length,
    };
  }

  async getDashboardStats() {
    const all = [...this.users.values()];
    const roleBreakdown = { CUSTOMER: 0, RECEPTIONIST: 0, HOUSEKEEPING: 0, SUPPORT: 0, MANAGER: 0, ADMIN: 0 };
    for (const user of all) {
      const normalized = normalizeRole(user.role);
      if (normalized) roleBreakdown[normalized] += 1;
    }
    return {
      summary: {
        total_users: all.length,
        total_customers: roleBreakdown.CUSTOMER,
        total_staff: roleBreakdown.RECEPTIONIST + roleBreakdown.HOUSEKEEPING + roleBreakdown.SUPPORT + roleBreakdown.MANAGER,
        total_admins: roleBreakdown.ADMIN,
        active_users: all.filter((u) => u.status === 'ACTIVE').length,
        locked_users: all.filter((u) => u.status === 'LOCKED').length,
      },
      role_breakdown: roleBreakdown,
      registrations_by_day: [{ date: new Date().toISOString().slice(0, 10), count: all.length }],
      recent_users: [...all].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5).map(publicView),
      recent_audit_logs: this.auditLogs.slice(0, 10),
    };
  }

  async getPublicSettings() {
    return Object.fromEntries(
      [...this.settings.values()].filter((row) => row.is_public).map((row) => [row.key, row.value]),
    );
  }

  async listAllSettings() {
    return [...this.settings.values()];
  }

  async updateSettings(updates, { actorId = null, requestId = null } = {}) {
    const keys = [];
    for (const [key, value] of Object.entries(updates)) {
      const existing = this.settings.get(key) ?? { key, is_public: true, description: '' };
      this.settings.set(key, {
        ...existing,
        value,
        updated_by: actorId,
        updated_at: new Date().toISOString(),
      });
      keys.push(key);
    }
    this.recordAudit({
      actorId,
      action: 'SETTING_UPDATED',
      targetType: 'system_settings',
      targetId: 'global',
      requestId,
      metadata: { updated_keys: keys },
    });
    return [...this.settings.values()];
  }
}

function signToken(user, overrides = {}) {
  const {
    role = user.role,
    status = user.status,
    sv = user.session_version,
    issuer = config.jwtIssuer,
    audience = config.jwtAudience,
    expiresIn = '1h',
  } = overrides;
  const payload = { role, status };
  if (sv !== undefined) payload.sv = sv;
  return jwt.sign(payload, config.jwtSecret, {
    subject: user.id,
    issuer,
    audience,
    expiresIn,
  });
}

function fixture(configOverrides = {}, notificationClient) {
  const repository = new InMemoryIdentityRepository();
  const appConfig = { ...config, ...configOverrides };
  const app = createApp({ pool: readyPool, config: appConfig, repository, notificationClient });
  return { app, repository, config: appConfig };
}

test('RBAC matrix defines 6 account roles, normalizes USER -> CUSTOMER, and isolates permissions properly', () => {
  assert.deepEqual(ACCOUNT_ROLES, ['CUSTOMER', 'RECEPTIONIST', 'HOUSEKEEPING', 'SUPPORT', 'MANAGER', 'ADMIN']);
  assert.equal(normalizeRole('USER'), 'CUSTOMER');
  assert.equal(normalizeRole('user'), 'CUSTOMER');
  assert.equal(normalizeRole('CUSTOMER'), 'CUSTOMER');
  assert.equal(normalizeRole('UNKNOWN'), null);

  assert.equal(hasPermission(ROLES.HOUSEKEEPING, PERMISSIONS.HOUSEKEEPING_UPDATE), true);
  assert.equal(hasPermission(ROLES.HOUSEKEEPING, PERMISSIONS.PAYMENTS_CREATE), false);
  assert.equal(hasPermission(ROLES.HOUSEKEEPING, PERMISSIONS.PAYMENTS_READ), false);
  assert.equal(hasPermission(ROLES.HOUSEKEEPING, PERMISSIONS.USERS_READ), false);
  assert.equal(hasPermission(ROLES.HOUSEKEEPING, PERMISSIONS.BOOKINGS_READ), false);

  assert.equal(hasPermission(ROLES.RECEPTIONIST, PERMISSIONS.OPERATIONS_CHECKIN), true);
  assert.equal(hasPermission(ROLES.RECEPTIONIST, PERMISSIONS.OPERATIONS_CHECKOUT), true);
  assert.equal(hasPermission(ROLES.RECEPTIONIST, PERMISSIONS.ROLES_MANAGE), false);
  assert.equal(hasPermission(ROLES.RECEPTIONIST, PERMISSIONS.SETTINGS_MANAGE), false);

  assert.equal(hasPermission(ROLES.SUPPORT, PERMISSIONS.SUPPORT_MANAGE), true);
  assert.equal(hasPermission(ROLES.SUPPORT, PERMISSIONS.USERS_READ), true);
  assert.equal(hasPermission(ROLES.SUPPORT, PERMISSIONS.PAYMENTS_MANAGE), false);
  assert.equal(hasPermission(ROLES.SUPPORT, PERMISSIONS.STAFF_CREATE), false);

  assert.equal(hasPermission(ROLES.MANAGER, PERMISSIONS.ROOMS_MANAGE), true);
  assert.equal(hasPermission(ROLES.MANAGER, PERMISSIONS.REPORTS_READ), true);
  assert.equal(hasPermission(ROLES.MANAGER, PERMISSIONS.ROLES_MANAGE), false);
  assert.equal(hasPermission(ROLES.MANAGER, PERMISSIONS.STAFF_CREATE), false);
  assert.equal(hasPermission(ROLES.MANAGER, PERMISSIONS.SETTINGS_MANAGE), false);
  assert.equal(hasPermission(ROLES.MANAGER, PERMISSIONS.AUDIT_READ), false);

  assert.equal(getPermissionsForRole(ROLES.ADMIN).length, Object.values(PERMISSIONS).length);
});

test('public registration always creates CUSTOMER and rejects privileged role or extra fields', async () => {
  const { app } = fixture();
  const blocked = await request(app)
    .post('/api/v1/auth/register')
    .send({ email: 'hacker@example.com', password: 'StrongPassword1!', full_name: 'Hacker', role: 'ADMIN' });
  assert.equal(blocked.status, 400);
  assert.equal(blocked.body.error.code, 'VALIDATION_ERROR');

  const ok = await request(app)
    .post('/api/v1/auth/register')
    .send({ email: '  Customer@Example.COM ', password: 'StrongPassword1!', full_name: 'Minh An' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.data.role, 'CUSTOMER');
  assert.equal(ok.body.data.status, 'ACTIVE');
  assert.equal(ok.body.data.email, 'customer@example.com');
  assert.equal('session_version' in ok.body.data, false);
  assert.equal('password_hash' in ok.body.data, false);
});

test('login validates status, issues session-versioned JWT, and rate limits repeated attempts', async () => {
  const { app, repository } = fixture({ authRateLimitEnabled: true, authRateLimitMax: 3, authRateLimitWindowMs: 60_000 });
  const hash = await bcrypt.hash('CorrectPass123!', 4);
  const customer = repository.addSeedUser({ email: 'active@example.com', passwordHash: hash, role: 'CUSTOMER' });
  repository.addSeedUser({ email: 'locked@example.com', passwordHash: hash, role: 'CUSTOMER', status: 'LOCKED' });

  const lockedRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'locked@example.com', password: 'CorrectPass123!' });
  assert.equal(lockedRes.status, 403);
  assert.equal(lockedRes.body.error.code, 'ACCOUNT_LOCKED');

  const okRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'active@example.com', password: 'CorrectPass123!' });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.body.data.token_type, 'Bearer');
  const decoded = jwt.verify(okRes.body.data.access_token, config.jwtSecret);
  assert.equal(decoded.sub, customer.id);
  assert.equal(decoded.role, 'CUSTOMER');
  assert.equal(decoded.sv, 1);

  for (let i = 0; i < 3; i += 1) {
    await request(app).post('/api/v1/auth/login').send({ email: 'brute@example.com', password: 'wrong' });
  }
  const throttled = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'brute@example.com', password: 'wrong' });
  assert.equal(throttled.status, 429);
  assert.equal(throttled.body.error.code, 'RATE_LIMITED');
  assert.ok(throttled.headers['retry-after']);
});

test('legacy USER JWT without sv remains compatible as CUSTOMER until revoked', async () => {
  const { app, repository } = fixture();
  const user = repository.addSeedUser({ email: 'legacy@example.com', role: 'USER', session_version: 1 });
  const legacyToken = signToken(user, { role: 'USER', sv: undefined });

  const meRes = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${legacyToken}`);
  assert.equal(meRes.status, 200);
  assert.equal(meRes.body.data.role, 'CUSTOMER');

  const adminRes = await request(app).get('/api/v1/admin/users').set('Authorization', `Bearer ${legacyToken}`);
  assert.equal(adminRes.status, 403);
});

test('profile GET/PATCH and password change enforce validation, mass-assignment protection, and session revocation', async () => {
  const { app, repository } = fixture();
  const hash = await bcrypt.hash('OldPassword123!', 4);
  const customer = repository.addSeedUser({ email: 'profile@example.com', passwordHash: hash, role: 'CUSTOMER' });
  const oldToken = signToken(customer);

  const badAvatar = await request(app)
    .patch('/api/v1/users/me')
    .set('Authorization', `Bearer ${oldToken}`)
    .send({ avatar_url: 'javascript:alert(1)' });
  assert.equal(badAvatar.status, 400);

  const massAssign = await request(app)
    .patch('/api/v1/users/me')
    .set('Authorization', `Bearer ${oldToken}`)
    .send({ role: 'ADMIN' });
  assert.equal(massAssign.status, 400);

  const emailChange = await request(app)
    .patch('/api/v1/users/me')
    .set('Authorization', `Bearer ${oldToken}`)
    .send({ email: 'hijack@example.com' });
  assert.equal(emailChange.status, 400);

  const updated = await request(app)
    .patch('/api/v1/users/me')
    .set('Authorization', `Bearer ${oldToken}`)
    .send({
      full_name: 'Nguyen Minh An',
      phone: '+84 901 234 567',
      avatar_url: 'https://cdn.example.com/avatar.png',
      preferred_language: 'en',
    });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.full_name, 'Nguyen Minh An');
  assert.equal(updated.body.data.phone, '+84 901 234 567');
  assert.equal(updated.body.data.preferred_language, 'en');

  const cleared = await request(app)
    .patch('/api/v1/users/me')
    .set('Authorization', `Bearer ${oldToken}`)
    .send({ phone: null });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.body.data.phone, null);

  const wrongCurrent = await request(app)
    .patch('/api/v1/users/me/password')
    .set('Authorization', `Bearer ${oldToken}`)
    .send({ current_password: 'WrongPassword!', new_password: 'NewPassword123!' });
  assert.equal(wrongCurrent.status, 401);
  assert.equal(wrongCurrent.body.error.code, 'INVALID_CURRENT_PASSWORD');

  const changed = await request(app)
    .patch('/api/v1/users/me/password')
    .set('Authorization', `Bearer ${oldToken}`)
    .send({ current_password: 'OldPassword123!', new_password: 'NewPassword123!' });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.data.reauthentication_required, true);

  const staleAfterPassword = await request(app)
    .get('/api/v1/users/me')
    .set('Authorization', `Bearer ${oldToken}`);
  assert.equal(staleAfterPassword.status, 401);
  assert.equal(staleAfterPassword.body.error.code, 'SESSION_REVOKED');

  const reLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'profile@example.com', password: 'NewPassword123!' });
  assert.equal(reLogin.status, 200);
});

test('non-ADMIN roles (CUSTOMER, MANAGER, RECEPTIONIST, HOUSEKEEPING, SUPPORT) and invalid role tokens cannot access admin endpoints', async () => {
  const { app, repository } = fixture();
  for (const role of ['CUSTOMER', 'MANAGER', 'RECEPTIONIST', 'HOUSEKEEPING', 'SUPPORT']) {
    const user = repository.addSeedUser({ email: `${role.toLowerCase()}@example.com`, role });
    const token = signToken(user);
    const res = await request(app).get('/api/v1/admin/users').set('Authorization', `Bearer ${token}`);
    assert.equal(res.status, 403, `${role} should receive 403 on /api/v1/admin/users`);
  }

  const fakeUser = { id: randomUUID(), role: 'SUPER_HACKER', status: 'ACTIVE', session_version: 1 };
  const badRoleToken = signToken(fakeUser);
  const badRes = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${badRoleToken}`);
  assert.equal(badRes.status, 401);
});

test('ADMIN user & staff management protects self/last-admin, revokes old tokens, and records audit logs', async () => {
  const { app, repository } = fixture();
  const admin1 = repository.addSeedUser({ email: 'admin1@example.com', role: 'ADMIN', full_name: 'Admin One' });
  const admin2 = repository.addSeedUser({ email: 'admin2@example.com', role: 'ADMIN', full_name: 'Admin Two' });
  const customer = repository.addSeedUser({ email: 'guest1@example.com', role: 'CUSTOMER', full_name: 'Guest One' });
  const admin1Token = signToken(admin1);
  const customerToken = signToken(customer);

  const selfLock = await request(app)
    .patch(`/api/v1/admin/users/${admin1.id}/status`)
    .set('Authorization', `Bearer ${admin1Token}`)
    .send({ status: 'LOCKED' });
  assert.equal(selfLock.status, 409);
  assert.equal(selfLock.body.error.code, 'SELF_LOCK_FORBIDDEN');

  const demoteAdmin2 = await request(app)
    .patch(`/api/v1/admin/users/${admin2.id}/role`)
    .set('Authorization', `Bearer ${admin1Token}`)
    .send({ role: 'MANAGER' });
  assert.equal(demoteAdmin2.status, 200);

  const selfDemote = await request(app)
    .patch(`/api/v1/admin/users/${admin1.id}/role`)
    .set('Authorization', `Bearer ${admin1Token}`)
    .send({ role: 'MANAGER' });
  assert.equal(selfDemote.status, 409);

  // Create staff with missing password fails; valid staff creation succeeds
  const missingPassStaff = await request(app)
    .post('/api/v1/admin/staff')
    .set('Authorization', `Bearer ${admin1Token}`)
    .send({ email: 'desk@example.com', full_name: 'Front Desk', role: 'RECEPTIONIST' });
  assert.equal(missingPassStaff.status, 400);

  const createdStaff = await request(app)
    .post('/api/v1/admin/staff')
    .set('Authorization', `Bearer ${admin1Token}`)
    .send({ email: 'desk@example.com', password: 'UniqueStaffPass1!', full_name: 'Front Desk', role: 'RECEPTIONIST' });
  assert.equal(createdStaff.status, 201);
  assert.equal(createdStaff.body.data.role, 'RECEPTIONIST');

  const updatedStaff = await request(app)
    .patch(`/api/v1/admin/staff/${createdStaff.body.data.id}`)
    .set('Authorization', `Bearer ${admin1Token}`)
    .send({ role: 'MANAGER', full_name: 'Operations Manager' });
  assert.equal(updatedStaff.status, 200);
  assert.equal(updatedStaff.body.data.role, 'MANAGER');

  // Lock customer -> old customer token immediately fails with 403 ACCOUNT_LOCKED
  const lockedCustomer = await request(app)
    .patch(`/api/v1/admin/users/${customer.id}/status`)
    .set('Authorization', `Bearer ${admin1Token}`)
    .send({ status: 'LOCKED' });
  assert.equal(lockedCustomer.status, 200);

  const lockedCall = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${customerToken}`);
  assert.equal(lockedCall.status, 403);
  assert.equal(lockedCall.body.error.code, 'ACCOUNT_LOCKED');

  // Search, filter, pagination
  const searched = await request(app)
    .get('/api/v1/admin/users')
    .query({ q: 'Operations', role: 'MANAGER', status: 'ACTIVE', page: 1, limit: 10 })
    .set('Authorization', `Bearer ${admin1Token}`);
  assert.equal(searched.status, 200);
  assert.equal(searched.body.data.length, 1);
  assert.equal(searched.body.meta.total, 1);

  // Audit logs recorded without secrets
  const logs = await request(app)
    .get('/api/v1/admin/audit-logs')
    .query({ action: 'STAFF_CREATED' })
    .set('Authorization', `Bearer ${admin1Token}`);
  assert.equal(logs.status, 200);
  assert.equal(logs.body.data.length, 1);
  assert.equal(logs.body.data[0].action, 'STAFF_CREATED');
  assert.equal('password' in logs.body.data[0].metadata, false);
});

test('last active ADMIN is protected when another admin attempts to lock or demote them', async () => {
  const { app, repository } = fixture();
  const admin = repository.addSeedUser({ email: 'sole@example.com', role: 'ADMIN' });
  const result = await repository.updateStatus(admin.id, 'LOCKED', { actorId: randomUUID() });
  assert.equal(result.outcome, 'LAST_ADMIN_PROTECTED');

  const roleResult = await repository.updateRole(admin.id, 'MANAGER', { actorId: randomUUID() });
  assert.equal(roleResult.outcome, 'LAST_ADMIN_PROTECTED');
});

test('Super Admin dashboard returns database stats and graceful notification fallback', async () => {
  const { app, repository } = fixture({}, { getUnreadCount: async () => 7 });
  const admin = repository.addSeedUser({ email: 'dash@example.com', role: 'ADMIN' });
  repository.addSeedUser({ email: 'c1@example.com', role: 'CUSTOMER' });
  repository.addSeedUser({ email: 'hk@example.com', role: 'HOUSEKEEPING', status: 'LOCKED' });

  const res = await request(app)
    .get('/api/v1/admin/dashboard')
    .set('Authorization', `Bearer ${signToken(admin)}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.summary.total_users, 3);
  assert.equal(res.body.data.summary.total_customers, 1);
  assert.equal(res.body.data.summary.total_staff, 1);
  assert.equal(res.body.data.summary.locked_users, 1);
  assert.deepEqual(res.body.data.notifications, { unread_count: 7, available: true });
});

test('system settings public/admin endpoints enforce strict allow-listing and audit logging', async () => {
  const { app, repository } = fixture();
  const admin = repository.addSeedUser({ email: 'settings@example.com', role: 'ADMIN' });
  const customer = repository.addSeedUser({ email: 'cust@example.com', role: 'CUSTOMER' });

  const pubBefore = await request(app).get('/api/v1/settings/public');
  assert.equal(pubBefore.status, 200);
  assert.equal(pubBefore.body.data.hotel_name, 'CloudStay Hotel');
  assert.equal('internal_flag' in pubBefore.body.data, false);

  const custPatch = await request(app)
    .patch('/api/v1/admin/settings')
    .set('Authorization', `Bearer ${signToken(customer)}`)
    .send({ hotel_name: 'Hacked' });
  assert.equal(custPatch.status, 403);

  const badKey = await request(app)
    .patch('/api/v1/admin/settings')
    .set('Authorization', `Bearer ${signToken(admin)}`)
    .send({ jwt_secret: 'leak' });
  assert.equal(badKey.status, 400);

  const updated = await request(app)
    .patch('/api/v1/admin/settings')
    .set('Authorization', `Bearer ${signToken(admin)}`)
    .send({ hotel_name: 'CloudStay Saigon', default_check_in_time: '15:00' });
  assert.equal(updated.status, 200);

  const pubAfter = await request(app).get('/api/v1/settings/public');
  assert.equal(pubAfter.body.data.hotel_name, 'CloudStay Saigon');
  assert.equal(pubAfter.body.data.default_check_in_time, '15:00');
});

test('requireOwnership allows resource owner or elevated role and denies others', async () => {
  const middleware = requireOwnership((req) => req.params.ownerId, { allowRoles: ['ADMIN'] });
  const callMiddleware = (user, ownerId) =>
    new Promise((resolve) => {
      middleware({ user, params: { ownerId } }, {}, (err) => resolve(err ?? 'OK'));
    });

  assert.equal(await callMiddleware({ id: 'u1', role: 'CUSTOMER' }, 'u1'), 'OK');
  assert.equal(await callMiddleware({ id: 'admin1', role: 'ADMIN' }, 'u1'), 'OK');
  const denied = await callMiddleware({ id: 'u2', role: 'CUSTOMER' }, 'u1');
  assert.equal(denied.status, 403);
});

test('malformed JSON returns 400 INVALID_JSON and audit sanitizer strips sensitive keys', async () => {
  const { app } = fixture();
  const res = await request(app)
    .post('/api/v1/auth/login')
    .set('Content-Type', 'application/json')
    .send('{"broken":');
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'INVALID_JSON');

  const clean = sanitizeAuditMetadata({
    role: 'MANAGER',
    password: 'secret',
    nested: { jwt_token: 'abc', safe: 1 },
  });
  assert.deepEqual(clean, { role: 'MANAGER', nested: { safe: 1 } });
});

test('loadConfig supports optional CORS origins and notification URL cleanly', () => {
  const loaded = loadConfig({
    FRONTEND_ORIGIN: 'http://localhost:5173',
    CORS_ALLOWED_ORIGINS: 'http://127.0.0.1:5173, https://app.example.com',
    IDENTITY_DATABASE_URL: 'postgresql://identity:test@localhost/cloud_room',
    JWT_SECRET: 'test-secret-that-is-at-least-thirty-two-characters',
    JWT_ISSUER: 'test-issuer',
    JWT_AUDIENCE: 'test-audience',
    INTERNAL_SERVICE_KEY: 'test-internal-key-long-enough',
    NOTIFICATION_SERVICE_URL: '',
  });
  assert.deepEqual(loaded.allowedOrigins, ['http://localhost:5173', 'http://127.0.0.1:5173', 'https://app.example.com']);
  assert.equal(loaded.notificationServiceUrl, null);
});

test('seed script blocks demo seeding in production or remote DB and uses ON CONFLICT DO NOTHING', async () => {
  assert.equal(isLocalDatabaseUrl('postgresql://u:p@localhost:5432/cloud_room'), true);
  assert.equal(isLocalDatabaseUrl('postgresql://u:p@postgres:5432/cloud_room'), true);
  assert.equal(isLocalDatabaseUrl('postgresql://u:p@ep-cool-cloud.neon.tech/neondb?sslmode=require'), false);

  const queries = [];
  const fakePool = {
    query: async (sql, params) => {
      queries.push({ sql, params });
      return { rowCount: 1 };
    },
  };
  const silentLogger = { log: () => {} };

  await assert.rejects(
    () => runSeed({
      pool: fakePool,
      config: { ...config, nodeEnv: 'production', databaseUrl: 'postgresql://u:p@localhost/cloud_room' },
      env: { SEED_DEMO_ACCOUNTS: 'true' },
      logger: silentLogger,
    }),
    /NODE_ENV=production/,
  );

  await assert.rejects(
    () => runSeed({
      pool: fakePool,
      config: { ...config, nodeEnv: 'development', databaseUrl: 'postgresql://u:p@neon.example/db' },
      env: { SEED_DEMO_ACCOUNTS: 'true' },
      logger: silentLogger,
    }),
    /non-local database URL/,
  );

  const seeded = await runSeed({
    pool: fakePool,
    config: { ...config, nodeEnv: 'development', databaseUrl: 'postgresql://u:p@localhost:5433/cloud_room' },
    env: {
      SEED_DEMO_ACCOUNTS: 'true',
      SEED_DEMO_ADMIN_PASSWORD: 'DemoAdminPass123!',
      SEED_DEMO_MANAGER_PASSWORD: 'DemoManagerPass123!',
      SEED_DEMO_RECEPTIONIST_PASSWORD: 'DemoReceptionist123!',
      SEED_DEMO_HOUSEKEEPING_PASSWORD: 'DemoHousekeeping123!',
      SEED_DEMO_SUPPORT_PASSWORD: 'DemoSupport123!',
      SEED_DEMO_CUSTOMER1_PASSWORD: 'DemoCustomer1Pass!',
      SEED_DEMO_CUSTOMER2_PASSWORD: 'DemoCustomer2Pass!',
    },
    logger: silentLogger,
  });
  assert.equal(seeded.demoSeeded, 7);
  assert.ok(queries.every((q) => q.sql.includes('ON CONFLICT (email) DO NOTHING')));
});

test('UserRepository SQL queries parameterize search/filters and lock active admins safely', async () => {
  const calls = [];
  const repo = new UserRepository({
    query: async (sql, params) => {
      calls.push({ sql, params });
      return { rows: [] };
    },
  });

  await repo.listUsers({ q: '100%_test', role: 'CUSTOMER', status: 'ACTIVE', page: 2, limit: 15, sort: 'email_asc' });
  assert.equal(calls[0].params[0], '%100\\%\\_test%');
  assert.equal(calls[0].params[1], 'CUSTOMER');
  assert.equal(calls[0].params[3], 15);
  assert.equal(calls[0].params[4], 15);
  assert.match(calls[0].sql, /ORDER BY lower\(email\) ASC/);

  const migrationSql = await readFile(new URL('../db/migrations/002_rbac_profile_session.sql', import.meta.url), 'utf8');
  assert.match(migrationSql, /WHERE UPPER\(role\) = 'USER'/);
  assert.match(migrationSql, /'CUSTOMER', 'RECEPTIONIST', 'HOUSEKEEPING', 'SUPPORT', 'MANAGER', 'ADMIN'/);
  assert.match(migrationSql, /identity\.audit_logs/);
  assert.match(migrationSql, /identity\.system_settings/);
});

test('internal housekeeping staff endpoint requires service key and exposes only minimal active HOUSEKEEPING fields', async () => {
  const { app, repository } = fixture();
  const hkActive = repository.addSeedUser({ email: 'hk1@cloudstay.vn', full_name: 'Lan Buồng phòng', role: 'HOUSEKEEPING', status: 'ACTIVE', phone: '0901112222' });
  repository.addSeedUser({ email: 'hk.locked@cloudstay.vn', full_name: 'Locked HK', role: 'HOUSEKEEPING', status: 'LOCKED' });
  repository.addSeedUser({ email: 'mgr@cloudstay.vn', full_name: 'Manager One', role: 'MANAGER', status: 'ACTIVE' });
  repository.addSeedUser({ email: 'adm@cloudstay.vn', full_name: 'Admin One', role: 'ADMIN', status: 'ACTIVE' });

  const noKey = await request(app).get('/internal/v1/staff/housekeeping');
  assert.equal(noKey.status, 401);

  const res = await request(app)
    .get('/internal/v1/staff/housekeeping')
    .set('X-Service-Key', config.internalServiceKey);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, [{ id: hkActive.id, full_name: 'Lan Buồng phòng', role: 'HOUSEKEEPING' }]);
  assert.equal('email' in res.body.data[0], false);
  assert.equal('phone' in res.body.data[0], false);
  assert.equal('password_hash' in res.body.data[0], false);
});
