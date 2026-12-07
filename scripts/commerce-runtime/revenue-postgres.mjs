import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createApp } from '../../services/booking-service/src/app.js';
import { revenueQuery } from '../../services/booking-service/src/modules/commerce/revenue-repository.js';
import { evidence, runCase } from './support.mjs';
import { revenuePath, revenueRange, emptyRevenueRange, preciseRevenueRange } from './revenue-fixture.mjs';

async function insertBooking(db, room, owner, { at, amount, offset, roomPrice = 100000, promotion = null }) {
  const id = randomUUID();
  const snapshot = promotion ? { promotion_id: promotion, voucher_id: null, currency: 'VND',
    original_amount: '1000000.00', discount_amount: '200000.00', final_amount: '800000' } : null;
  await db.query(`
    INSERT INTO booking.bookings(id, room_id, user_id, booking_code, status, check_in_date, check_out_date,
      guests, nights, price_per_night, total_price, idempotency_key, request_hash, created_at,
      promotion_id, pricing_snapshot)
    VALUES ($1::uuid, $2, $3, $4, 'CANCELLED', date '2002-01-01' + $5::int, date '2002-01-02' + $5::int,
      1, 1, $6, $7, $1::uuid::text, 'revenue-ci', $8, $9, $10)`,
  [id, room, owner, 'CI-REV-' + id, offset, roomPrice, amount, at, promotion, snapshot]);
  return id;
}

async function insertPayment(db, booking, owner, amount, at, status = 'SUCCEEDED') {
  const id = randomUUID();
  await db.query(`
    INSERT INTO booking.payments(id, booking_id, user_id, provider, amount, status, idempotency_key,
      provider_transaction_id, failure_reason, created_at, paid_at)
    VALUES ($1::uuid, $2, $3, 'MOCK', $4, $5, $1::uuid::text, CASE WHEN $5 = 'SUCCEEDED' THEN $1::uuid::text END,
      CASE WHEN $5 = 'FAILED' THEN 'CI failure' END, $6, CASE WHEN $5 = 'SUCCEEDED' THEN $6::timestamptz END)`,
  [id, booking, owner, amount, status, at]);
  return id;
}

async function refundAndIssue(db, payment, staff, at) {
  await db.query(`
    INSERT INTO booking.invoices(document_type,payment_id,booking_id,booking_code,check_in_date,check_out_date,
      amount,currency,transaction_at,issued_by)
    SELECT 'ROOM_PAYMENT',p.id,b.id,b.booking_code,b.check_in_date,b.check_out_date,p.amount,p.currency,p.paid_at,$2
    FROM booking.payments p JOIN booking.bookings b ON b.id=p.booking_id WHERE p.id=$1`, [payment, staff]);
  await db.query(`
    INSERT INTO booking.refunds(payment_id,amount,currency,provider,status,actor_id,idempotency_key,
      reason,created_at,completed_at)
    SELECT p.id,p.amount,p.currency,p.provider,p.status,$2,gen_random_uuid()::text,
      'Synthetic full refund',$3,$3 FROM booking.payments p WHERE p.id=$1`, [payment, staff, at]);
}

async function seedRevenue(pool, room, owner, staff, serviceId) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const promotion = randomUUID();
    await db.query(`
      INSERT INTO booking.promotions(id,name,discount_type,discount_value,min_amount,starts_at,ends_at,active,
        visibility,requires_membership,updated_by)
      VALUES ($1,'Revenue fixture','FIXED_VND',200000,0,'2001-12-01',clock_timestamp() + interval '1 hour',true,'PUBLIC',false,$2)`, [promotion, staff]);
    const paid = '2001-12-31T17:00:00Z', dayTwo = '2002-01-01T17:01:00Z';
    const prior = '2001-12-31T16:59:59Z', dayThree = '2002-01-02T17:00:00Z', end = '2002-01-03T17:00:00Z';
    const discounted = await insertBooking(db, room, owner, { at: paid, amount: '800000', offset: 0, roomPrice: 1000000, promotion });
    const second = await insertBooking(db, room, owner, { at: dayTwo, amount: '300000', offset: 1, roomPrice: 300000 });
    const refundedLater = await insertBooking(db, room, owner, { at: prior, amount: '1200000', offset: 2, roomPrice: 1200000 });
    const unpaid = await insertBooking(db, room, owner, { at: dayThree, amount: '500000', offset: 3, roomPrice: 500000 });
    const after = await insertBooking(db, room, owner, { at: end, amount: '444444', offset: 4, roomPrice: 444444 });
    await insertPayment(db, discounted, owner, '800000', paid);
    const sameDayPayment = await insertPayment(db, second, owner, '300000', dayTwo);
    const priorPayment = await insertPayment(db, refundedLater, owner, '1200000', prior);
    await insertPayment(db, unpaid, owner, '500000', dayThree, 'FAILED');
    await insertPayment(db, unpaid, owner, '500000', dayThree, 'PENDING');
    await insertPayment(db, after, owner, '444444', end);
    await refundAndIssue(db, sameDayPayment, staff, '2002-01-01T18:00:00Z');
    await refundAndIssue(db, priorPayment, staff, dayThree);

    await db.query(`
      INSERT INTO booking.service_orders(booking_id,service_id,user_id,service_name,quantity,unit_price,
        currency,status,version,idempotency_key,created_at,status_changed_at)
      SELECT $1,$2,$3,'Revenue synthetic',1,price,'VND',status,
        CASE WHEN status = 'PLACED' THEN 0 ELSE 3 END,gen_random_uuid()::text,$4,
        changed_at::timestamptz
      FROM (VALUES (65000,'COMPLETED','2001-12-31T17:30:00Z'), (55000,'COMPLETED','2002-01-01T06:00:00Z'),
        (20000,'PLACED',NULL), (18000,'CANCELLED','2002-01-01T06:00:00Z'),
        (9000,'COMPLETED','2002-01-03T17:00:00Z')) AS fees(price,status,changed_at)`,
    [discounted, serviceId, owner, prior]);

    const largeAt = '2002-01-31T17:00:00Z';
    for (const [index, amount] of ['9007199254740993', '2'].entries()) {
      const booking = await insertBooking(db, room, owner, { at: largeAt, amount, offset: 5 + index });
      await insertPayment(db, booking, owner, amount, largeAt);
    }
    await db.query('COMMIT');
    // The deferred booking trigger validates campaign eligibility against wall time.
    // Archive the lab campaign after commit so the live catalog sees no extra option.
    await db.query('UPDATE booking.promotions SET active=false WHERE id=$1', [promotion]);
    return { sameDayPayment, priorPayment };
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}

async function exactReference(pool, owner) {
  const interval = ['2001-12-31T17:00:00Z', '2002-01-03T17:00:00Z'];
  const [payments, refunds, bookings, services] = await Promise.all([
    pool.query(`SELECT amount::text AS amount FROM booking.payments
      WHERE user_id=$1 AND status='SUCCEEDED' AND paid_at >= $2 AND paid_at < $3`, [owner, ...interval]),
    pool.query(`SELECT r.amount::text AS amount FROM booking.refunds r JOIN booking.payments p ON r.payment_id=p.id
      WHERE p.user_id=$1 AND r.completed_at >= $2 AND r.completed_at < $3`, [owner, ...interval]),
    pool.query(`SELECT total_price::text AS amount, pricing_snapshot AS pricing FROM booking.bookings
      WHERE user_id=$1 AND created_at >= $2 AND created_at < $3`, [owner, ...interval]),
    pool.query(`SELECT total_amount::text AS amount FROM booking.service_orders
      WHERE user_id=$1 AND status='COMPLETED' AND status_changed_at >= $2 AND status_changed_at < $3`, [owner, ...interval]),
  ]);
  const sum = (results, pick = (row) => row.amount) => results.rows.reduce((total, row) => total + BigInt(pick(row)), 0n);
  const gross = sum(payments), refundsTotal = sum(refunds);
  return {
    cash: { gross_amount: String(gross), refunded_amount: String(refundsTotal), net_amount: String(gross - refundsTotal),
      payment_count: String(payments.rowCount), refund_count: String(refunds.rowCount), average_payment_amount: String(gross / BigInt(payments.rowCount)) },
    bookings: { booking_count: String(bookings.rowCount), final_amount: String(sum(bookings)),
      original_amount: String(sum(bookings, (row) => row.pricing?.original_amount.split('.')[0] ?? row.amount)),
      discount_amount: String(sum(bookings, (row) => row.pricing?.discount_amount.split('.')[0] ?? '0')) },
    services: { completed_count: String(services.rowCount), uncollected_amount: String(sum(services)) },
  };
}

async function explainRevenue(pool, room, owner, catalog) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const bookingCount = 25000;
    await db.query(`
      INSERT INTO booking.bookings(room_id,user_id,booking_code,status,check_in_date,check_out_date,guests,nights,
        price_per_night,total_price,idempotency_key,request_hash,created_at)
      SELECT $1,$2,'CSV-BENCH-'||n,'CANCELLED','2003-01-01','2003-01-02',1,1,100000,100000,
        'CSV-BENCH-'||n,'revenue-perf',timestamptz '2003-01-01 00:00:00+07' + (n % 90) * interval '1 day'
      FROM generate_series(1,$3) n`, [room, owner, bookingCount]);
    await db.query(`
      INSERT INTO booking.payments(booking_id,user_id,provider,amount,status,idempotency_key,
        provider_transaction_id,created_at,paid_at)
      SELECT id,user_id,'MOCK',total_price,'SUCCEEDED',booking_code,booking_code,created_at,created_at
      FROM booking.bookings WHERE user_id=$1 AND request_hash='revenue-perf'`, [owner]);
    const services = await db.query(`
      INSERT INTO booking.service_orders(booking_id,service_id,user_id,service_name,quantity,unit_price,
        currency,status,version,idempotency_key,created_at,status_changed_at)
      SELECT id,$2,user_id,'Perf service',1,30000,'VND','COMPLETED',3,booking_code,created_at,created_at
      FROM booking.bookings WHERE user_id=$1 AND request_hash='revenue-perf'
      ORDER BY booking_code LIMIT 10000`, [owner, catalog]);
    const refunds = await db.query(`
      INSERT INTO booking.refunds(payment_id,amount,currency,provider,status,actor_id,idempotency_key,
        reason,created_at,completed_at)
      SELECT p.id,p.amount,p.currency,p.provider,p.status,$1,p.id::text,'Synthetic bulk refund',p.paid_at,p.paid_at
      FROM booking.payments p JOIN booking.bookings b ON b.id=p.booking_id
      WHERE b.user_id=$1 AND b.request_hash='revenue-perf' ORDER BY b.booking_code LIMIT 5000`, [owner]);
    assert.equal(services.rowCount, 10000);
    assert.equal(refunds.rowCount, 5000);
    await db.query('ANALYZE booking.bookings, booking.payments, booking.refunds, booking.service_orders');
    const args = ['2003-01-01', '2003-04-01', '2002-10-03', revenueRange.timezone, 'day'];
    const { rows } = await db.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + revenueQuery, args);
    const plan = rows[0]['QUERY PLAN'][0];
    const { rows: buckets } = await db.query(revenueQuery, args);
    const current = buckets.filter((row) => row.scope === 'current');
    const total = (key) => current.reduce((sum, row) => sum + BigInt(row[key]), 0n);
    assert.equal(total('payment_count'), BigInt(bookingCount));
    assert.equal(total('gross_amount'), 2500000000n);
    assert.equal(total('refunded_amount'), 500000000n);
    assert.equal(total('uncollected_amount'), 300000000n);
    assert.ok(plan['Execution Time'] < 2000);
    const summary = `PostgreSQL 17 EXPLAIN ANALYZE · 25,000 bookings, 25,000 payments, 5,000 refunds, 10,000 orders · execution ${plan['Execution Time']} ms · planning ${plan['Planning Time']} ms · 90 days / day buckets · ${plan.Plan['Shared Hit Blocks']} shared hits\n`;
    await appendFile(join(evidence, 'revenue-explain.txt'), summary);
    console.log(summary.trim());
  } finally {
    try { await db.query('ROLLBACK'); } finally { db.release(); }
  }
}

export async function verifyRevenuePostgres({ pool, app, config, request, token, staff, seedRoom, fixtureCatalog }) {
  const owner = randomUUID(), room = randomUUID();
  await seedRoom(pool, room);
  const get = (filters = {}, role = 'ADMIN', target = app) => request(target).get(revenuePath)
    .query({ ...revenueRange, ...filters }).set('Authorization', 'Bearer ' + token(staff, role));
  const report = async (filters = {}, target = app) => (await get(filters, 'ADMIN', target).expect(200)).body.data;
  await runCase(['013/TC-01'], 'PG independent ledger reconciliation, cross-period refund, promotions, invoices and service orders', async () => {
    const { sameDayPayment, priorPayment } = await seedRevenue(pool, room, owner, staff, fixtureCatalog);
    const data = await report();
    assert.deepEqual(data.summary, await exactReference(pool, owner));
    assert.deepEqual(data.summary.cash, { gross_amount: '1100000', refunded_amount: '1500000', net_amount: '-400000',
      payment_count: '2', refund_count: '2', average_payment_amount: '550000' });
    assert.deepEqual(data.summary.bookings, { booking_count: '3', original_amount: '1800000', discount_amount: '200000', final_amount: '1600000' });
    assert.deepEqual(data.summary.services, { completed_count: '2', uncollected_amount: '120000' });
    assert.deepEqual(data.series.map((row) => [row.cash.gross_amount, row.cash.refunded_amount, row.cash.net_amount]),
      [['800000','0','800000'],['300000','300000','0'],['0','1200000','-1200000']]);
    const check = await pool.query(`
      SELECT p.status AS payment, count(i.*)::int AS documents,
        count(*) FILTER (WHERE i.document_type='REFUND_ADJUSTMENT')::int AS adjustments
      FROM booking.payments p LEFT JOIN booking.invoices i ON i.payment_id = p.id
      WHERE p.id=ANY($1::uuid[]) GROUP BY p.status`, [[sameDayPayment, priorPayment]]);
    assert.deepEqual(check.rows, [{ payment:'SUCCEEDED', documents:4, adjustments:2 }]);
  });

  await runCase(['013/TC-02'], 'PG Vietnam boundary, current/prior partial months, stable zero-fill and strict query', async () => {
    const daily = await report();
    assert.deepEqual(daily.previous.range, { from: '2001-12-29', to: '2002-01-01' });
    assert.equal(daily.previous.summary.cash.gross_amount, '1200000');
    assert.deepEqual(daily.comparison, { net_change_amount: '-1600000', net_change_percent: '-133.33' });
    const monthly = await report({ from: '2001-12-31', to: '2002-02-01', granularity: 'month' });
    assert.deepEqual(monthly.series.map(({ from, to, cash }) => [from, to, cash.gross_amount]),
      [['2001-12-31', '2002-01-01', '1200000'], ['2002-01-01', '2002-02-01', '1544444']]);
    const empty = await report(emptyRevenueRange);
    assert.deepEqual(empty.series.map((row) => [row.from, row.cash.net_amount]), [['2002-03-02','0'],['2002-03-03','0']]);
    assert.equal(empty.comparison.net_change_percent, null);
    const emptyMonths = await report({ from: '2002-03-02', to: '2002-06-02', granularity: 'month' });
    assert.deepEqual(emptyMonths.series.map(({ from, to }) => [from,to]),
      [['2002-03-02','2002-04-01'],['2002-04-01','2002-05-01'],['2002-05-01','2002-06-01'],['2002-06-01','2002-06-02']]);
    assert.equal((await report({ from:'2002-01-03', to:'2002-01-04' })).summary.cash.net_amount, '-1200000');
    for (const invalid of [{ timezone: 'UTC' }, { granularity: 'week' }, { to: '2003-01-03' },
      { from: '2002-02-29' }, { from: ['2002-01-01', '2002-01-02'] }, { from: revenueRange.to }, { unknown: 'x' }]) {
      await get(invalid).expect(400);
    }
  });

  await runCase(['013/TC-03'], 'PG exact VND, read-only transaction snapshot under concurrent write and high-volume EXPLAIN', async () => {
    const filters = { from: '2002-04-01', to: '2002-04-02' };
    const at = '2002-03-31T17:00:00Z';
    const booking = await insertBooking(pool, room, owner, { at, amount: '100000', offset: 7 });
    const db = await pool.connect();
    try {
      await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await db.query("SET LOCAL TIME ZONE 'America/Los_Angeles'");
      const readOnlyApp = createApp({ pool: db, config });
      const large = await report(preciseRevenueRange, readOnlyApp);
      assert.equal(large.summary.cash.gross_amount, '9007199254740995');
      assert.equal(large.summary.cash.average_payment_amount, '4503599627370498');
      assert.deepEqual(large.series[0].cash, large.summary.cash);
      const first = await report(filters, readOnlyApp);
      await insertPayment(pool, booking, owner, '100000', at);
      assert.deepEqual(await report(filters, readOnlyApp), first);
      assert.equal(first.summary.cash.gross_amount, '0');
      await db.query('COMMIT');
      const next = await report(filters);
      assert.equal(next.summary.cash.gross_amount, '100000');
      assert.equal(next.series[0].cash.gross_amount, '100000');
    } finally {
      try { await db.query('ROLLBACK'); } finally { db.release(); }
    }
    await explainRevenue(pool, room, randomUUID(), fixtureCatalog);
  });

  await runCase(['013/TC-04'], 'PG/HTTP MANAGER and ADMIN, forbidden roles, tracing, no-store, no PII or writes', async () => {
    const fingerprint = async () => (await pool.query(`
      SELECT
        (SELECT md5(string_agg(to_jsonb(b)::text, ',' ORDER BY b.id)) FROM booking.bookings b WHERE user_id=$1) AS bookings,
        (SELECT md5(string_agg(to_jsonb(p)::text, ',' ORDER BY p.id)) FROM booking.payments p WHERE user_id=$1) AS payments,
        (SELECT md5(string_agg(to_jsonb(r)::text, ',' ORDER BY r.id)) FROM booking.refunds r JOIN booking.payments p ON r.payment_id=p.id WHERE p.user_id=$1) AS refunds,
        (SELECT md5(string_agg(to_jsonb(i)::text, ',' ORDER BY i.id)) FROM booking.invoices i JOIN booking.payments p ON i.payment_id=p.id WHERE p.user_id=$1) AS invoices,
        (SELECT md5(string_agg(to_jsonb(s)::text, ',' ORDER BY s.id)) FROM booking.service_orders s WHERE user_id=$1) AS orders`, [owner])).rows[0];
    const before = await fingerprint();
    const guest = await request(app).get(revenuePath).query(revenueRange).expect('Cache-Control','no-store').expect(401);
    assert.equal(guest.body.error.code, 'AUTH_REQUIRED');
    for (const role of ['CUSTOMER','USER','RECEPTIONIST','HOUSEKEEPING','SUPPORT','GUEST']) {
      await get({}, role).expect('Cache-Control','no-store').expect(403);
    }
    for (const role of ['MANAGER', 'ADMIN']) {
      const { body } = await get({}, role).set('X-Request-Id','revenue-runtime')
        .expect('X-Request-Id','revenue-runtime').expect('Cache-Control','no-store').expect(200);
      assert.doesNotMatch(JSON.stringify(body), /email|phone|idempotency|provider_transaction|user_id|booking_id/i);
      assert.equal(body.data.summary.cash.gross_amount, '1100000');
    }
    await request(app).post(revenuePath).set('Authorization','Bearer '+token(staff,'ADMIN')).expect(404);
    assert.deepEqual(await fingerprint(), before);
  });
}
