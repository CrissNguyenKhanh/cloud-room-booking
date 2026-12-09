import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { ServiceOrderManagementRepository } from '../src/modules/commerce/service-order-management-repository.js';

const id = '11111111-1111-4111-8111-111111111111';
const booking = '22222222-2222-4222-8222-222222222222';
const service = '33333333-3333-4333-8333-333333333333';
const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const staff = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const base = '/api/v1/services/orders';
const config = { serviceName: 'booking-service', nodeEnv: 'test', frontendOrigin: 'http://localhost:5173',
  jwtSecret: randomBytes(32).toString('hex'), jwtIssuer: 'commerce-tests', jwtAudience: 'booking-tests' };
const now = '2026-12-06T11:00:00.000Z';

function token(role, subject = staff) {
  return jwt.sign({ role, status: 'ACTIVE' }, config.jwtSecret, {
    subject, issuer: config.jwtIssuer, audience: config.jwtAudience, expiresIn: '1m'
  });
}
function authorized(req, role = 'RECEPTIONIST', user = staff) {
  return req.set('Authorization', `Bearer ${token(role, user)}`).set('X-Request-Id', 'ordering-004-test');
}
function fixture() {
  const calls = [];
  const audit = new Map();
  const order = { id, booking_id: booking, service_id: service, service_name: 'Bữa sáng',
    quantity: 2, unit_price: 100000, total_amount: 200000, currency: 'VND', status: 'PLACED', created_at: now,
    booking_code: 'BK-MGMT', user_id: owner, booking_status: 'CONFIRMED', version: 0, status_changed_at: null };
  const settings = { eligible: true, failAudit: false };
  let tail = Promise.resolve();
  const page = (q, data) => ({ data, meta: { page: q.page, limit: q.limit, total: data.length } });
  function own() {
    const { booking_code, user_id, booking_status, version, status_changed_at, ...visible } = order;
    return visible;
  }
  const pool = {};
  const repository = {
    transaction(work) {
      const result = tail.then(() => work(pool));
      tail = result.catch(() => undefined);
      return result;
    }
  };
  const serviceOrderManagementRepository = {
    listOwn: async (user, q) => { calls.push(['own', user, q]); return page(q, user === owner ? [own()] : []); },
    listStaff: async (q) => { calls.push(['staff', q]); return page(q, [order]); },
    detail: async (requested) => requested === id
      ? { ...order, booking_eligible: settings.eligible, history: [...audit.values()] } : null,
    bookingId: async (_db, requested) => requested === id ? booking : null,
    lockBooking: async () => { calls.push('booking lock'); },
    lockOrder: async () => { calls.push('order lock'); return order; },
    replay: async (_db, _id, key) => { calls.push('replay'); return audit.get(key); },
    bookingEligible: async () => settings.eligible,
    transition: async (_db, { id: order_id, from: from_status, to: to_status, version: from_version, actor: actor_user_id, key, reason }) => {
      if (settings.failAudit) throw new Error('audit unavailable');
      const event = { order_id, from_status, to_status, from_version, actor_user_id, reason, changed_at: now };
      audit.set(key, event);
      Object.assign(order, { status: to_status, version: from_version + 1, status_changed_at: now });
      return event;
    }
  };
  const serviceOrderRepository = {
    findOwned: async (requested, user) => requested === id && user === owner ? own() : null,
    findByKey: async (_db, user) => user === owner ? own() : null
  };
  const app = createApp({ pool, config, repository, serviceOrderManagementRepository, serviceOrderRepository });
  return { app, order, audit, settings, calls };
}
function act(app, status, expected_version, key = 'transition-key', options = {}) {
  return authorized(request(app).post(`${base}/manage/${id}/transitions`), options.role, options.actor)
    .set('Idempotency-Key', key).send({ status, expected_version, ...options.body });
}

test('staff roles, ownership and request ID stay scoped to each route', async () => {
  const { app } = fixture();
  await request(app).get(base + '/manage').expect(401);
  for (const role of ['RECEPTIONIST', 'MANAGER', 'ADMIN']) await authorized(request(app).get(base + '/manage'), role).expect(200);
  for (const role of ['CUSTOMER', 'USER', 'SUPPORT', 'HOUSEKEEPING']) {
    await authorized(request(app).get(base + '/manage'), role).expect(403);
    await act(app, 'CONFIRMED', 0, 'forbidden-action', { role }).expect(403);
  }
  const own = await authorized(request(app).get(base), 'USER', owner).expect(200).expect('Cache-Control', 'no-store');
  assert.equal(own.body.data.length, 1);
  assert.equal(own.body.data[0].user_id, undefined);
  await authorized(request(app).get(base), 'CUSTOMER', staff).expect(200, { data: [], meta: { page: 1, limit: 20, total: 0 } });
  await authorized(request(app).get(base + '/' + id), 'ADMIN', staff).expect(404);
  const missing = await authorized(request(app).get(base + '/manage/44444444-4444-4444-8444-444444444444')).expect(404);
  assert.equal(missing.body.request_id, 'ordering-004-test');
});

test('staff filtering forwards bounded search, dates, status and pagination; query is strict', async () => {
  const { app, calls } = fixture();
  await authorized(request(app).get(base + '/manage').query({
    q: ' BK ', status: 'PLACED', from: '2026-12-01', to: '2026-12-06', page: 2, limit: 4
  })).expect(200);
  assert.deepEqual(calls.at(-1), ['staff', { q: 'BK', status: 'PLACED', from: '2026-12-01', to: '2026-12-06', page: 2, limit: 4 }]);
  for (const query of [{ from: '2026-02-30' }, { from: '2026-12-05', to: '2026-12-01' }, { limit: 51 }, { user_id: owner }]) {
    await authorized(request(app).get(base + '/manage').query(query)).expect(400);
  }
});

test('state chain, audit projection, terminal protection and replay preserve original event', async () => {
  const { app, audit, calls } = fixture();
  await act(app, 'COMPLETED', 0).expect(409);
  const accepted = await act(app, 'CONFIRMED', 0, 'accepted-key').expect(201);
  assert.deepEqual(calls.slice(-3), ['booking lock', 'order lock', 'replay']);
  assert.equal(accepted.body.data.actor_user_id, staff);
  assert.equal(accepted.body.data.changed_at, now);
  await act(app, 'IN_PROGRESS', 1, 'started-key').expect(201);
  await act(app, 'COMPLETED', 2, 'completed-key').expect(201);
  await act(app, 'CANCELLED', 3, 'cancel-after', { body: { reason: 'Quá trễ' } }).expect(409);
  await act(app, 'CONFIRMED', 0, 'accepted-key').expect(200, accepted.body).expect('Idempotency-Replayed', 'true');
  const mismatch = await act(app, 'IN_PROGRESS', 1, 'accepted-key').expect(409);
  assert.equal(mismatch.body.error.code, 'IDEMPOTENCY_KEY_REUSED');
  assert.equal(audit.size, 3);
  const detail = await authorized(request(app).get(base + '/manage/' + id)).expect(200);
  assert.equal(detail.body.data.booking_code, 'BK-MGMT');
  assert.equal(detail.body.data.user_id, owner);
  assert.deepEqual(detail.body.data.allowed_transitions, []);
  assert.equal(detail.body.data.history.length, 3);
});

test('eligibility and reason rules allow safe cancellation or finish started work', async () => {
  const { app, order, settings } = fixture();
  settings.eligible = false;
  const result = await act(app, 'CONFIRMED', 0).expect(409);
  assert.equal(result.body.error.code, 'BOOKING_NOT_ELIGIBLE');
  await act(app, 'CANCELLED', 0).expect(400);
  const cancelled = await act(app, 'CANCELLED', 0, 'cancelled-key', { body: { reason: '  Không đủ điều kiện  ' } }).expect(201);
  assert.equal(cancelled.body.data.reason, 'Không đủ điều kiện');
  assert.equal(order.total_amount, 200000);
  const started = fixture();
  await act(started.app, 'CONFIRMED', 0, 'prepare-key').expect(201);
  await act(started.app, 'IN_PROGRESS', 1, 'go-start-key').expect(201);
  started.settings.eligible = false;
  await act(started.app, 'COMPLETED', 2, 'finish-key').expect(201);
});

test('serialized competing version has one winner, fake audit failure does not update', async () => {
  const { app, audit, order, settings } = fixture();
  const responses = await Promise.all([
    act(app, 'CONFIRMED', 0, 'competing-accept'),
    act(app, 'CANCELLED', 0, 'competing-cancel', { body: { reason: 'Khách đổi kế hoạch' } })
  ]);
  assert.deepEqual(responses.map((res) => res.status).sort(), [201, 409]);
  assert.equal(responses.find((res) => res.status === 409).body.error.code, 'SERVICE_ORDER_VERSION_CONFLICT');
  assert.equal(order.version, 1);
  assert.equal(audit.size, 1);
  const rollback = fixture();
  rollback.settings.failAudit = true;
  await act(rollback.app, 'CONFIRMED', 0).expect(500);
  assert.equal(rollback.order.status, 'PLACED');
  assert.equal(rollback.audit.size, 0);
  assert.equal(settings.failAudit, false);
});

test('003 replay remains the placement snapshot while own GET observes current status', async () => {
  const { app } = fixture();
  await act(app, 'CONFIRMED', 0, 'accepted-key').expect(201);
  const receipt = await authorized(request(app).get(base + '/' + id), 'USER', owner).expect(200);
  assert.equal(receipt.body.data.status, 'CONFIRMED');
  const replay = await authorized(request(app).post(base), 'USER', owner).set('Idempotency-Key', 'placement-key')
    .send({ booking_id: booking, service_id: service, quantity: 2 }).expect(200);
  assert.equal(replay.body.data.status, 'PLACED');
  assert.equal(replay.body.data.total_amount, 200000);
});

test('SQL combines guarded update and audit, uses typed search/filter and stable pagination', async () => {
  const statements = [];
  const db = { query: async (sql, args) => { statements.push({ sql, args }); return { rows: [{ data: [], total: 0 }] }; } };
  const repo = new ServiceOrderManagementRepository(db);
  await repo.listStaff({ page: 2, limit: 10, q: '%literal', from: '2026-11-01' });
  await repo.transition(db, { id, from: 'PLACED', to: 'CONFIRMED', version: 0, actor: staff, key: 'sql-test-key' });
  assert.match(statements[0].sql, /strpos\(lower\(b.booking_code\), lower\(\$2\)\)/);
  assert.match(statements[0].sql, /ORDER BY created_at DESC, id DESC/);
  assert.deepEqual(statements[0].args, [undefined, '%literal', '2026-11-01', undefined, 10, 10]);
  assert.match(statements[1].sql, /WITH changed AS/);
  assert.match(statements[1].sql, /WHERE id = \$1 AND status = \$2 AND version = \$4/);
  assert.match(statements[1].sql, /INSERT INTO booking.service_order_transitions/);
});
