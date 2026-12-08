import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';

import { createApp } from '../src/app.js';
import { hasPermission, normalizeRole, PERMISSIONS, ROLES } from '../src/config/rbac.js';
import { authMiddleware, requireAnyRole, requireOwnership, requirePermission } from '../src/middleware/auth.js';
import { createIdentityClient } from '../src/services/service-clients.js';

const config = {
  nodeEnv: 'test',
  frontendOrigin: 'http://localhost:5173',
  serviceName: 'booking-service',
  jwtSecret: 'test-secret-that-is-at-least-thirty-two-characters',
  jwtIssuer: 'test-issuer',
  jwtAudience: 'test-audience',
  identityServiceUrl: 'http://identity.local',
  notificationServiceUrl: 'http://notification.local',
  internalServiceKey: 'test-service-key-long-enough',
  identityTimeoutMs: 100,
  notificationTimeoutMs: 100,
  outboxMaxAttempts: 3,
  outboxBatchSize: 10,
};

function sign(role = 'CUSTOMER', overrides = {}) {
  return jwt.sign({ role, status: 'ACTIVE', sv: 1, ...overrides }, config.jwtSecret, {
    subject: overrides.sub ?? randomUUID(),
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
    expiresIn: '1h',
  });
}

test('booking-service RBAC normalizes USER to CUSTOMER and enforces permission matrix', () => {
  assert.equal(normalizeRole('USER'), ROLES.CUSTOMER);
  assert.equal(normalizeRole('CUSTOMER'), ROLES.CUSTOMER);
  assert.equal(normalizeRole('INVALID'), null);

  assert.equal(hasPermission(ROLES.CUSTOMER, PERMISSIONS.BOOKINGS_CREATE), true);
  assert.equal(hasPermission(ROLES.HOUSEKEEPING, PERMISSIONS.PAYMENTS_CREATE), false);
  assert.equal(hasPermission(ROLES.RECEPTIONIST, PERMISSIONS.OPERATIONS_CHECKIN), true);
  assert.equal(hasPermission(ROLES.MANAGER, PERMISSIONS.ROOMS_MANAGE), true);
  assert.equal(hasPermission(ROLES.MANAGER, PERMISSIONS.ROLES_MANAGE), false);
});

test('booking-service authMiddleware normalizes legacy USER tokens and rejects invalid roles or locked accounts', () => {
  const middleware = authMiddleware(config);
  const runAuth = (bearer) =>
    new Promise((resolve) => {
      const req = { get: (name) => (name === 'Authorization' ? `Bearer ${bearer}` : undefined) };
      middleware(req, {}, (err) => resolve({ err, req }));
    });

  return Promise.all([
    runAuth(sign('USER')).then(({ err, req }) => {
      assert.equal(err, undefined);
      assert.equal(req.user.role, 'CUSTOMER');
    }),
    runAuth(sign('UNKNOWN_ROLE')).then(({ err }) => {
      assert.equal(err.status, 401);
      assert.equal(err.code, 'INVALID_TOKEN');
    }),
    runAuth(sign('CUSTOMER', { status: 'LOCKED' })).then(({ err }) => {
      assert.equal(err.status, 403);
      assert.equal(err.code, 'ACCOUNT_LOCKED');
    }),
  ]);
});

test('booking-service requireAnyRole, requirePermission, and requireOwnership enforce default deny', async () => {
  const run = (mw, user, params = {}) =>
    new Promise((resolve) => {
      mw({ user, params }, {}, (err) => resolve(err ?? 'OK'));
    });

  assert.equal(await run(requireAnyRole(['RECEPTIONIST', 'MANAGER']), { id: '1', role: 'RECEPTIONIST' }), 'OK');
  assert.equal((await run(requireAnyRole(['RECEPTIONIST', 'MANAGER']), { id: '1', role: 'HOUSEKEEPING' })).status, 403);

  assert.equal(await run(requirePermission(PERMISSIONS.OPERATIONS_CHECKIN), { id: '1', role: 'RECEPTIONIST' }), 'OK');
  assert.equal((await run(requirePermission(PERMISSIONS.PAYMENTS_CREATE), { id: '1', role: 'HOUSEKEEPING' })).status, 403);

  const ownMw = requireOwnership((req) => req.params.ownerId, { allowRoles: ['MANAGER'] });
  assert.equal(await run(ownMw, { id: 'u1', role: 'CUSTOMER' }, { ownerId: 'u1' }), 'OK');
  assert.equal(await run(ownMw, { id: 'm1', role: 'MANAGER' }, { ownerId: 'u1' }), 'OK');
  assert.equal((await run(ownMw, { id: 'u2', role: 'CUSTOMER' }, { ownerId: 'u1' })).status, 403);
});

test('booking-service admin endpoints reject CUSTOMER, USER, MANAGER, RECEPTIONIST, HOUSEKEEPING, and SUPPORT', async () => {
  const repository = {
    listRooms: async () => [],
    listBookings: async () => ({ bookings: [], total: 0 }),
  };
  const app = createApp({
    pool: { query: async () => ({ rows: [{ ok: 1 }] }) },
    config,
    repository,
    identityClient: { assertActive: async () => ({ status: 'ACTIVE' }) },
    dispatcher: { dispatchById: async () => {}, retryBatch: async () => [] },
  });

  for (const role of ['USER', 'CUSTOMER', 'MANAGER', 'RECEPTIONIST', 'HOUSEKEEPING', 'SUPPORT']) {
    const res = await request(app).get('/api/v1/admin/bookings').set('Authorization', `Bearer ${sign(role)}`);
    assert.equal(res.status, 403, `${role} should be forbidden from /api/v1/admin/bookings`);
  }

  const adminRes = await request(app).get('/api/v1/admin/bookings').set('Authorization', `Bearer ${sign('ADMIN')}`);
  assert.equal(adminRes.status, 200);
});

test('identityClient.assertActive detects revoked session_version from identity-service', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ data: { id: 'u1', role: 'CUSTOMER', status: 'ACTIVE', session_version: 2 } }),
  });

  try {
    const client = createIdentityClient(config);
    await assert.rejects(
      () => client.assertActive('u1', 'req-1', 1),
      (err) => err.status === 401 && err.code === 'SESSION_REVOKED',
    );
    const active = await client.assertActive('u1', 'req-2', 2);
    assert.equal(active.session_version, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('booking-service live session hardening enforces session_version revocation when enforceLiveSession is enabled', async () => {
  const { ApiError } = await import('../src/utils/errors.js');
  const liveCfg = { ...config, enforceLiveSession: true };
  const middleware = authMiddleware(liveCfg, {
    async assertActive(_userId, _reqId, expectedSv) {
      if (Number(expectedSv) !== 2) {
        throw new ApiError(401, 'SESSION_REVOKED', 'Phiên đăng nhập đã hết hiệu lực');
      }
      return { status: 'ACTIVE', session_version: 2 };
    },
  });

  const run = (bearer) =>
    new Promise((resolve) => {
      const req = { get: (name) => (name === 'Authorization' ? `Bearer ${bearer}` : undefined), requestId: 'req-sv-1' };
      middleware(req, {}, (err) => resolve({ err, req }));
    });

  const stale = await run(sign('CUSTOMER', { sv: 1 }));
  assert.equal(stale.err.status, 401);
  assert.equal(stale.err.code, 'SESSION_REVOKED');

  const fresh = await run(sign('CUSTOMER', { sv: 2 }));
  assert.equal(fresh.err, undefined);
  assert.equal(fresh.req.user.sessionVersion, 2);
});
