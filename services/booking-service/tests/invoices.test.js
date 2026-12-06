import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';

const config = { serviceName:'booking-service', jwtSecret:randomUUID(), jwtIssuer:'invoice-unit',
  jwtAudience:'invoice-unit', nodeEnv:'test' };
const id = randomUUID(), customer = randomUUID(), staff = randomUUID(), payment = randomUUID();
const auth = (role, subject = staff) => 'Bearer ' + jwt.sign({role,status:'ACTIVE'},config.jwtSecret,
  { issuer:config.jwtIssuer,audience:config.jwtAudience,subject,expiresIn:'2m' });
const write = '/api/v1/invoices/staff/payments/' + payment;

test('validates staff mutation, strict payload, customer scope and trace headers',async () => {
  const reads = [];
  const app = createApp({config,repository:{ pool:{
    async query(sql, params) {
      reads.push({ sql, params });
      if (sql.includes('AS document')) return { rows:params[1] === customer ? [{ document:{id} }] : [] };
      return { rows:[{data:{id}}] };
    },
  }, transaction() { throw Error('Write should have been rejected'); } }});
  await request(app).get('/api/v1/invoices/me').expect('Cache-Control','no-store').expect(401);
  await request(app).get('/api/v1/invoices/me/' + id).set('Authorization',auth('USER',customer))
    .set('X-Request-Id','invoice-unit-request').expect('X-Request-Id','invoice-unit-request').expect(200);
  await request(app).get('/api/v1/invoices/me/' + id).set('Authorization',auth('USER')).expect(404);
  await request(app).get('/api/v1/invoices/staff/payments').set('Authorization',auth('RECEPTIONIST')).expect(200);
  await request(app).get('/api/v1/invoices/staff/payments').set('Authorization',auth('SUPPORT')).expect(403);
  for (const role of ['USER','CUSTOMER','RECEPTIONIST','HOUSEKEEPING','SUPPORT']) {
    await request(app).post(write).set('Authorization',auth(role)).send({}).expect(403);
  }
  await request(app).post(write).set('Authorization',auth('ADMIN')).send({ amount:1 }).expect(400);
  assert.equal(reads.length,3);
  assert.deepEqual(reads[0].params,[id,customer]);
});

test('invoice issue replay locks Booking then Payment and returns the saved document',async () => {
  const statements = [];
  const saved = { id, payment_id:payment,amount:'9007199254740993',invoice_number:'CS-MOCK-1' };
  const db = { async query(sql) {
    statements.push(sql.trim());
    if (sql.startsWith('SELECT booking_id')) return { rows:[{booking_id:id}] };
    if (sql.includes('FROM booking.invoices')) return { rows:[{data:saved}] };
    return { rows:[] };
  } };
  const app = createApp({config,repository:{
    transaction:(work)=>work(db),
    async findBooking(connection, bookingId) {
      assert.equal(connection,db);
      assert.equal(bookingId,id);
      statements.push('Booking Lock');
      return { id };
    },
  }});
  await request(app).post(write).set('Authorization',auth('MANAGER')).send({})
    .expect('Idempotency-Replayed','true').expect(200,{data:saved});
  assert.equal(statements[1],'Booking Lock');
  assert.match(statements[2],/payments WHERE id = \$1 FOR UPDATE/);
  assert.equal(statements.length,4);
});
