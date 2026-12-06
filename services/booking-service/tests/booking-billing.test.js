import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { summarizeBookingBilling } from '../src/modules/commerce/booking-billing.js';

const booking = randomUUID();
const owner = randomUUID();
const other = randomUUID();
const config = {
  serviceName: 'booking-service', jwtSecret: randomUUID(),
  jwtIssuer: 'billing-test', jwtAudience: 'billing-test', nodeEnv: 'test',
};
const fixture = {
  booking_id: booking, booking_status: 'CONFIRMED', booked_amount: '100000',
  successful_payment: null, items: [],
};
const item = (unit_price = '50000', quantity = 2) => ({
  id: randomUUID(), service_name: 'Bữa sáng lúc đặt', unit_price, quantity,
  total_amount: String(BigInt(unit_price) * BigInt(quantity)),
});

test('billing preserves unpaid room, zero lines and cancelled room reference', () => {
  const unpaid = summarizeBookingBilling(fixture);
  assert.deepEqual(unpaid.room, { booked_amount: 100000, charged_amount: 100000,
    paid_amount: 0, due_amount: 100000, status: 'UNPAID' });
  assert.deepEqual(unpaid.services, { items: [], charged_amount: 0, paid_amount: 0, due_amount: 0, status: 'NOT_DUE' });
  const cancelled = summarizeBookingBilling({ ...fixture, booking_status: 'CANCELLED', items: [item('0'), item('1', 1)] });
  assert.deepEqual(cancelled.room, { booked_amount: 100000, charged_amount: 0, paid_amount: 0, due_amount: 0, status: 'NOT_DUE' });
  assert.deepEqual(cancelled.services.items.map((line) => line.total_amount), [0, 1]);
  assert.deepEqual(cancelled.totals, { charged_amount: 1, paid_amount: 0, due_amount: 1 });
});

test('completed service charges use order snapshots and remain unpaid after room payment', () => {
  const first = item(), second = item('15000', 1);
  const summary = summarizeBookingBilling({ ...fixture, successful_payment: '100000', items: [first, second] });
  assert.equal(summary.room.status, 'PAID');
  assert.equal(summary.services.status, 'UNPAID');
  assert.equal(summary.services.paid_amount, 0);
  assert.deepEqual(summary.services.items[0], { ...first, unit_price: 50000, total_amount: 100000 });
  assert.deepEqual(summary.totals, { charged_amount: 215000, paid_amount: 100000, due_amount: 115000 });
});

test('rejects inconsistent or out-of-range money without rounding', () => {
  for (const row of [
    { ...fixture, booked_amount: '-1' },
    { ...fixture, booked_amount: '9007199254740992' },
    { ...fixture, booked_amount: '9007199254740991', items: [item('1', 1)] },
    { ...fixture, successful_payment: '99999' },
    { ...fixture, items: [{ ...item(), total_amount: '19999' }] },
  ]) assert.throws(() => summarizeBookingBilling(row), { status: 409, code: 'BILLING_DATA_INVALID' });
  assert.equal(summarizeBookingBilling({ ...fixture, booked_amount: '9007199254740991' }).totals.due_amount, Number.MAX_SAFE_INTEGER);
});

test('GET summary enforces owner and staff roles and projects only billing fields', async () => {
  const select = [];
  const app = createApp({ config, pool: { async query(sql, params) {
    select.push({ sql, params });
    const [id, user] = params;
    if (id === broken) throw Object.assign(new Error('SQL diagnostic'), { code: '42P01' });
    return { rows: id === booking && (user === owner || user === null) ? [fixture] : [] };
  } } });
  const broken = randomUUID();
  const bearer = (id, role) => 'Bearer ' + jwt.sign({ role, status: 'ACTIVE' }, config.jwtSecret,
    { subject: id, issuer: config.jwtIssuer, audience: config.jwtAudience, expiresIn: '2m' });
  const own = `/api/v1/payments/bookings/${booking}/summary`;
  const staff = `/api/v1/payments/staff/bookings/${booking}/summary`;
  const auth = (url, id, role) => request(app).get(url).set('Authorization', bearer(id, role));
  await request(app).get(own).expect(401);
  await auth(own, 'invalid-subject', 'USER').expect(401);
  await auth(own.replace(booking, 'bad'), owner, 'CUSTOMER').expect(400);
  await auth(own, owner, 'MANAGER').expect(403);
  await auth(staff, owner, 'SUPPORT').expect(403);
  await auth(staff, owner, 'USER').expect(403);
  await auth(staff, owner, 'HOUSEKEEPING').expect(403);
  await request(app).post(own).set('Authorization', bearer(owner, 'USER')).send({ total: 1 }).expect(404);
  assert.equal(select.length, 0);
  const foreign = await auth(own, other, 'ADMIN').set('X-Request-Id', 'billing-scope').expect(404);
  const missing = await auth(own.replace(booking, randomUUID()), owner, 'CUSTOMER').expect(404);
  assert.equal(foreign.body.error.code, 'BOOKING_NOT_FOUND');
  assert.deepEqual(foreign.body.error, missing.body.error);
  assert.equal(foreign.headers['x-request-id'], 'billing-scope');
  const result = await auth(own + '?paid_amount=1', owner, 'USER').expect('Cache-Control', 'no-store').expect(200);
  assert.equal(result.body.data.totals.paid_amount, 0);
  assert.deepEqual(Object.keys(result.body.data).sort(), ['booking_id', 'currency', 'room', 'services', 'totals']);
  assert.deepEqual(select.at(-1).params, [booking, owner]);
  for (const role of ['RECEPTIONIST', 'MANAGER', 'ADMIN']) {
    assert.deepEqual((await auth(staff, other, role).expect(200)).body.data, result.body.data);
    assert.deepEqual(select.at(-1).params, [booking, null]);
  }
  const failed = await auth(own.replace(booking, broken), owner, 'USER').expect('Cache-Control', 'no-store').expect(500);
  assert.equal(failed.body.error.code, 'INTERNAL_ERROR');
  assert.ok(!JSON.stringify(failed.body).includes('SQL diagnostic'));
});
