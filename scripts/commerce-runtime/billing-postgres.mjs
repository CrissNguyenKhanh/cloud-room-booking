import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BookingRepository } from '../../services/booking-service/src/repositories/booking-repository.js';
import { ServiceOrderManagementRepository } from '../../services/booking-service/src/modules/commerce/service-order-management-repository.js';
import { ServiceOrderManagementService } from '../../services/booking-service/src/modules/commerce/service-order-management-service.js';
import { runCase } from './support.mjs';

export async function verifyBilling({ pool, app, request, token, customer, staff, other, bookings, fixtureCatalog, seedOrder, post }) {
  const repository = new BookingRepository(pool);
  const orders = new ServiceOrderManagementRepository(pool);
  const management = new ServiceOrderManagementService(orders, repository);
  const ownerPath = (id) => `/api/v1/payments/bookings/${id}/summary`;
  const staffPath = (id) => `/api/v1/payments/staff/bookings/${id}/summary`;
  const get = (url, auth) => {
    const response = request(app).get(url);
    return auth ? response.set('Authorization', 'Bearer ' + auth) : response;
  };
  const mine = (id, query = '') => get(ownerPath(id) + query, token(customer));
  const summary = async (id) => (await mine(id).expect(200)).body.data;
  const row = async (booking, name, price, quantity, status, catalog = fixtureCatalog) => {
    const id = randomUUID();
    await seedOrder(pool, id, booking, catalog, name, price, quantity);
    if (status === 'CANCELLED') {
      await management.transition(id, staff, randomUUID(), { status, expected_version: 0, reason: 'Synthetic cancellation' });
      return id;
    }
    const stages = ['PLACED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED'];
    for (let index = 1; index <= stages.indexOf(status); index += 1) {
      await management.transition(id, staff, randomUUID(), { status: stages[index], expected_version: index - 1 });
    }
    return id;
  };
  const counts = (id) => pool.query(`SELECT
    (SELECT count(*)::int FROM booking.service_orders WHERE booking_id=$1) AS orders,
    (SELECT count(*)::int FROM booking.payments WHERE booking_id=$1) AS payments,
    (SELECT count(*)::int FROM booking.service_order_transitions e
      JOIN booking.service_orders o ON o.id=e.order_id WHERE o.booking_id=$1) AS transitions,
    (SELECT b.xmin::text FROM booking.bookings b WHERE b.id=$1) AS booking_version
  `, [id]).then(({ rows }) => rows[0]);

  await runCase(['006/TC-01'], 'empty, free and cancelled room summaries with real committed orders', async () => {
    const empty = await summary(bookings.billingFree);
    assert.deepEqual(empty.room, { booked_amount: 100000, charged_amount: 100000, paid_amount: 0, due_amount: 100000, status: 'UNPAID' });
    assert.deepEqual(empty.services.items, []);
    assert.equal(empty.totals.due_amount, 100000);
    const id = await row(bookings.billingFree, 'Free welcome', 0, 1, 'COMPLETED');
    const free = await summary(bookings.billingFree);
    assert.deepEqual(free.services, { charged_amount: 0, paid_amount: 0, due_amount: 0, status: 'NOT_DUE',
      items: [{ id, service_name: 'Free welcome', quantity: 1, unit_price: 0, total_amount: 0 }] });
    await row(bookings.billingCancelled, 'Delivered before cancellation', 5000, 1, 'COMPLETED');
    await request(app).post(`/api/v1/bookings/${bookings.billingCancelled}/cancel`).set('Authorization','Bearer ' + token(customer))
      .send({reason:'Cancel after completed fixture'}).expect(200);
    const cancelled = await summary(bookings.billingCancelled);
    assert.deepEqual(cancelled.room, { booked_amount: 100000, charged_amount: 0, paid_amount: 0, due_amount: 0, status: 'NOT_DUE' });
    assert.deepEqual(cancelled.totals, { charged_amount: 5000, paid_amount: 0, due_amount: 5000 });
  });

  await runCase(['006/TC-02'], 'room payment history, exact service snapshots and completed-only selection', async () => {
    const booking = bookings.billingPaid;
    assert.equal((await post(booking, 'ci-billing-failed').expect(201)).body.data.status, 'FAILED');
    assert.equal((await summary(booking)).room.paid_amount, 0);
    const paid = (await post(booking, 'ci-billing-paid').expect(201)).body.data;
    assert.equal(paid.status, 'SUCCEEDED');
    assert.equal(paid.amount, 100000);
    const real = randomUUID();
    await pool.query(`INSERT INTO booking.hotel_services(id,name,description,price,currency,status)
      VALUES($1,'Billing lab source','Disposable order fixture',25000,'VND','AVAILABLE')`, [real]);
    try {
      const first = await row(booking, 'Breakfast snapshot', 25000, 2, 'COMPLETED', real);
      const second = await row(booking, 'Laundry snapshot', 16000, 1, 'COMPLETED', real);
      for (const status of ['PLACED','CONFIRMED','IN_PROGRESS','CANCELLED']) {
        await row(booking, 'Ignored ' + status, 73100, 1, status, real);
      }
      await pool.query("UPDATE booking.hotel_services SET price=80000, name='Changed catalog' WHERE id=$1", [real]);
      const actual = await summary(booking);
      assert.equal(actual.room.status, 'PAID');
      assert.deepEqual(actual.services.items, [
        { id:first, service_name:'Breakfast snapshot', quantity:2, unit_price:25000, total_amount:50000 },
        { id:second, service_name:'Laundry snapshot', quantity:1, unit_price:16000, total_amount:16000 },
      ]);
      assert.deepEqual(actual.totals, { charged_amount:166000, paid_amount:100000, due_amount:66000 });
      assert.equal(actual.services.paid_amount,0);
      assert.equal((await pool.query("SELECT amount::int FROM booking.payments WHERE id=$1", [paid.id])).rows[0].amount,100000);
    } finally {
      await pool.query('UPDATE booking.hotel_services SET status=$2 WHERE id=$1', [real,'UNAVAILABLE']);
    }
    await pool.query(`INSERT INTO booking.payments(booking_id,user_id,provider,amount,currency,status,idempotency_key)
      VALUES ($1,$2,'MOCK',100000,'VND','PENDING','ci-billing-pending')`, [bookings.billingPending,customer]);
    assert.equal((await summary(bookings.billingPending)).room.paid_amount,0);
  });

  await runCase(['006/TC-03'], 'VND overflow is rejected and client totals do not alter the summary', async () => {
    const booking = bookings.billingFree;
    const before = await summary(booking);
    assert.deepEqual((await mine(booking, '?total=1&paid_amount=99999').expect(200)).body.data, before);
    try {
      await pool.query('UPDATE booking.bookings SET total_price=9007199254740992 WHERE id=$1', [booking]);
      assert.equal((await mine(booking).expect(409)).body.error.code,'BILLING_DATA_INVALID');
      await pool.query('UPDATE booking.bookings SET total_price=9007199254740991 WHERE id=$1', [booking]);
      assert.equal((await summary(booking)).totals.due_amount,Number.MAX_SAFE_INTEGER);
      await row(booking,'Overflow fee',1,1,'COMPLETED');
      assert.equal((await mine(booking).expect(409)).body.error.code,'BILLING_DATA_INVALID');
    } finally { await pool.query('UPDATE booking.bookings SET total_price=100000 WHERE id=$1', [booking]); }
  });

  await runCase(['006/TC-04'], 'live ownership, guest, invalid UUID and indistinguishable 404 responses', async () => {
    const booking = bookings.billingFree;
    await get(ownerPath(booking)).expect(401);
    await get(ownerPath(booking),token('invalid-subject')).expect(401);
    await mine('not-a-uuid').expect(400);
    const foreign = await get(ownerPath(booking),token(other)).set('X-Request-Id','ci-billing-owner').expect(404);
    const missing = await mine(randomUUID()).expect(404);
    assert.deepEqual(foreign.body.error,missing.body.error);
    assert.equal(foreign.headers['x-request-id'],'ci-billing-owner');
    assert.equal((await summary(booking)).booking_id,booking);
  });

  await runCase(['006/TC-05'], 'role-restricted live staff reads and no billing write API', async () => {
    const booking = bookings.billingPaid;
    const expected = await summary(booking);
    const before = await counts(booking);
    await get(staffPath(booking)).expect(401);
    for (const role of ['USER','CUSTOMER','SUPPORT','HOUSEKEEPING']) await get(staffPath(booking),token(other,role)).expect(403);
    for (const role of ['RECEPTIONIST','MANAGER','ADMIN']) {
      const result = await get(staffPath(booking),token(staff,role)).expect('Cache-Control','no-store').expect(200);
      assert.deepEqual(result.body.data,expected);
      assert.deepEqual(Object.keys(result.body.data).sort(),['booking_id','currency','room','services','totals']);
    }
    for (const url of [ownerPath(booking),staffPath(booking)]) {
      await request(app).post(url).set('Authorization','Bearer ' + token(staff,'ADMIN')).send({ amount: 1 }).expect(404);
    }
    assert.deepEqual(await counts(booking),before);
  });

  await runCase(['006/TC-06'], 'repeat reads across concurrent completion observe one snapshot and append no charge', async () => {
    const booking = bookings.billingConcurrent;
    const id = await row(booking,'Concurrent delivery',3000,3,'IN_PROGRESS');
    const before = await counts(booking);
    const held = Promise.withResolvers(), release = Promise.withResolvers();
    const delayed = new ServiceOrderManagementService(orders, { transaction: (work) => repository.transaction(async (db) => {
      const result = await work(db);
      held.resolve();
      await release.promise;
      return result;
    }) });
    const completion = delayed.transition(id,staff,randomUUID(),{status:'COMPLETED',expected_version:2});
    try {
      await Promise.race([held.promise,completion]);
      for (const billing of await Promise.all([summary(booking),summary(booking)])) {
        assert.deepEqual(billing.services.items,[]);
        assert.equal(billing.totals.due_amount,100000);
      }
    } finally { release.resolve(); await completion; }
    for (const billing of await Promise.all([summary(booking),summary(booking),summary(booking)])) {
      assert.equal(billing.services.items[0].id,id);
      assert.equal(billing.services.items.length,1);
      assert.equal(billing.services.charged_amount,9000);
      assert.equal(billing.totals.due_amount,109000);
    }
    assert.deepEqual(await counts(booking),{ ...before, transitions:before.transitions+1 });
  });
}
