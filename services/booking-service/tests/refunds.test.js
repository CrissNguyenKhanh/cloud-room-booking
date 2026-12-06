import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { summarizeBookingBilling } from '../src/modules/commerce/booking-billing.js';

const config = {
  serviceName: 'booking-service', jwtSecret: randomUUID(),
  jwtIssuer: 'refund-unit', jwtAudience: 'refund-unit', nodeEnv: 'test',
};
const booking = randomUUID();
const payment = randomUUID();
const owner = randomUUID();
const foreign = randomUUID();
const auth = (id, role) => 'Bearer ' + jwt.sign({ role, status: 'ACTIVE' }, config.jwtSecret, {
  subject: id, issuer: config.jwtIssuer, audience: config.jwtAudience, expiresIn: '2m',
});
const staffPath = '/api/v1/refunds/staff/payments';
const refund = { id: randomUUID(), payment_id: payment, booking_id: booking, amount: '120000',
  status: 'SUCCEEDED', currency: 'VND', provider: 'MOCK', actor_id: foreign, reason: 'Internal test' };

test('refund routes separate own, staff read and staff write before any DB access', async () => {
  const calls = [];
  const app = createApp({ config, pool: {
    async query(sql, params) {
      calls.push(params);
      if (sql.includes('WITH payments AS')) return { rows: [{ payment_id: payment, blocker: null, refund }] };
      return { rows: params[1] === owner ? [{ refund }] : [] };
    },
    connect() { throw new Error('Expected pre-transaction validation'); },
  } });
  const own = `/api/v1/refunds/me/bookings/${booking}`;
  await request(app).get(own).expect('Cache-Control','no-store').expect(401);
  for (const role of ['USER', 'CUSTOMER', 'RECEPTIONIST', 'HOUSEKEEPING', 'SUPPORT']) {
    await request(app).post(`${staffPath}/${payment}`).set('Authorization',auth(owner,role))
      .set('Idempotency-Key','valid-refund-unit').send({ reason:'Synthetic' }).expect(403);
  }
  for (const body of [{ reason:'  ' }, { reason:'x', amount:1 }, { reason:'x'.repeat(501) }]) {
    await request(app).post(`${staffPath}/${payment}`).set('Authorization',auth(owner,'ADMIN'))
      .set('Idempotency-Key','valid-refund-unit').send(body).expect(400);
  }
  await request(app).get(staffPath).set('Authorization',auth(owner,'CUSTOMER')).expect(403);
  assert.equal(calls.length,0);
  const read = await request(app).get(own).set('Authorization',auth(owner,'USER'))
    .set('X-Request-Id','refund-owner-unit').expect('X-Request-Id','refund-owner-unit').expect(200);
  assert.equal(read.body.data.amount,refund.amount);
  assert.equal(read.body.data.actor_id,undefined);
  assert.equal(read.body.data.reason,undefined);
  await request(app).get(own).set('Authorization',auth(foreign,'USER')).expect(404);
  const desk = await request(app).get(staffPath).set('Authorization',auth(owner,'RECEPTIONIST')).expect(200);
  assert.equal(desk.body.data[0].refund.actor_id,undefined);
  const admin = await request(app).get(staffPath).set('Authorization',auth(owner,'ADMIN')).expect(200);
  assert.equal(admin.body.data[0].refund.actor_id,foreign);
});

test('refund replay matches persisted intent before booking eligibility', async () => {
  const sql = [];
  const repository = { transaction: (work) => work({ async query(query, params) {
    sql.push(params);
    assert.match(query, /FROM booking.refunds/);
    return { rows: [refund] };
  } }) };
  const app = createApp({ config, pool: {}, repository });
  const send = (payment, reason) => request(app).post(`${staffPath}/${payment}`)
    .set('Authorization',auth(foreign,'MANAGER')).set('Idempotency-Key','unit-refund-replay').send({ reason });
  await send(payment,' Internal test ').expect('Idempotency-Replayed','true').expect(200,{ data:refund });
  await send(payment,'Another reason').expect(409);
  await send(randomUUID(),'Internal test').expect(409);
  assert.equal(sql.length,3);
});

test('fully refunded cancelled room keeps recorded payment and reconciles net to zero', () => {
  const fixture = { booking_id: booking, booking_status: 'CANCELLED', booked_amount: '120000',
    successful_payment: '120000', refund_amount: '120000', items: [] };
  const data = summarizeBookingBilling(fixture);
  assert.deepEqual(data.room, { booked_amount:120000, charged_amount:0, paid_amount:0, due_amount:0,
    original_payment_amount:120000, gross_paid_amount:120000, refunded_amount:120000, net_paid_amount:0, status:'NOT_DUE' });
  for (const bad of [{ ...fixture, refund_amount:'100000' }, { ...fixture, booking_status:'CONFIRMED' },
    { ...fixture, successful_payment:null }, { ...fixture, refund_amount:null }]) {
    assert.throws(() => summarizeBookingBilling(bad), { code:'BILLING_DATA_INVALID' });
  }
});
