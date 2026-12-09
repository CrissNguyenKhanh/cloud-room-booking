import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { ServiceOrderRepository } from '../src/modules/commerce/service-order-repository.js';

const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const bookingId = '11111111-1111-4111-8111-111111111111';
const serviceId = '22222222-2222-4222-8222-222222222222';
const key = 'test-service-order';
const body = { booking_id: bookingId, service_id: serviceId, quantity: 2 };
const config = { nodeEnv: 'test', serviceName: 'booking-service', frontendOrigin: 'http://localhost:5173',
  jwtSecret: randomBytes(32).toString('hex'), jwtIssuer: 'order-tests', jwtAudience: 'booking-tests' };

function token(role = 'CUSTOMER', sub = owner, expiresIn = '1m') {
  return jwt.sign({ role, status: 'ACTIVE' }, config.jwtSecret, {
    subject: sub, audience: config.jwtAudience, issuer: config.jwtIssuer, expiresIn
  });
}

function fixture() {
  const calls = [];
  const orders = new Map();
  const conditions = { wired: true, booking: 'CONFIRMED', withinDate: true, service: 'AVAILABLE',
    price: 120000, name: 'Dịch vụ mẫu', concurrentWinner: false };
  const pool = {};
  const snapshot = (input) => ({ id: randomUUID(), ...input, service_name: conditions.name,
    unit_price: conditions.price, total_amount: conditions.price * input.quantity, currency: 'VND',
    status: 'PLACED', created_at: new Date().toISOString() });
  const repository = {
    findByKey: async (_db, userId, idempotencyKey) => {
      calls.push('lookup');
      return orders.get(JSON.stringify([userId, idempotencyKey]));
    },
    lockOwnedBooking: async (_db, id, userId) => {
      calls.push('booking lock');
      return id === bookingId && userId === owner && conditions.booking ? { status: conditions.booking } : null;
    },
    lockService: async (_db, id) => {
      calls.push('service lock');
      return id === serviceId && conditions.service ? { status: conditions.service } : null;
    },
    insert: async (_db, userId, idempotencyKey, input) => {
      calls.push('insert');
      if (!conditions.withinDate) return null;
      const row = snapshot(input);
      orders.set(JSON.stringify([userId, idempotencyKey]), row);
      return conditions.concurrentWinner ? null : row;
    },
    findOwned: async (id, userId) => {
      for (const [scope, order] of orders) {
        if (JSON.parse(scope)[0] === userId && order.id === id) return order;
      }
      return null;
    }
  };
  const app = createApp({ pool, config, repository: { transaction: async (work) => work(pool) }, serviceOrderRepository: repository });
  return { app, calls, orders, conditions };
}

function post(app, opts = {}) {
  const req = request(app).post('/api/v1/services/orders').set('X-Request-Id', 'service-order-tests');
  if (opts.jwt !== null) req.set('Authorization', `Bearer ${opts.jwt ?? token()}`);
  if (opts.key !== null) req.set('Idempotency-Key', opts.key ?? key);
  return req.send(opts.body ?? body);
}

function get(app, id, jwtValue = token()) {
  return request(app).get(`/api/v1/services/orders/${id}`).set('Authorization', `Bearer ${jwtValue}`);
}

test('creates an authoritative service order and locks booking before catalog', async () => {
  const { app, calls, orders } = fixture();
  const response = await post(app).expect(201).expect('X-Request-Id', 'service-order-tests').expect('Cache-Control', 'no-store');
  assert.deepEqual(calls, ['lookup', 'booking lock', 'lookup', 'service lock', 'insert']);
  assert.equal(orders.size, 1);
  assert.deepEqual(Object.keys(response.body.data).sort(),
    ['id', 'booking_id', 'service_id', 'service_name', 'quantity', 'unit_price', 'total_amount', 'currency', 'status', 'created_at'].sort());
  assert.equal(response.body.data.total_amount, 240000);
  assert.equal(response.body.data.currency, 'VND');
  assert.equal(response.body.data.status, 'PLACED');
});

test('accepts CUSTOMER, legacy USER and ADMIN but rejects missing, expired, invalid subject and staff', async () => {
  const { app, orders } = fixture();
  for (const role of ['CUSTOMER', 'USER', 'ADMIN']) {
    await post(app, { jwt: token(role), key: key + role }).expect(201);
  }
  await post(app, { jwt: null }).expect(401);
  await post(app, { jwt: token('CUSTOMER', owner, -1) }).expect(401);
  await post(app, { jwt: token('CUSTOMER', 'bad-subject') }).expect(401);
  for (const role of ['RECEPTIONIST', 'MANAGER', 'HOUSEKEEPING', 'SUPPORT']) {
    await post(app, { jwt: token(role) }).expect(403);
  }
  await post(app, { jwt: token('ADMIN', other), key: 'another-admin' }).expect(404);
  assert.equal(orders.size, 3);
});

test('conceals booking ownership and refuses cancelled bookings or checkout cutoff', async () => {
  const { app, conditions, orders } = fixture();
  const missing = await post(app, { body: { ...body, booking_id: randomUUID() } }).expect(404);
  const nonOwner = await post(app, { jwt: token('CUSTOMER', other) }).expect(404);
  assert.equal(missing.body.error.code, 'BOOKING_NOT_FOUND');
  assert.deepEqual(nonOwner.body, missing.body);
  conditions.booking = 'CANCELLED';
  assert.equal((await post(app).expect(409)).body.error.code, 'BOOKING_NOT_ELIGIBLE');
  conditions.booking = 'CONFIRMED';
  conditions.withinDate = false;
  assert.equal((await post(app).expect(409)).body.error.code, 'BOOKING_NOT_ELIGIBLE');
  assert.equal(orders.size, 0);
});

test('rejects unavailable/missing services and invalid or forged body fields', async () => {
  const { app, conditions, orders } = fixture();
  assert.equal((await post(app, { body: { ...body, service_id: randomUUID() } }).expect(404)).body.error.code,
    'SERVICE_NOT_FOUND');
  conditions.service = 'UNAVAILABLE';
  assert.equal((await post(app).expect(409)).body.error.code, 'SERVICE_UNAVAILABLE');
  for (const invalid of [
    { quantity: 0 }, { quantity: 11 }, { quantity: 1.5 }, { quantity: '2' }, { price: 0 },
    { unit_price: 0 }, { total_amount: 0 }, { currency: 'USD' }, { status: 'PLACED' }, { user_id: other }
  ]) {
    assert.equal((await post(app, { body: { ...body, ...invalid } }).expect(400)).body.error.code, 'VALIDATION_ERROR');
  }
  await post(app, { key: null }).expect(400);
  assert.equal(orders.size, 0);
});

test('holds the committed snapshot on replay and owner reads after eligibility and catalog change', async () => {
  const { app, conditions, orders, calls } = fixture();
  conditions.price = 0;
  const { body: { data: saved } } = await post(app).expect(201);
  assert.equal(saved.total_amount, 0);
  conditions.price = 2_147_483_647;
  const high = await post(app, { key: 'price-upper-limit', body: { ...body, quantity: 10 } }).expect(201);
  assert.equal(high.body.data.total_amount, 21_474_836_470);
  conditions.service = 'UNAVAILABLE';
  conditions.name = 'Tên mới';
  conditions.booking = 'CANCELLED';
  calls.length = 0;
  const replayed = await post(app).expect(200).expect('Idempotency-Replayed', 'true');
  assert.deepEqual(replayed.body.data, saved);
  assert.deepEqual(calls, ['lookup']);
  for (const difference of [{ quantity: 1 }, { service_id: randomUUID() }, { booking_id: randomUUID() }]) {
    assert.equal((await post(app, { body: { ...body, ...difference } }).expect(409)).body.error.code, 'IDEMPOTENCY_KEY_REUSED');
  }
  assert.equal(orders.size, 2);
  await get(app, saved.id).expect(200, { data: saved }).expect('Cache-Control', 'no-store');
  await get(app, saved.id, token('ADMIN', other)).expect(404);
  await get(app, saved.id, token('HOUSEKEEPING')).expect(403);
  await get(app, randomUUID()).expect(404);
});

test('reads a concurrent winner in a new lookup after insert returns no row', async () => {
  const { app, conditions, calls, orders } = fixture();
  conditions.concurrentWinner = true;
  const response = await post(app).expect(200).expect('Idempotency-Replayed', 'true');
  assert.deepEqual(calls, ['lookup', 'booking lock', 'lookup', 'service lock', 'insert', 'lookup']);
  assert.equal(orders.size, 1);
  assert.equal(response.body.data.id, [...orders.values()][0].id);
});

test('repository uses ownership predicates, locks and the PostgreSQL cutoff with an atomic snapshot insert', async () => {
  const seen = [];
  const db = { query: async (sql, values) => { seen.push({ sql, values }); return { rows: [] }; } };
  const repo = new ServiceOrderRepository(db);
  await repo.lockOwnedBooking(db, bookingId, owner);
  await repo.lockService(db, serviceId);
  await repo.insert(db, owner, key, body);
  await repo.findOwned(bookingId, owner);
  assert.match(seen[0].sql, /WHERE b\.id = \$1 AND b\.user_id = \$2 FOR UPDATE OF b/);
  assert.match(seen[0].sql, /stay|booking\.stays/);
  assert.match(seen[0].sql, /CHECKED_OUT/);
  assert.match(seen[1].sql, /FOR SHARE/);
  assert.match(seen[2].sql, /s\.price, s\.currency/);
  assert.match(seen[2].sql, /b\.check_out_date > \(clock_timestamp\(\) AT TIME ZONE 'Asia\/Ho_Chi_Minh'\)::date/);
  assert.match(seen[2].sql, /ON CONFLICT \(user_id, idempotency_key\) DO NOTHING/);
  assert.deepEqual(seen[2].values, [bookingId, serviceId, owner, 2, key]);
  assert.match(seen[3].sql, /WHERE id = \$1 AND user_id = \$2/);
});
