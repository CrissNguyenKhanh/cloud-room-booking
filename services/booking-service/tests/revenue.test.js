import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';

const config = { serviceName: 'booking-service', jwtSecret: randomUUID(), jwtIssuer: 'revenue-suite',
  jwtAudience: 'revenue-suite', nodeEnv: 'production' };
const authorization = (role, status = 'ACTIVE') => 'Bearer ' + jwt.sign({ role, status }, config.jwtSecret, {
  issuer: config.jwtIssuer, audience: config.jwtAudience, subject: randomUUID(), expiresIn: '2m',
});
const path = '/api/v1/reports/revenue';
const range = { from: '2042-01-01', to: '2042-01-03', timezone: 'Asia/Ho_Chi_Minh', granularity: 'day' };
const bucket = (fields) => ({
  scope: 'current', from: range.from, to: '2042-01-02', gross_amount: '0', payment_count: '0',
  refunded_amount: '0', refund_count: '0', booking_count: '0', original_amount: '0',
  discount_amount: '0', final_amount: '0', completed_count: '0', uncollected_amount: '0', ...fields,
});

function harness(rows = []) {
  const reads = [];
  const app = createApp({
    config,
    pool: { async query(sql, params) { reads.push({ sql, params }); return { rows }; } },
    identityClient: { async assertActive() { return { status: 'ACTIVE' }; } },
  });
  const get = (filters = range, role = 'MANAGER') => request(app).get(path).query(filters)
    .set('Authorization', authorization(role));
  return { reads, app, get };
}

test('reports.read route mirrors Platform boundaries and applies tracing and no-store', async () => {
  const { app, get, reads } = harness();
  await request(app).get(path).query(range).set('X-Request-Id', 'public-revenue-unit')
    .expect('X-Request-Id', 'public-revenue-unit').expect('Cache-Control', 'no-store').expect(401);
  for (const role of ['CUSTOMER', 'USER', 'RECEPTIONIST', 'HOUSEKEEPING', 'SUPPORT']) {
    const { body } = await get(range, role).set('X-Request-Id', 'forbidden-revenue-unit')
      .expect('Cache-Control', 'no-store').expect(403);
    assert.equal(body.error.code, 'FORBIDDEN');
    assert.equal(body.request_id, 'forbidden-revenue-unit');
  }
  for (const role of ['GUEST', 'UNKNOWN']) {
    const res = await get(range, role).set('X-Request-Id', 'invalid-role-revenue-unit')
      .expect('Cache-Control', 'no-store').expect(401);
    assert.equal(res.body.error.code, 'INVALID_TOKEN');
    assert.equal(res.body.request_id, 'invalid-role-revenue-unit');
  }
  await request(app).get(path).query(range).set('Authorization', authorization('ADMIN', 'LOCKED')).expect(403);
  await request(app).post(path).set('Authorization', authorization('ADMIN')).expect(404);
  await request(app).get('/api/v1/manager/revenue').set('Authorization', authorization('ADMIN')).expect(404);
  assert.equal(reads.length, 0);
  await get(range, 'MANAGER').expect('Cache-Control', 'no-store').expect(200);
  await get(range, 'ADMIN').expect(200);
  assert.equal(reads.length, 2);
});

test('rejects malformed, duplicate, inverted, overlong or unknown query parameters', async () => {
  const { get, reads } = harness();
  for (const input of [
    {}, { ...range, from: '2042-02-29' }, { ...range, from: '1899-12-31' },
    { ...range, from: '2042-01-01T00:00:00+07:00' }, { ...range, to: '2042-01-01' },
    { ...range, to: '2041-12-31' }, { ...range, to: '2043-01-03' },
    { ...range, timezone: 'UTC' }, { ...range, granularity: 'week' },
    { ...range, from: [range.from, range.from] }, { ...range, mock: 'true' },
  ]) {
    const { body } = await get(input).expect(400);
    assert.equal(body.error.code, 'VALIDATION_ERROR');
  }
  assert.equal(reads.length, 0);
  await get({ ...range, to: '2043-01-02', granularity: 'month' }).expect(200);
  assert.deepEqual(reads[0].params, [range.from, '2043-01-02', '2040-12-31', range.timezone, 'month']);
});

test('one parameterized statement and exact gross, refund, negative net, average and percent', async () => {
  const { get, reads } = harness([
    bucket({ gross_amount: '9007199254740993', payment_count: '2', refund_count: '1', refunded_amount: '9007199254741003',
      booking_count: '1', original_amount: '120', discount_amount: '20', final_amount: '100', completed_count: '2', uncollected_amount: '30' }),
    bucket({ from: '2042-01-02', to: '2042-01-03', refunded_amount: '3', refund_count: '1' }),
    bucket({ scope: 'previous', gross_amount: '20', payment_count: '1' }),
  ]);
  const { body: { data } } = await get().expect(200);
  assert.equal(reads.length, 1);
  assert.match(reads[0].sql.trim(), /^WITH ranges/);
  assert.ok(!/\b(?:INSERT|UPDATE|DELETE|invoices|loyalty_point_transactions)\b/i.test(reads[0].sql));
  assert.deepEqual(reads[0].params, [range.from, range.to, '2041-12-30', range.timezone, 'day']);
  assert.deepEqual(data.summary, {
    cash: { gross_amount: '9007199254740993', refunded_amount: '9007199254741006', net_amount: '-13',
      payment_count: '2', refund_count: '2', average_payment_amount: '4503599627370497' },
    bookings: { booking_count: '1', original_amount: '120', discount_amount: '20', final_amount: '100' },
    services: { completed_count: '2', uncollected_amount: '30' },
  });
  assert.deepEqual(data.comparison, { net_change_amount: '-33', net_change_percent: '-165.00' });
  assert.equal(data.series.length, 2);
  assert.equal(data.series[1].cash.net_amount, '-3');
  assert.deepEqual(data.previous.range, { from: '2041-12-30', to: range.from });
});

test('zero previous-period net yields no percentage and negative prior uses absolute base', async () => {
  const zero = harness([bucket({ refunded_amount: '7', refund_count: '1' })]);
  const { body: { data: first } } = await zero.get().expect(200);
  assert.deepEqual(first.comparison, { net_change_amount: '-7', net_change_percent: null });
  assert.equal(first.summary.cash.average_payment_amount, '0');
  const negative = harness([bucket({ scope: 'previous', refunded_amount: '7', refund_count: '1' })]);
  const { body: { data: second } } = await negative.get().expect(200);
  assert.deepEqual(second.comparison, { net_change_amount: '7', net_change_percent: '100.00' });
});
