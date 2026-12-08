import { createServer } from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { WebSocket } from 'ws';

import { createApp } from '../src/app.js';
import { createNotificationWebSocket } from '../src/realtime/notification-websocket.js';
import { NotificationRepository } from '../src/repositories/notification-repository.js';

const customerA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const customerB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const adminA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const adminB = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const aggregateId = '33333333-3333-4333-8333-333333333333';

const config = {
  serviceName: 'notification-service',
  frontendOrigin: 'http://localhost:5173',
  allowedOrigins: ['http://localhost:5173'],
  nodeEnv: 'test',
  jwtSecret: 'test-secret-that-is-at-least-thirty-two-characters',
  jwtIssuer: 'issuer',
  jwtAudience: 'audience',
  internalServiceKey: 'test-service-key-long-enough',
};
const readyPool = { query: async () => ({ rows: [{ ready: true }] }) };

class RichNotificationRepository {
  constructor(items = []) {
    this.notifications = items.map((item) => ({
      admin_visible: false,
      read_at: null,
      created_at: '2026-10-05T00:00:00.000Z',
      ...item,
    }));
    this.adminReads = new Map();
    this.seq = this.notifications.length;
  }

  async create(event) {
    const existing = this.notifications.find((n) => n.event_id === event.event_id);
    if (existing) return { notification: existing, created: false };
    this.seq += 1;
    const item = {
      id: `90000000-0000-4000-8000-${String(this.seq).padStart(12, '0')}`,
      event_id: event.event_id,
      user_id: event.user_id,
      type: event.event_type,
      payload: event.payload,
      read_at: null,
      created_at: new Date(Date.UTC(2026, 9, 5, 0, this.seq, 0)).toISOString(),
      admin_visible: event.adminVisible,
    };
    this.notifications.push(item);
    return { notification: item, created: true };
  }

  effectiveList(actorId, isAdmin) {
    return this.notifications
      .filter((n) => (isAdmin ? n.admin_visible || n.user_id === actorId : n.user_id === actorId))
      .map((n) => ({
        ...n,
        read_at: isAdmin && n.admin_visible ? (this.adminReads.get(`${n.id}:${actorId}`) ?? null) : n.read_at,
      }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async listNotifications({ actorId, isAdmin, status = 'all', type = null, page = 1, limit = 50 }) {
    const scoped = this.effectiveList(actorId, isAdmin).filter((item) => {
      if (type && item.type !== type) return false;
      if (status === 'unread') return !item.read_at;
      if (status === 'read') return Boolean(item.read_at);
      return true;
    });
    return {
      notifications: scoped.slice((page - 1) * limit, page * limit),
      total: scoped.length,
    };
  }

  async countUnread({ actorId, isAdmin }) {
    return this.effectiveList(actorId, isAdmin).filter((item) => !item.read_at).length;
  }

  async markRead(id, userId) {
    const item = this.notifications.find((n) => n.id === id && n.user_id === userId);
    if (!item) return null;
    item.read_at ??= new Date().toISOString();
    return { ...item };
  }

  async markReadByAdmin(id, adminId) {
    const item = this.notifications.find((n) => n.id === id && (n.admin_visible || n.user_id === adminId));
    if (!item) return null;
    if (!item.admin_visible) return this.markRead(id, adminId);
    const key = `${item.id}:${adminId}`;
    if (!this.adminReads.has(key)) this.adminReads.set(key, new Date().toISOString());
    return { ...item, read_at: this.adminReads.get(key) };
  }

  async markAllRead({ actorId, isAdmin }) {
    let updated = 0;
    for (const item of this.notifications) {
      if (isAdmin && item.admin_visible) {
        const key = `${item.id}:${actorId}`;
        if (!this.adminReads.has(key)) {
          this.adminReads.set(key, new Date().toISOString());
          updated += 1;
        }
      } else if (item.user_id === actorId && !item.read_at) {
        item.read_at = new Date().toISOString();
        updated += 1;
      }
    }
    return { updated_count: updated, unread_count: 0 };
  }
}

function token(sub, role = 'CUSTOMER', status = 'ACTIVE') {
  return jwt.sign({ role, status }, config.jwtSecret, {
    subject: sub,
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
    expiresIn: '1h',
  });
}

test('notification center supports unread count, status/type filtering, pagination, and isolated read-all', async () => {
  const repository = new RichNotificationRepository();
  const app = createApp({ pool: readyPool, config, repository });

  await request(app).post('/internal/v1/events').set('X-Service-Key', config.internalServiceKey).send({
    event_id: '11111111-1111-4111-8111-111111111111',
    event_type: 'BOOKING_CREATED',
    aggregate_id: aggregateId,
    user_id: customerA,
    payload: { booking_id: aggregateId },
  }).expect(201);

  await request(app).post('/internal/v1/events').set('X-Service-Key', config.internalServiceKey).send({
    event_id: '22222222-2222-4222-8222-222222222222',
    event_type: 'BOOKING_CANCELLED',
    aggregate_id: aggregateId,
    user_id: customerA,
    payload: { booking_id: aggregateId, cancelled_by: 'CUSTOMER' },
  }).expect(201);

  // Also send another notification to customerB
  await request(app).post('/internal/v1/events').set('X-Service-Key', config.internalServiceKey).send({
    event_id: '33333333-3333-4333-8333-333333333333',
    event_type: 'BOOKING_CREATED',
    aggregate_id: aggregateId,
    user_id: customerB,
    payload: { booking_id: aggregateId },
  }).expect(201);

  const unreadCountA = await request(app)
    .get('/api/v1/notifications/unread-count')
    .set('Authorization', `Bearer ${token(customerA, 'CUSTOMER')}`);
  assert.equal(unreadCountA.status, 200);
  assert.equal(unreadCountA.body.data.unread_count, 2);

  const filteredType = await request(app)
    .get('/api/v1/notifications')
    .query({ type: 'BOOKING_CANCELLED', status: 'unread', page: 1, limit: 1 })
    .set('Authorization', `Bearer ${token(customerA, 'CUSTOMER')}`);
  assert.equal(filteredType.status, 200);
  assert.equal(filteredType.body.data.length, 1);
  assert.equal(filteredType.body.data[0].type, 'BOOKING_CANCELLED');
  assert.equal(filteredType.body.meta.total, 1);
  assert.equal(filteredType.body.meta.unread_count, 2);

  // Admin A sees all 3 admin-visible events (BOOKING_CREATED x2 + CUSTOMER BOOKING_CANCELLED x1)
  const adminUnreadBefore = await request(app)
    .get('/api/v1/notifications/unread-count')
    .set('Authorization', `Bearer ${token(adminA, 'ADMIN')}`);
  assert.equal(adminUnreadBefore.body.data.unread_count, 3);

  // Admin A marks all read -> isolated from customerA and adminB!
  const adminReadAll = await request(app)
    .patch('/api/v1/notifications/read-all')
    .set('Authorization', `Bearer ${token(adminA, 'ADMIN')}`);
  assert.equal(adminReadAll.status, 200);
  assert.equal(adminReadAll.body.data.updated_count, 3);
  assert.equal(adminReadAll.body.data.unread_count, 0);

  const adminUnreadAfter = await request(app)
    .get('/api/v1/notifications/unread-count')
    .set('Authorization', `Bearer ${token(adminA, 'ADMIN')}`);
  assert.equal(adminUnreadAfter.body.data.unread_count, 0);

  const adminBUnread = await request(app)
    .get('/api/v1/notifications/unread-count')
    .set('Authorization', `Bearer ${token(adminB, 'ADMIN')}`);
  assert.equal(adminBUnread.body.data.unread_count, 3);

  const customerAUnread = await request(app)
    .get('/api/v1/notifications/unread-count')
    .set('Authorization', `Bearer ${token(customerA, 'CUSTOMER')}`);
  assert.equal(customerAUnread.body.data.unread_count, 2);

  // Customer A marks all read
  const customerReadAll = await request(app)
    .patch('/api/v1/notifications/read-all')
    .set('Authorization', `Bearer ${token(customerA, 'CUSTOMER')}`);
  assert.equal(customerReadAll.status, 200);
  assert.equal(customerReadAll.body.data.updated_count, 2);
});

test('locked account and invalid role tokens are rejected on HTTP and WebSocket', async (t) => {
  const repository = new RichNotificationRepository();
  const server = createServer();
  const realtime = createNotificationWebSocket({ server, config, authTimeoutMs: 500 });
  const app = createApp({ pool: readyPool, config, repository, realtime });
  server.on('request', app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await realtime.close();
    await new Promise((resolve) => server.close(resolve));
  });

  const lockedHttp = await request(app)
    .get('/api/v1/notifications')
    .set('Authorization', `Bearer ${token(customerA, 'CUSTOMER', 'LOCKED')}`);
  assert.equal(lockedHttp.status, 403);
  assert.equal(lockedHttp.body.error.code, 'ACCOUNT_LOCKED');

  const badRoleHttp = await request(app)
    .get('/api/v1/notifications')
    .set('Authorization', `Bearer ${token(customerA, 'UNKNOWN_ROLE', 'ACTIVE')}`);
  assert.equal(badRoleHttp.status, 401);

  const { port } = server.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws`;
  const closeCode = await new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl, { origin: config.frontendOrigin });
    socket.on('error', reject);
    socket.on('open', () => {
      socket.send(JSON.stringify({ type: 'AUTH', token: token(customerA, 'CUSTOMER', 'LOCKED') }));
    });
    socket.on('close', (code) => resolve(code));
  });
  assert.equal(closeCode, 1008);
});

test('NotificationRepository SQL queries and migration 003 are properly parameterized and indexed', async () => {
  const calls = [];
  const repo = new NotificationRepository({
    query: async (sql, params) => {
      calls.push({ sql, params });
      return { rows: [{ unread_count: 0 }] };
    },
  });

  await repo.listNotifications({ actorId: customerA, isAdmin: false, status: 'unread', type: 'BOOKING_CREATED', page: 2, limit: 10 });
  assert.deepEqual(calls[0].params, [customerA, 'BOOKING_CREATED', 'unread', 10, 10]);

  await repo.countUnread({ actorId: adminA, isAdmin: true });
  assert.deepEqual(calls[1].params, [adminA]);
  assert.match(calls[1].sql, /admin_notification_reads/);

  const migrationSql = await readFile(new URL('../db/migrations/003_notification_indexes.sql', import.meta.url), 'utf8');
  assert.match(migrationSql, /notifications_user_unread_idx/);
  assert.match(migrationSql, /notifications_type_created_idx/);
});

test('notification service accepts STAY_CHECKED_OUT events with Vietnamese guest and admin copy', async () => {
  const repository = new RichNotificationRepository();
  const app = createApp({ pool: readyPool, config, repository });

  const response = await request(app)
    .post('/internal/v1/events')
    .set('X-Service-Key', config.internalServiceKey)
    .send({
      event_id: '44444444-4444-4444-8444-444444444444',
      event_type: 'STAY_CHECKED_OUT',
      aggregate_id: aggregateId,
      user_id: customerA,
      payload: {
        stayId: aggregateId,
        bookingId: aggregateId,
        booking_code: 'BK-OPS-01',
        room_number: '801',
        room_name: 'Deluxe Skyline',
      },
    });
  assert.equal(response.status, 201);
  assert.equal(response.body.data.type, 'STAY_CHECKED_OUT');
  assert.equal(response.body.data.admin_visible, true);
  assert.equal(response.body.data.payload.title, 'Đã hoàn tất trả phòng');
  assert.match(response.body.data.payload.message, /BK-OPS-01/);
  assert.equal(response.body.data.payload.admin_title, 'Khách đã trả phòng');
});
