import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';

import { createApp } from '../src/app.js';
import { BookingRepository } from '../src/repositories/booking-repository.js';

const config = {
  nodeEnv: 'test',
  frontendOrigin: 'http://localhost:5173',
  serviceName: 'booking-service',
  jwtSecret: 'test-secret-that-is-at-least-thirty-two-characters',
  jwtIssuer: 'test-issuer',
  jwtAudience: 'test-audience',
  identityServiceUrl: 'http://identity',
  notificationServiceUrl: 'http://notification',
  internalServiceKey: 'test-service-key-long-enough',
  identityTimeoutMs: 100,
  notificationTimeoutMs: 100,
  outboxMaxAttempts: 3,
  outboxBatchSize: 10,
};

function token(role = 'ADMIN') {
  return jwt.sign({ role, status: 'ACTIVE' }, config.jwtSecret, {
    subject: randomUUID(),
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
    expiresIn: '1h',
  });
}

function fixture() {
  const calls = { listRooms: [], listBookings: [], futureRoomBookings: [] };
  const roomId = randomUUID();
  const repository = {
    listRooms: async (options) => {
      calls.listRooms.push(options);
      return [
        { id: randomUUID(), room_number: '101', active: true },
        { id: randomUUID(), room_number: '102', active: false },
      ];
    },
    listBookings: async (filters) => {
      calls.listBookings.push(filters);
      return { bookings: [], total: 0 };
    },
    getRoom: async (id) => id === roomId ? { id, active: false } : null,
    listFutureRoomBookings: async (id, fromDate) => {
      calls.futureRoomBookings.push({ id, fromDate });
      return [{ id: randomUUID(), booking_code: 'CS-FUTURE', check_in_date: '2027-01-01', check_out_date: '2027-01-03' }];
    },
  };
  const pool = { query: async () => ({ rows: [{ ok: 1 }] }) };
  const identityClient = { assertActive: async () => ({ status: 'ACTIVE' }) };
  const dispatcher = { dispatchById: async () => {}, retryBatch: async () => [] };
  return {
    calls,
    roomId,
    app: createApp({ pool, config, repository, identityClient, dispatcher }),
  };
}

test('GET /api/v1/admin/rooms returns active and inactive rooms to admins', async () => {
  const { app, calls } = fixture();
  const response = await request(app)
    .get('/api/v1/admin/rooms')
    .set('Authorization', `Bearer ${token()}`);

  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data.map((room) => room.active), [true, false]);
  assert.deepEqual(calls.listRooms, [{ includeInactive: true }]);
});

test('GET /api/v1/admin/rooms rejects a customer token', async () => {
  const { app, calls } = fixture();
  const response = await request(app)
    .get('/api/v1/admin/rooms')
    .set('Authorization', `Bearer ${token('USER')}`);

  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, 'FORBIDDEN');
  assert.equal(calls.listRooms.length, 0);
});

test('MANAGER can read room inventory and future bookings while admin-only routes remain restricted', async () => {
  const { app, calls, roomId } = fixture();
  const rooms = await request(app).get('/api/v1/admin/rooms')
    .set('Authorization', `Bearer ${token('MANAGER')}`);
  const future = await request(app).get(`/api/v1/admin/rooms/${roomId}/future-bookings`)
    .set('Authorization', `Bearer ${token('MANAGER')}`);
  const users = await request(app).get('/api/v1/admin/bookings')
    .set('Authorization', `Bearer ${token('MANAGER')}`);

  assert.equal(rooms.status, 200);
  assert.equal(future.status, 200);
  assert.equal(future.body.data[0].booking_code, 'CS-FUTURE');
  assert.equal(calls.futureRoomBookings.length, 1);
  assert.equal(users.status, 403);
});

test('room inventory requires authentication and denies non-manager staff roles', async () => {
  const { app, calls } = fixture();
  const anonymous = await request(app).get('/api/v1/admin/rooms');
  assert.equal(anonymous.status, 401);
  for (const role of ['CUSTOMER', 'RECEPTIONIST', 'HOUSEKEEPING', 'SUPPORT']) {
    const response = await request(app).get('/api/v1/admin/rooms')
      .set('Authorization', `Bearer ${token(role)}`);
    assert.equal(response.status, 403, `${role} should not manage rooms`);
  }
  assert.deepEqual(calls.listRooms, []);
});

test('admin booking query maps room_id and user_id into repository filters', async () => {
  const { app, calls } = fixture();
  const roomId = randomUUID();
  const userId = randomUUID();
  const response = await request(app)
    .get('/api/v1/admin/bookings')
    .query({ status: 'confirmed', room_id: roomId, user_id: userId, page: 2, limit: 25 })
    .set('Authorization', `Bearer ${token()}`);

  assert.equal(response.status, 200);
  assert.deepEqual(calls.listBookings, [{
    status: 'CONFIRMED',
    roomId,
    userId,
    page: 2,
    limit: 25,
  }]);
  assert.deepEqual(response.body.meta, { page: 2, limit: 25, total: 0 });
});

test('room repository uses includeInactive only for the admin inventory call', async () => {
  const calls = [];
  const repository = new BookingRepository({
    query: async (sql, params) => {
      calls.push({ sql, params });
      return { rows: [] };
    },
  });

  await repository.listRooms();
  await repository.listRooms({ includeInactive: true });

  assert.deepEqual(calls.map((call) => call.params), [[false], [true]]);
  assert.match(calls[0].sql, /\$1::boolean OR r\.active = true/);
});

test('public room search excludes inactive rooms', async () => {
  let sql;
  const repository = new BookingRepository({
    query: async (query) => { sql = query; return { rows: [] }; },
  });
  await repository.searchRooms({ page: 1, limit: 10 });
  assert.match(sql, /WHERE r\.active = true/);
});

test('booking creation only locks rooms that are still active', async () => {
  let sql;
  const repository = new BookingRepository({
    query: async (query) => { sql = query; return { rows: [] }; },
  });
  await repository.findActiveRoom({ query: async (query) => { sql = query; return { rows: [] }; } }, 'room-id');
  assert.match(sql, /active = true FOR UPDATE/);
});

test('room repository reads confirmed bookings that have not checked out yet', async () => {
  const calls = [];
  const repository = new BookingRepository({
    query: async (sql, params) => {
      calls.push({ sql, params });
      return { rows: [] };
    },
  });
  await repository.listFutureRoomBookings('room-id', '2026-12-09');
  assert.deepEqual(calls[0].params, ['room-id', '2026-12-09']);
  assert.match(calls[0].sql, /status = 'CONFIRMED'/);
  assert.match(calls[0].sql, /check_out_date >= \$2/);
});
