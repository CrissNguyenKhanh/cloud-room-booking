import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { BookingService, normalizeEquipment } from '../src/services/booking-service.js';
import { BookingRepository } from '../src/repositories/booking-repository.js';
import { cancellationDeadline, canCancel } from '../src/utils/stay.js';
import '../src/config/database.js';

const roomId = '11111111-1111-4111-8111-111111111111';
const room2Id = '22222222-2222-4222-8222-222222222222';
const room3Id = '33333333-3333-4333-8333-333333333333';
const room4Id = '44444444-4444-4444-8444-444444444444';
const userA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const userB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const futureDate = (days = 3) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

test('equipment normalization trims, collapses whitespace and deduplicates case-insensitively', () => {
  assert.deepEqual(normalizeEquipment([' Wi-Fi  tốc độ cao ', 'wifi', 'wi-fi TỐC ĐỘ CAO', '  ', 'TV']), ['Wi-Fi tốc độ cao', 'wifi', 'TV']);
});

test('room create and update normalize equipment before reaching repository', async () => {
  const calls = [];
  const repository = {
    createRoom: async (payload) => { calls.push(payload); return payload; },
    updateRoom: async (_id, payload) => { calls.push(payload); return payload; },
  };
  const service = new BookingService(repository, identityClient);
  await service.createRoom({ name: 'Suite', equipment: [' Wi-Fi  ', 'wi-fi', ' ', '  Smart   TV '] });
  await service.updateRoom(roomId, { equipment: ['  Wi-Fi', 'WI-FI', 'Air  conditioning '] });
  assert.deepEqual(calls.map((call) => call.equipment), [['Wi-Fi', 'Smart TV'], ['Wi-Fi', 'Air conditioning']]);
});

test('amenity aggregation SQL counts active rooms and deterministically selects common spellings', async () => {
  let query = '';
  const repository = new BookingRepository({ query: async (sql) => { query = sql; return { rows: [{ name: 'Wi-Fi', room_count: 3 }] }; } });
  assert.deepEqual(await repository.listAmenities(), [{ name: 'Wi-Fi', room_count: 3 }]);
  assert.match(query, /r\.active = true/);
  assert.match(query, /jsonb_array_elements_text/);
  assert.match(query, /count\(DISTINCT room_id\)/);
  assert.match(query, /row_number\(\) OVER/);
  assert.match(query, /ORDER BY counts\.room_count DESC/);
});

test('recently viewed room history updates the latest view and retains only twenty rows', async () => {
  const statements = [];
  const client = {
    query: async (sql) => {
      statements.push(sql);
      return { rows: sql.includes('INSERT INTO booking.recently_viewed_rooms') ? [{ room_id: roomId }] : [] };
    },
    release() {},
  };
  const repository = new BookingRepository({ connect: async () => client });
  assert.deepEqual(await repository.recordRecentlyViewed(userA, roomId), { room_id: roomId });
  assert.equal(statements[0], 'BEGIN');
  assert.match(statements[1], /ON CONFLICT \(user_id, room_id\) DO UPDATE SET viewed_at = now\(\)/);
  assert.match(statements[2], /ORDER BY viewed_at DESC, room_id LIMIT 20/);
  assert.equal(statements[3], 'COMMIT');
});

test('similar room service requires an active source room and applies date/limit filters', async () => {
  const expected = [{ id: room2Id }];
  const repository = {
    getRoom: async (id) => id === roomId ? { id, room_type: 'deluxe', price_per_night: 100, capacity: 2 } : null,
    listSimilarRooms: async (_source, filters) => { assert.deepEqual(filters, { checkIn: '2030-01-10', checkOut: '2030-01-12', limit: 3 }); return expected; },
  };
  const service = new BookingService(repository, identityClient);
  assert.deepEqual(await service.getSimilarRooms(roomId, { check_in: '2030-01-10', check_out: '2030-01-12', limit: 3 }), expected);
  await assert.rejects(service.getSimilarRooms(room2Id, {}), { code: 'ROOM_NOT_FOUND' });
});

test('similar rooms excludes source and inactive rooms, ranks by contract, filters dates and validates limits', async () => {
  const { app, repository } = fixture();
  repository.rooms.push(
    { id: room3Id, room_number: '103', name: 'Deluxe 103', room_type: 'deluxe', capacity: 4, price_per_night: 1100000, equipment: [], active: true },
    { id: room4Id, room_number: '104', name: 'Deluxe 104', room_type: 'deluxe', capacity: 4, price_per_night: 1100000, equipment: [], active: true },
    { id: randomUUID(), room_number: '105', name: 'Inactive', room_type: 'deluxe', capacity: 4, price_per_night: 1000000, equipment: [], active: false },
  );
  const response = await request(app).get(`/api/v1/rooms/${roomId}/similar?limit=2`);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data.map((room) => room.id), [room3Id, room4Id]);
  repository.bookings.push({ room_id: room3Id, status: 'CONFIRMED', check_in_date: futureDate(20), check_out_date: futureDate(23) });
  const filtered = await request(app).get(`/api/v1/rooms/${roomId}/similar?check_in=${futureDate(21)}&check_out=${futureDate(22)}`);
  assert.equal(filtered.status, 200);
  assert.equal(filtered.body.data.some((room) => room.id === room3Id), false);
  const invalidLimit = await request(app).get(`/api/v1/rooms/${roomId}/similar?limit=9`);
  assert.equal(invalidLimit.status, 400);
  const missingSource = await request(app).get(`/api/v1/rooms/${randomUUID()}/similar`);
  assert.equal(missingSource.status, 404);
});
const config = {
  nodeEnv: 'test', frontendOrigin: 'http://localhost:5173', serviceName: 'booking-service',
  jwtSecret: 'test-secret-that-is-at-least-thirty-two-characters', jwtIssuer: 'test-issuer', jwtAudience: 'test-audience',
  identityServiceUrl: 'http://identity', notificationServiceUrl: 'http://notification', internalServiceKey: 'test-service-key-long-enough',
  identityTimeoutMs: 100, notificationTimeoutMs: 100, outboxMaxAttempts: 3, outboxBatchSize: 10
};
const pool = { query: async () => ({ rows: [{ ok: 1 }] }) };
const identityClient = { assertActive: async () => ({ status: 'ACTIVE' }) };
const dispatcher = { dispatchById: async () => {}, retryBatch: async () => [] };
const validEnvironment = {
  FRONTEND_ORIGIN: 'http://localhost:5173',
  BOOKING_DATABASE_URL: 'postgresql://booking:test@localhost/cloud_room',
  JWT_SECRET: 'test-secret-that-is-at-least-thirty-two-characters',
  JWT_ISSUER: 'test-issuer',
  JWT_AUDIENCE: 'test-audience',
  INTERNAL_SERVICE_KEY: 'test-service-key-long-enough',
  IDENTITY_SERVICE_URL: 'http://localhost:3001',
  NOTIFICATION_SERVICE_URL: 'http://localhost:3003'
};

function token(userId, role = 'USER') {
  return jwt.sign({ role, status: 'ACTIVE' }, config.jwtSecret, { subject: userId,
    issuer: config.jwtIssuer, audience: config.jwtAudience, expiresIn: '1h' });
}

class FakeRepository {
  constructor() {
    this.pool = this;
    this.rooms = [
      { id: roomId, room_number: '101', name: 'Room A', room_type: 'deluxe', capacity: 4, price_per_night: 1000000, equipment: [], active: true },
      { id: room2Id, room_number: '102', name: 'Room B', room_type: 'suite', capacity: 4, price_per_night: 1500000, equipment: [], active: true }
    ];
    this.bookings = [];
    this.outbox = [];
    this.stays = [];
    this.roomWishlist = [];
    this.recentlyViewedRooms = [];
    this.rescheduleUpdates = 0;
    this.queue = Promise.resolve();
  }
  async transaction(work) {
    let unlock;
    const previous = this.queue;
    this.queue = new Promise((resolve) => { unlock = resolve; });
    await previous;
    try { return await work(this); } finally { unlock(); }
  }
  async findIdempotent(_db, userId, key) { return this.bookings.find((b) => b.user_id === userId && b.idempotency_key === key) || null; }
  async findActiveRoom(_db, id) { return this.rooms.find((r) => r.id === id && r.active) || null; }
  async hasMaintenanceConflict() { return false; }
  async insertBooking(_db, data) {
    if (this.bookings.some((b) => b.room_id === data.roomId && b.status === 'CONFIRMED'
      && b.check_in_date < data.checkOutDate && data.checkInDate < b.check_out_date)) {
      throw Object.assign(new Error('exclusion violation'), { code: '23P01' });
    }
    const room = this.rooms.find((candidate) => candidate.id === data.roomId);
    const booking = { id: randomUUID(), booking_code: data.bookingCode, room_id: data.roomId,
      room_number: room.room_number, room_name: room.name, room_type: room.room_type,
      user_id: data.userId, idempotency_key: data.idempotencyKey, request_hash: data.requestHash,
      status: 'CONFIRMED', check_in_date: data.checkInDate, check_out_date: data.checkOutDate,
      guests: data.guests, nights: data.nights, price_per_night: data.pricePerNight,
      total_price: data.totalPrice, cancel_reason: null, payment_status: 'UNPAID', stay_status: 'NOT_CHECKED_IN' };
    this.bookings.push(booking); return booking;
  }
  async insertOutbox(_db, event) {
    const value = { event_id: randomUUID(), event_type: event.eventType, aggregate_id: event.aggregateId,
      user_id: event.userId, payload: event.payload, status: 'PENDING', attempts: 0 };
    this.outbox.push(value); return value;
  }
  async listRooms({ includeInactive = false } = {}) { return this.rooms.filter((r) => includeInactive || r.active); }
  async listWishlist(userId) {
    return this.roomWishlist.filter((item) => item.user_id === userId)
      .map((item) => ({ ...this.rooms.find((room) => room.id === item.room_id), saved_at: item.created_at }));
  }
  async addToWishlist(userId, id) {
    const room = this.rooms.find((item) => item.id === id && item.active);
    if (!room) return null;
    if (!this.roomWishlist.some((item) => item.user_id === userId && item.room_id === id)) {
      this.roomWishlist.push({ user_id: userId, room_id: id, created_at: new Date().toISOString() });
    }
    return { room_id: id };
  }
  async removeFromWishlist(userId, id) {
    this.roomWishlist = this.roomWishlist.filter((item) => item.user_id !== userId || item.room_id !== id);
  }
  async listRecentlyViewed(userId) {
    return this.recentlyViewedRooms.filter((item) => item.user_id === userId)
      .sort((left, right) => right.viewed_at.localeCompare(left.viewed_at))
      .map((item) => this.rooms.find((room) => room.id === item.room_id)).filter(Boolean);
  }
  async recordRecentlyViewed(userId, id) {
    const room = this.rooms.find((item) => item.id === id && item.active);
    if (!room) return null;
    const existing = this.recentlyViewedRooms.find((item) => item.user_id === userId && item.room_id === id);
    if (existing) existing.viewed_at = new Date().toISOString();
    else this.recentlyViewedRooms.push({ user_id: userId, room_id: id, viewed_at: new Date().toISOString() });
    this.recentlyViewedRooms = this.recentlyViewedRooms.filter((item) => item.user_id !== userId)
      .concat(this.recentlyViewedRooms.filter((item) => item.user_id === userId)
        .sort((left, right) => right.viewed_at.localeCompare(left.viewed_at)).slice(0, 20));
    return { room_id: id };
  }
  async getRoom(id, includeInactive = false) { return this.rooms.find((r) => r.id === id && (includeInactive || r.active)) || null; }
  async listSimilarRooms(source, { checkIn, checkOut, limit }) {
    return this.rooms.filter((room) => room.active && room.id !== source.id && (!checkIn || !this.bookings.some((booking) =>
      booking.room_id === room.id && booking.status === 'CONFIRMED' && booking.check_in_date < checkOut && checkIn < booking.check_out_date)))
      .sort((left, right) => Number(right.room_type === source.room_type) - Number(left.room_type === source.room_type)
        || Math.abs(left.price_per_night - source.price_per_night) - Math.abs(right.price_per_night - source.price_per_night)
        || Math.abs(left.capacity - source.capacity) - Math.abs(right.capacity - source.capacity)
        || left.room_number.localeCompare(right.room_number)).slice(0, limit);
  }
  async getBookingView(_db, id) {
    const found = this.bookings.find((b) => b.id === id);
    if (!found) return null;
    const { request_hash: _hash, ...booking } = found;
    const stay = this.stays.find((item) => item.bookingId === id);
    return { ...booking, stay_status: stay?.status ?? booking.stay_status };
  }
  async listMine(userId, { status, when, today, page = 1, limit = 10 } = {}) {
    const bookings = this.bookings.filter((b) => b.user_id === userId && (!status || b.status === status)
      && (!when || (when === 'upcoming' ? b.check_out_date >= today : b.check_out_date < today)));
    const start = (page - 1) * limit;
    return { bookings: bookings.slice(start, start + limit), total: bookings.length };
  }
  async findBooking(_db, id) { return this.bookings.find((b) => b.id === id) || null; }
  async findStayForBooking(_db, id) { return this.stays.find((stay) => stay.bookingId === id) || null; }
  async findActivePayment(_db, id) {
    const booking = this.bookings.find((candidate) => candidate.id === id);
    return ['PENDING', 'SUCCEEDED'].includes(booking?.payment_status)
      ? { status: booking.payment_status }
      : null;
  }
  async rescheduleBooking(_db, id, { checkInDate, checkOutDate, nights, totalPrice }) {
    const booking = this.bookings.find((candidate) => candidate.id === id);
    if (this.bookings.some((other) => other.id !== id && other.room_id === booking.room_id
      && other.status === 'CONFIRMED' && other.check_in_date < checkOutDate && checkInDate < other.check_out_date)) {
      throw Object.assign(new Error('exclusion violation'), { code: '23P01' });
    }
    Object.assign(booking, { check_in_date: checkInDate, check_out_date: checkOutDate, nights, total_price: totalPrice });
    this.rescheduleUpdates += 1;
    return this.getBookingView(_db, id);
  }
  async markCancelled(_db, id, reason) { const booking = this.bookings.find((b) => b.id === id); booking.status = 'CANCELLED'; booking.cancel_reason = reason; return this.getBookingView(_db, id); }
  async hasSuccessfulPayment(_db, id) { return this.bookings.find((booking) => booking.id === id)?.payment_status === 'SUCCEEDED'; }
  async getOutbox(id) { return this.outbox.find((event) => event.event_id === id) || null; }
  async listDueOutbox() { return this.outbox.filter((event) => event.status === 'PENDING'); }
  async markOutboxSent(id) { this.outbox.find((event) => event.event_id === id).status = 'SENT'; }
  async markOutboxFailure() {}
  async listOutbox() { return this.outbox; }
  async listBookings({ status, roomId: requestedRoomId, userId } = {}) {
    const bookings = this.bookings.filter((booking) => (!status || booking.status === status)
      && (!requestedRoomId || booking.room_id === requestedRoomId)
      && (!userId || booking.user_id === userId));
    return { bookings, total: bookings.length };
  }
}

function fixture(repository = new FakeRepository(), customDispatcher = dispatcher) {
  return { repository, app: createApp({ pool, config, repository, identityClient, dispatcher: customDispatcher }) };
}
function stay(offset = 3) {
  return { check_in_date: futureDate(offset), check_out_date: futureDate(offset + 2) };
}
function postBooking(app, user, key, payload = { room_id: roomId, ...stay(), guests: 2 }) {
  return request(app).post('/api/v1/bookings').set('Authorization', `Bearer ${token(user)}`).set('Idempotency-Key', key).send(payload);
}
function postReschedule(app, user, id, dates) {
  return request(app).post(`/api/v1/bookings/${id}/reschedule`)
    .set('Authorization', `Bearer ${token(user)}`).send(dates);
}

test('wishlist and recently viewed collections are authenticated and isolated per account', async () => {
  const { app, repository } = fixture();
  assert.equal((await request(app).get('/api/v1/me/wishlist')).status, 401);

  const save = await request(app).post('/api/v1/me/wishlist')
    .set('Authorization', `Bearer ${token(userA)}`).send({ room_id: roomId });
  assert.equal(save.status, 201);
  assert.equal(save.body.data.room_id, roomId);
  assert.equal((await request(app).post('/api/v1/me/wishlist')
    .set('Authorization', `Bearer ${token(userA)}`).send({ room_id: roomId })).status, 201);
  assert.equal((await request(app).post('/api/v1/me/wishlist')
    .set('Authorization', `Bearer ${token(userA)}`).send({ room_id: roomId, ignored: true })).status, 400);

  await request(app).post('/api/v1/me/recently-viewed')
    .set('Authorization', `Bearer ${token(userA)}`).send({ room_id: roomId }).expect(204);
  assert.equal((await request(app).get('/api/v1/me/wishlist')
    .set('Authorization', `Bearer ${token(userA)}`)).body.data.length, 1);
  assert.equal((await request(app).get('/api/v1/me/wishlist')
    .set('Authorization', `Bearer ${token(userB)}`)).body.data.length, 0);
  assert.equal((await request(app).get('/api/v1/me/recently-viewed')
    .set('Authorization', `Bearer ${token(userB)}`)).body.data.length, 0);

  await request(app).delete(`/api/v1/me/wishlist/${roomId}`)
    .set('Authorization', `Bearer ${token(userA)}`).expect(204);
  assert.equal(repository.roomWishlist.length, 0);
});

test('environment defaults the database connection timeout to 10000 ms', () => {
  assert.equal(loadConfig(validEnvironment).databaseConnectionTimeoutMs, 10000);
});

test('environment accepts a database connection timeout override', () => {
  assert.equal(loadConfig({
    ...validEnvironment,
    DATABASE_CONNECTION_TIMEOUT_MS: '15000'
  }).databaseConnectionTimeoutMs, 15000);
});

test('readiness relies on the pool query without a separate 2000 ms timer', async () => {
  let readinessTimerScheduled = false;
  let query;
  const originalSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (callback, delay, ...args) => {
    if (delay === 2000) {
      readinessTimerScheduled = true;
      return { ref() { return this; }, unref() { return this; } };
    }
    return originalSetTimeout(callback, delay, ...args);
  };

  try {
    const readyPool = { query: async (sql) => { query = sql; return { rows: [{ ready: true }] }; } };
    const app = createApp({
      pool: readyPool,
      config,
      repository: new FakeRepository(),
      identityClient,
      dispatcher
    });
    const response = await request(app).get('/ready');

    assert.equal(response.status, 200);
    assert.equal(response.body.status, 'ready');
    assert.equal(query, 'SELECT 1');
    assert.equal(readinessTimerScheduled, false);
  } finally {
    globalThis.setTimeout = originalSetTimeout;
  }
});

test('creates a valid hotel booking and its outbox event', async () => {
  const dates = stay();
  const { app, repository } = fixture();
  const response = await postBooking(app, userA, 'booking-key-0001', {
    room_id: roomId, ...dates, guests: 2
  });
  assert.equal(response.status, 201); assert.equal(response.body.data.status, 'CONFIRMED');
  assert.equal(response.body.data.check_in_date, dates.check_in_date);
  assert.equal(response.body.data.total_price, 2000000);
  assert.equal(repository.bookings.length, 1); assert.equal(repository.outbox[0].event_type, 'BOOKING_CREATED');
  assert.equal(repository.outbox[0].payload.check_in_date, dates.check_in_date);
});

test('preserves PostgreSQL DATE strings in booking and BOOKING_CREATED payloads', async () => {
  const checkIn = pg.types.getTypeParser(1082, 'text')(futureDate(5));
  const checkOut = pg.types.getTypeParser(1082, 'text')(futureDate(7));
  const repository = new FakeRepository();
  const service = new BookingService(repository, identityClient);
  const result = await service.create(userA, {
    room_id: roomId, check_in_date: checkIn, check_out_date: checkOut, guests: 2
  }, 'date-serialization-key', 'date-serialization-request');
  const serializedBooking = JSON.parse(JSON.stringify(result.booking));

  assert.equal(serializedBooking.check_in_date, checkIn);
  assert.equal(serializedBooking.check_out_date, checkOut);
  assert.equal(repository.outbox[0].event_type, 'BOOKING_CREATED');
  assert.equal(repository.outbox[0].payload.check_in_date, checkIn);
  assert.equal(repository.outbox[0].payload.check_out_date, checkOut);
});

test('rejects an unknown room, a past date, and guests over capacity', async () => {
  const { app } = fixture();
  const unknownRoom = await postBooking(app, userA, 'booking-key-0002', { room_id: randomUUID(), ...stay(), guests: 2 });
  assert.equal(unknownRoom.status, 404); assert.equal(unknownRoom.body.error.code, 'ROOM_NOT_FOUND');
  const past = await postBooking(app, userA, 'booking-key-0003', {
    room_id: roomId, check_in_date: '2020-01-01', check_out_date: '2020-01-03', guests: 2
  });
  assert.equal(past.status, 400); assert.equal(past.body.error.code, 'VALIDATION_ERROR');
  const capacity = await postBooking(app, userA, 'booking-key-0004', { room_id: roomId, ...stay(), guests: 5 });
  assert.equal(capacity.status, 400); assert.equal(capacity.body.error.code, 'GUESTS_EXCEED_CAPACITY');
});

test('a user only lists, reads, and cancels their own bookings', async () => {
  const { app } = fixture();
  const created = await postBooking(app, userA, 'booking-key-0005');
  const mine = await request(app).get('/api/v1/bookings/me').set('Authorization', `Bearer ${token(userB)}`);
  assert.equal(mine.status, 200); assert.equal(mine.body.data.length, 0);
  const detail = await request(app).get(`/api/v1/bookings/${created.body.data.id}`)
    .set('Authorization', `Bearer ${token(userB)}`);
  assert.equal(detail.status, 404); assert.equal(detail.body.error.code, 'BOOKING_NOT_FOUND');
  const cancel = await request(app).post(`/api/v1/bookings/${created.body.data.id}/cancel`)
    .set('Authorization', `Bearer ${token(userB)}`).send({ reason: 'Not mine' });
  assert.equal(cancel.status, 404); assert.equal(cancel.body.error.code, 'BOOKING_NOT_FOUND');
});

test('two concurrent overlapping requests create one confirmed booking and one conflict', async () => {
  const { app, repository } = fixture();
  const results = await Promise.all([postBooking(app, userA, 'concurrent-key-a'), postBooking(app, userB, 'concurrent-key-b')]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(results.find((response) => response.status === 409).body.error.code, 'ROOM_UNAVAILABLE');
  assert.equal(repository.bookings.filter((b) => b.status === 'CONFIRMED').length, 1);
});

test('adjacent stays do not overlap under the half-open range contract', async () => {
  const { app } = fixture();
  const first = await postBooking(app, userA, 'adjacent-key-a');
  const response = await postBooking(app, userB, 'adjacent-key-b', {
    room_id: roomId,
    check_in_date: first.body.data.check_out_date,
    check_out_date: futureDate(7),
    guests: 2
  });
  assert.equal(response.status, 201);
});

test('same Idempotency-Key and payload replays the existing booking', async () => {
  const { app, repository } = fixture();
  const first = await postBooking(app, userA, 'same-request-key');
  const replay = await postBooking(app, userA, 'same-request-key');
  assert.equal(first.status, 201); assert.equal(replay.status, 200);
  assert.equal(replay.headers['idempotency-replayed'], 'true'); assert.equal(replay.body.data.id, first.body.data.id);
  assert.equal(repository.bookings.length, 1);
});

test('same Idempotency-Key with different payload returns 409', async () => {
  const { app } = fixture();
  await postBooking(app, userA, 'different-payload-key');
  const response = await postBooking(app, userA, 'different-payload-key', { room_id: room2Id, ...stay(), guests: 2 });
  assert.equal(response.status, 409); assert.equal(response.body.error.code, 'IDEMPOTENCY_KEY_REUSED');
});

test('notification failure does not roll back a committed booking', async () => {
  const failingDispatcher = { dispatchById: async () => { throw new Error('notification unavailable'); }, retryBatch: async () => [] };
  const { app, repository } = fixture(new FakeRepository(), failingDispatcher);
  const response = await postBooking(app, userA, 'notification-down-key');
  assert.equal(response.status, 201); assert.equal(repository.bookings.length, 1);
  assert.equal(repository.outbox[0].status, 'PENDING');
});

test('reschedules a booking in place, keeps its identity and creates no extra booking or event', async () => {
  const { app, repository } = fixture();
  const created = await postBooking(app, userA, 'reschedule-success-key');
  const original = created.body.data;
  const dates = { check_in_date: futureDate(4), check_out_date: futureDate(6) };

  const response = await postReschedule(app, userA, original.id, dates);

  assert.equal(response.status, 200);
  assert.equal(response.body.data.id, original.id);
  assert.equal(response.body.data.booking_code, original.booking_code);
  assert.deepEqual([response.body.data.check_in_date, response.body.data.check_out_date], [dates.check_in_date, dates.check_out_date]);
  assert.equal(response.body.data.total_price, original.total_price);
  assert.equal(repository.bookings.length, 1);
  assert.equal(repository.outbox.length, 1);
  assert.equal(repository.rescheduleUpdates, 1);
});

test('reschedule returns 404 to another owner and rejects cancelled, checked-in, and expired bookings', async () => {
  const { app, repository } = fixture();
  const created = await postBooking(app, userA, 'reschedule-guards-key');
  const id = created.body.data.id;
  const dates = { check_in_date: futureDate(8), check_out_date: futureDate(10) };

  const otherOwner = await postReschedule(app, userB, id, dates);
  assert.equal(otherOwner.status, 404);
  assert.equal(otherOwner.body.error.code, 'BOOKING_NOT_FOUND');

  repository.bookings[0].status = 'CANCELLED';
  const cancelled = await postReschedule(app, userA, id, dates);
  assert.equal(cancelled.status, 409);
  assert.equal(cancelled.body.error.code, 'BOOKING_NOT_RESCHEDULABLE');
  repository.bookings[0].status = 'CONFIRMED';

  repository.stays.push({ bookingId: id, status: 'CHECKED_IN' });
  const checkedIn = await postReschedule(app, userA, id, dates);
  assert.equal(checkedIn.status, 409);
  assert.equal(checkedIn.body.error.code, 'STAY_ALREADY_ACTIVE');
  repository.stays.length = 0;

  repository.bookings[0].check_in_date = '2020-01-01';
  repository.bookings[0].check_out_date = '2020-01-03';
  const expired = await postReschedule(app, userA, id, dates);
  assert.equal(expired.status, 409);
  assert.equal(expired.body.error.code, 'RESCHEDULE_WINDOW_PASSED');
  assert.equal(repository.rescheduleUpdates, 0);
});

test('reschedule rejects overlapping bookings but allows a range that overlaps the same booking', async () => {
  const { app, repository } = fixture();
  const first = await postBooking(app, userA, 'reschedule-overlap-a', {
    room_id: roomId, check_in_date: futureDate(3), check_out_date: futureDate(5), guests: 2,
  });
  const other = await postBooking(app, userB, 'reschedule-overlap-b', {
    room_id: roomId, check_in_date: futureDate(7), check_out_date: futureDate(9), guests: 2,
  });
  assert.equal(other.status, 201);

  const conflict = await postReschedule(app, userA, first.body.data.id, {
    check_in_date: futureDate(7), check_out_date: futureDate(9),
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error.code, 'ROOM_UNAVAILABLE');
  assert.equal(repository.bookings.length, 2);

  const ownOverlap = await postReschedule(app, userA, first.body.data.id, {
    check_in_date: futureDate(4), check_out_date: futureDate(6),
  });
  assert.equal(ownOverlap.status, 200);
  assert.deepEqual([ownOverlap.body.data.check_in_date, ownOverlap.body.data.check_out_date], [futureDate(4), futureDate(6)]);
});

test('paid booking may move without changing nights; price changes and pending payments are rejected', async () => {
  const { app, repository } = fixture();
  const created = await postBooking(app, userA, 'reschedule-paid-key');
  const id = created.body.data.id;
  repository.bookings[0].payment_status = 'SUCCEEDED';

  const sameNights = await postReschedule(app, userA, id, {
    check_in_date: futureDate(5), check_out_date: futureDate(7),
  });
  assert.equal(sameNights.status, 200);
  assert.equal(sameNights.body.data.total_price, created.body.data.total_price);

  const differentNights = await postReschedule(app, userA, id, {
    check_in_date: futureDate(8), check_out_date: futureDate(11),
  });
  assert.equal(differentNights.status, 409);
  assert.equal(differentNights.body.error.code, 'RESCHEDULE_REQUIRES_PAYMENT_ADJUSTMENT');

  repository.bookings[0].payment_status = 'PENDING';
  const pending = await postReschedule(app, userA, id, {
    check_in_date: futureDate(8), check_out_date: futureDate(10),
  });
  assert.equal(pending.status, 409);
  assert.equal(pending.body.error.code, 'PAYMENT_IN_PROGRESS');
});

test('same-date reschedule is idempotent and invalid date ranges are rejected', async () => {
  const { app, repository } = fixture();
  const created = await postBooking(app, userA, 'reschedule-idempotent-key');
  const dates = { check_in_date: created.body.data.check_in_date, check_out_date: created.body.data.check_out_date };
  const beforeEvents = repository.outbox.length;
  const replay = await postReschedule(app, userA, created.body.data.id, dates);
  assert.equal(replay.status, 200);
  assert.equal(repository.rescheduleUpdates, 0);
  assert.equal(repository.bookings.length, 1);
  assert.equal(repository.outbox.length, beforeEvents);

  const invalid = await postReschedule(app, userA, created.body.data.id, {
    check_in_date: futureDate(8), check_out_date: futureDate(8),
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
  const past = await postReschedule(app, userA, created.body.data.id, {
    check_in_date: '2020-01-01', check_out_date: '2020-01-03',
  });
  assert.equal(past.status, 400);
  assert.equal(past.body.error.code, 'VALIDATION_ERROR');

  const detail = await request(app).get(`/api/v1/bookings/${created.body.data.id}`)
    .set('Authorization', `Bearer ${token(userA)}`);
  const list = await request(app).get('/api/v1/bookings/me')
    .set('Authorization', `Bearer ${token(userA)}`);
  assert.equal(detail.body.data.can_reschedule, true);
  assert.equal(list.body.data[0].can_reschedule, true);
});

test('can_reschedule is false for cancelled, active or completed stays, pending payment and expired window', async () => {
  const { app, repository } = fixture();
  const created = await postBooking(app, userA, 'reschedule-capabilities-key');
  const id = created.body.data.id;
  const detail = async () => request(app).get(`/api/v1/bookings/${id}`).set('Authorization', `Bearer ${token(userA)}`);
  repository.bookings[0].payment_status = 'SUCCEEDED';
  assert.equal((await detail()).body.data.can_reschedule, true);
  repository.bookings[0].payment_status = 'PENDING';
  assert.equal((await detail()).body.data.can_reschedule, false);
  repository.bookings[0].payment_status = 'UNPAID';
  repository.bookings[0].status = 'CANCELLED';
  assert.equal((await detail()).body.data.can_reschedule, false);
  repository.bookings[0].status = 'CONFIRMED';
  repository.stays.push({ bookingId: id, status: 'CHECKED_IN' });
  assert.equal((await detail()).body.data.can_reschedule, false);
  repository.stays[0].status = 'CHECKED_OUT';
  assert.equal((await detail()).body.data.can_reschedule, false);
  repository.stays.length = 0;
  repository.bookings[0].check_in_date = '2020-01-01';
  assert.equal((await detail()).body.data.can_reschedule, false);
});

test('cancelling a booking releases its date range and stores the reason', async () => {
  const { app, repository } = fixture();
  const first = await postBooking(app, userA, 'cancel-release-key-a');
  const cancelled = await request(app).post(`/api/v1/bookings/${first.body.data.id}/cancel`)
    .set('Authorization', `Bearer ${token(userA)}`).send({ reason: 'Plans changed' });
  assert.equal(cancelled.status, 200); assert.equal(cancelled.body.data.status, 'CANCELLED');
  assert.equal(cancelled.body.data.cancel_reason, 'Plans changed');
  const second = await postBooking(app, userB, 'cancel-release-key-b');
  assert.equal(second.status, 201);
  assert.equal(repository.bookings.filter((b) => b.status === 'CONFIRMED').length, 1);
});

test('customer cancellation cutoff is before, at, and after 14:00 Vietnam time on the previous day', () => {
  assert.equal(cancellationDeadline('2028-06-10').toISOString(), '2028-06-09T07:00:00.000Z');
  assert.equal(canCancel('2028-06-10', new Date('2028-06-09T06:59:59.999Z')), true);
  assert.equal(canCancel('2028-06-10', new Date('2028-06-09T07:00:00.000Z')), true);
  assert.equal(canCancel('2028-06-10', new Date('2028-06-09T07:00:00.001Z')), false);
});

test('admin cancellation requires a reason', async () => {
  const { app } = fixture();
  const created = await postBooking(app, userA, 'admin-cancel-key');
  const missingReason = await request(app).post(`/api/v1/admin/bookings/${created.body.data.id}/cancel`)
    .set('Authorization', `Bearer ${token(userB, 'ADMIN')}`).send({});
  assert.equal(missingReason.status, 400);
  const cancelled = await request(app).post(`/api/v1/admin/bookings/${created.body.data.id}/cancel`)
    .set('Authorization', `Bearer ${token(userB, 'ADMIN')}`).send({ reason: 'Operational issue' });
  assert.equal(cancelled.status, 200); assert.equal(cancelled.body.data.status, 'CANCELLED');
});

test('can_reschedule is false for discounted bookings and rescheduling to new dates fails cleanly with BOOKING_DISCOUNT_LOCKED', async () => {
  const { app, repository } = fixture();
  const created = await postBooking(app, userA, 'reschedule-discount-lock-key');
  const booking = repository.bookings[0];
  booking.pricing_snapshot = {
    promotionId: '44444444-4444-4444-8444-444444444444',
    promotionName: 'Summer 10%',
    originalAmount: booking.total_price,
    discountAmount: 20,
    finalAmount: booking.total_price - 20,
  };
  booking.promotion_id = booking.pricing_snapshot.promotionId;

  const detail = await request(app).get(`/api/v1/bookings/${booking.id}`).set('Authorization', `Bearer ${token(userA)}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.can_reschedule, false);

  const sameDates = await postReschedule(app, userA, booking.id, {
    check_in_date: booking.check_in_date,
    check_out_date: booking.check_out_date,
  });
  assert.equal(sameDates.status, 200);
  assert.equal(repository.rescheduleUpdates, 0);

  const changed = await postReschedule(app, userA, booking.id, {
    check_in_date: futureDate(8),
    check_out_date: futureDate(10),
  });
  assert.equal(changed.status, 409);
  assert.equal(changed.body.error.code, 'BOOKING_DISCOUNT_LOCKED');
  assert.equal(repository.rescheduleUpdates, 0);
});

test('admin endpoints reject a regular user', async () => {
  const { app } = fixture();
  const response = await request(app).get('/api/v1/admin/bookings').set('Authorization', `Bearer ${token(userA)}`);
  assert.equal(response.status, 403); assert.equal(response.body.error.code, 'FORBIDDEN');
});
