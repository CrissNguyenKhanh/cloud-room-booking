import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { discountFor,roomAmount } from '../src/modules/commerce/promotion-pricing.js';
import { bookingRequestHash } from '../src/utils/request-hash.js';
import { summarizeBookingBilling } from '../src/modules/commerce/booking-billing.js';

const rule={discount_type:'PERCENT_BPS',discount_value:3333,max_discount:null,min_amount:0};
test('discount uses integer floor, cap, minimum and positive final',()=>{
  assert.equal(discountFor(10001n,rule),3333n);
  assert.equal(discountFor(10001n,{...rule,max_discount:2500}),2500n);
  assert.equal(discountFor(10001n,{...rule,discount_type:'FIXED_VND',discount_value:987}),987n);
  assert.throws(()=>discountFor(100n,{...rule,min_amount:101}),{code:'PROMOTION_MINIMUM'});
  assert.throws(()=>discountFor(1n,rule),{code:'PROMOTION_AMOUNT_INVALID'});
  assert.throws(()=>discountFor(100n,{...rule,discount_value:10000}),{code:'PROMOTION_AMOUNT_INVALID'});
  assert.throws(()=>roomAmount({price_per_night:Number.MAX_SAFE_INTEGER},2),{code:'PRICE_OUT_OF_RANGE'});
});

test('canonical booking hash keeps exact old digest and separates new intents',()=>{
  const old={room_id:randomUUID(),check_in_date:'2027-02-10',check_out_date:'2027-02-11',guests:1};
  assert.equal(bookingRequestHash(old),createHash('sha256').update(JSON.stringify(old)).digest('hex'));
  const one={...old,voucher_code:' summer ',price_confirmation:'a'.repeat(64)};
  assert.equal(bookingRequestHash(one),bookingRequestHash({...one,voucher_code:'SUMMER'}));
  assert.notEqual(bookingRequestHash(one),bookingRequestHash({...one,voucher_code:'ELSE'}));
  assert.notEqual(bookingRequestHash(one),bookingRequestHash({...one,price_confirmation:'b'.repeat(64)}));
  assert.notEqual(bookingRequestHash(one),bookingRequestHash(old));
});

test('Billing reports original/discount separately, preserving booked and net semantics',()=>{
  const fields={booking_id:randomUUID(),booking_status:'CANCELLED',booked_amount:'800000',
    refund_amount:'800000',successful_payment:'800000',items:[],
    pricing:{original_amount:'1000000',discount_amount:'200000',final_amount:'800000'}};
  const summary=summarizeBookingBilling(fields);
  assert.equal(summary.room.booked_amount,800000);
  assert.equal(summary.room.original_room_amount,1000000);
  assert.equal(summary.room.discount_amount,200000);
  assert.equal(summary.room.final_room_amount,800000);
  assert.equal(summary.room.paid_amount,0);
  assert.throws(()=>summarizeBookingBilling({...fields,pricing:{...fields.pricing,final_amount:'799999'}}),{code:'BILLING_DATA_INVALID'});
});

test('promo and voucher writes reject other roles and quote body is strict',async ()=>{
  const config={serviceName:'booking-service',nodeEnv:'test',jwtSecret:randomUUID(),jwtIssuer:'promo-unit',jwtAudience:'promo-unit'};
  const token=(role)=>'Bearer '+jwt.sign({role,status:'ACTIVE'},config.jwtSecret,{
    subject:randomUUID(),issuer:config.jwtIssuer,audience:config.jwtAudience,expiresIn:'2m',
  });
  const pool={async query(){throw Error('Unexpected database query');}};
  const app=createApp({config,pool});
  for (const role of ['USER','CUSTOMER','RECEPTIONIST','HOUSEKEEPING','SUPPORT']) {
    for (const url of ['/api/v1/promotions/manage','/api/v1/vouchers/manage']) {
      await request(app).post(url).set('Authorization',token(role)).send({}).expect('Cache-Control','no-store').expect(403);
    }
  }
  const date=(n)=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
  const body={room_id:randomUUID(),check_in_date:date(10),check_out_date:date(11),guests:1,voucher_code:'TEST'};
  const quote='/api/v1/promotions/quote';
  await request(app).post(quote).set('Authorization',token('USER')).send({...body,total_price:1}).expect(400);
  await request(app).post(quote).set('Authorization',token('USER')).send({...body,promotion_id:randomUUID()}).expect(400);
  await request(app).post('/api/v1/bookings').set('Authorization',token('USER')).set('Idempotency-Key','test-key-promo').send(body).expect(400);
});
