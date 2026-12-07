import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { BookingRepository } from '../../services/booking-service/src/repositories/booking-repository.js';
import { LoyaltyRepository } from '../../services/booking-service/src/modules/commerce/loyalty-repository.js';
import { MembershipRepository } from '../../services/booking-service/src/modules/commerce/membership-repository.js';
import { PaymentService } from '../../services/booking-service/src/services/payment-service.js';
import { MockPaymentProvider } from '../../services/booking-service/src/services/payment-provider.js';
import { runCase } from './support.mjs';

const prefix = '/api/v1/refunds';
const staffPath = prefix + '/staff/payments';
const defaults = { reason: 'Synthetic full refund' };
const outcome = { success: true, transactionId: 'MOCK-REFUND-LAB' };
const paidVia = (pool) => new PaymentService(new BookingRepository(pool), new MockPaymentProvider());

export async function verifyRefunds({ pool, app, request, token, staff, other, seedRoom, seedBooking, fixtureCatalog }) {
  const payments = paidVia(pool);
  const memberships = new MembershipRepository(pool);
  const authorized = (req, user, role) => req.set('Authorization','Bearer ' + token(user,role));
  const get = (path, user, role = 'USER') => authorized(request(app).get(path),user,role);
  const refund = (id, key, body = defaults, role = 'ADMIN') => authorized(
    request(app).post(`${staffPath}/${id}`).set('Idempotency-Key', key).send(body),staff,role);
  const owner = (booking, user) => get(`${prefix}/me/bookings/${booking}`,user);
  const tier = async (user) => (await get('/api/v1/membership/me/loyalty?include_tier=true',user).expect(200)).body.data;
  async function prepare(user, amount = 1000000, status = 'SUCCEEDED', offset = 70) {
    const booking = randomUUID(), room = randomUUID(), key = randomUUID();
    await seedRoom(pool,room);
    await seedBooking(pool,booking,room,user,offset,'CONFIRMED',amount);
    const { payment } = await payments.prepare(user,booking,key);
    if (status === 'SUCCEEDED') await payments.finalize(booking,payment.id,outcome);
    if (status === 'FAILED') await payments.finalize(booking,payment.id,{ success:false, failureReason:'Synthetic decline' });
    return { booking, payment:payment.id, room, key, user, amount };
  }
  const record = async ({booking,payment}) => (await pool.query(`
    SELECT b.status AS booking, p.status AS payment, p.amount::text AS amount,
      (SELECT count(*)::int FROM booking.refunds WHERE payment_id=p.id) AS refunds,
      (SELECT count(*)::int FROM booking.outbox_events WHERE aggregate_id=b.id AND event_type='BOOKING_CANCELLED') AS cancels,
      (SELECT count(*)::int FROM booking.loyalty_point_transactions WHERE source_payment_id=p.id AND transaction_type='REVERSAL') AS reversals
    FROM booking.bookings b JOIN booking.payments p ON p.booking_id=b.id WHERE b.id=$1 AND p.id=$2`,
    [booking,payment])).rows[0];

  await runCase(['010/TC-01'],'atomic full amount, replay, multiple keys, cross-payment intent and one cancellation',async () => {
    const user = randomUUID();
    const first = await prepare(user);
    const ordinary = await authorized(request(app).post(`/api/v1/bookings/${first.booking}/cancel`).send({
      reason:'Ordinary cancellation requires refund',
    }),user,'USER').expect(409);
    assert.equal(ordinary.body.error.code,'PAID_BOOKING_CANNOT_CANCEL');
    const key = randomUUID();
    const same = await Promise.all([refund(first.payment,key),refund(first.payment,key)]);
    assert.deepEqual(same.map((response)=>response.status).sort(),[200,201]);
    assert.deepEqual(same[0].body,same[1].body);
    assert.equal(same.find((response)=>response.status===200).headers['idempotency-replayed'],'true');
    assert.equal(same[0].body.data.amount,String(first.amount));
    assert.equal(same[0].body.data.actor_id,staff);
    assert.equal(same[0].body.data.reason,defaults.reason);
    assert.equal(same[0].body.data.idempotency_key,undefined);
    const reused = await refund(first.payment,key,{ reason:'Different' }).expect(409);
    assert.equal(reused.body.error.code,'IDEMPOTENCY_KEY_REUSED');
    const second = await prepare(user);
    await refund(second.payment,key).expect(409);
    const different = await Promise.all([refund(second.payment,randomUUID()),refund(second.payment,randomUUID())]);
    assert.deepEqual(different.map((response)=>response.status).sort(),[201,409]);
    assert.equal(different.find((response)=>response.status===409).body.error.code,'REFUND_ALREADY_EXISTS');
    for (const fixture of [first,second]) assert.deepEqual(await record(fixture),
      { booking:'CANCELLED', payment:'SUCCEEDED', amount:'1000000', refunds:1, cancels:1, reversals:0 });

    const a = await prepare(user), b = await prepare(user), reusedAcrossBookings = randomUUID();
    const collision = await Promise.all([refund(a.payment,reusedAcrossBookings),refund(b.payment,reusedAcrossBookings)]);
    assert.deepEqual(collision.map((response)=>response.status).sort(),[201,409]);
    assert.equal(collision.find((response)=>response.status===409).body.error.code,'IDEMPOTENCY_KEY_REUSED');
    assert.equal((await record(a)).refunds + (await record(b)).refunds,1);
    await authorized(request(app).post(`/api/v1/bookings/${first.booking}/payments`)
      .set('Idempotency-Key',randomUUID()).send({provider:'MOCK'}),user,'USER').expect(409);
  });

  await runCase(['010/TC-02'],'eligibility, booking and order lock races plus transaction rollback after ledger rejection',async () => {
    const user = randomUUID();
    for (const fixture of [
      await prepare(user,10000,'FAILED'), await prepare(user,10000,'PENDING'), await prepare(user,10000,'SUCCEEDED',0),
    ]) {
      assert.equal((await refund(fixture.payment,randomUUID()).expect(409)).body.error.code,'REFUND_NOT_ELIGIBLE');
      assert.equal((await record(fixture)).refunds,0);
    }
    const stays = await prepare(user);
    const candidate = process.env.COMMERCE_TRACK === 'candidate';
    if (!candidate) await pool.query('CREATE TABLE booking.stays (booking_id uuid NOT NULL, status text NOT NULL)');
    try {
      for (const status of ['CHECKED_IN','CHECKED_OUT']) {
        if (candidate) {
          await pool.query(`INSERT INTO booking.stays(booking_id,room_id,status,checked_in_by,checked_out_at)
            SELECT id,room_id,$2,$3,CASE WHEN $2='CHECKED_OUT' THEN now() END FROM booking.bookings WHERE id=$1`,
          [stays.booking, status, staff]);
        } else {
          await pool.query('INSERT INTO booking.stays (booking_id,status) VALUES ($1,$2)', [stays.booking,status]);
        }
        await refund(stays.payment,randomUUID()).expect(409);
      }
    } finally {
      if (candidate) await pool.query('DELETE FROM booking.stays WHERE booking_id=$1', [stays.booking]);
      else await pool.query('DROP TABLE booking.stays');
    }

    const order = await prepare(user);
    const tx = await pool.connect();
    let blocked;
    try {
      await tx.query('BEGIN');
      await tx.query('SELECT id FROM booking.bookings WHERE id=$1 FOR UPDATE',[order.booking]);
      blocked = refund(order.payment,randomUUID()).then((response)=>response);
      let waitingForBooking = false;
      for (let attempt = 0; attempt < 40 && !waitingForBooking; attempt += 1) {
        const { rows: [activity] } = await pool.query(`SELECT EXISTS (
          SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'
            AND query LIKE 'SELECT * FROM booking.bookings WHERE id = $1 FOR UPDATE%'
        ) AS waiting`);
        waitingForBooking = activity.waiting;
        if (!waitingForBooking) await delay(25);
      }
      assert.equal(waitingForBooking,true,'refund must wait for the order transaction to release Booking');
      await tx.query(`INSERT INTO booking.service_orders
        (booking_id,service_id,user_id,service_name,quantity,unit_price,currency,idempotency_key)
        VALUES ($1,$2,$3,'Synthetic paid booking service',1,120000,'VND',$4)`,
      [order.booking,fixtureCatalog,user,randomUUID()]);
      await tx.query('COMMIT');
    } finally { await tx.query('ROLLBACK'); tx.release(); }
    assert.equal((await blocked).status,409);
    const flagged = (await get(staffPath+`?booking_id=${order.booking}`,staff,'MANAGER').expect(200)).body.data[0];
    assert.equal(flagged.eligibility.blocker,'SERVICE_ORDER_EXISTS');
    const { rows: [orderRow] } = await pool.query('SELECT id FROM booking.service_orders WHERE booking_id=$1',[order.booking]);
    await authorized(request(app).post(`/api/v1/services/orders/manage/${orderRow.id}/transitions`)
      .set('Idempotency-Key',randomUUID()).send({ status:'CANCELLED', expected_version:0, reason:'Synthetic test cancellation' }),
    staff,'MANAGER').expect(201);
    const conflict = await Promise.all([
      refund(order.payment,randomUUID()), authorized(request(app).post(`/api/v1/bookings/${order.booking}/cancel`).send({reason:'Race'}),user,'USER'),
    ]);
    assert.equal(conflict[0].status,201);
    assert.ok([200,409].includes(conflict[1].status));
    assert.equal((await record(order)).cancels,1);

    await memberships.enroll(user);
    const failed = await prepare(user);
    const before = await record(failed);
    await pool.query(`CREATE FUNCTION booking.reject_lab_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Synthetic ledger failure'; END $$;
      CREATE TRIGGER reject_lab_reversal BEFORE INSERT ON booking.loyalty_point_transactions
      FOR EACH ROW WHEN (NEW.transaction_type='REVERSAL') EXECUTE FUNCTION booking.reject_lab_reversal();`);
    const key = randomUUID();
    try {
      await refund(failed.payment,key).expect(500);
      assert.deepEqual(await record(failed),before);
      assert.equal((await tier(user)).balance,'100');
    } finally {
      await pool.query(`DROP TRIGGER reject_lab_reversal ON booking.loyalty_point_transactions;
        DROP FUNCTION booking.reject_lab_reversal();`);
    }
    await refund(failed.payment,key).expect(201);
    assert.equal((await record(failed)).cancels,1);
  });

  await runCase(['010/TC-03'],'full reversal copies EARN audit, uses signed points, keeps lifetime and drops tier while inactive',async () => {
    const user = randomUUID();
    await memberships.enroll(user);
    const fixture = await prepare(user,1009999);
    const before = await tier(user);
    assert.equal(before.tier.current_tier,'SILVER');
    assert.equal(before.balance,'100');
    await memberships.updateStatus(user,'INACTIVE',0);
    const query = (type) => pool.query(`
      SELECT id, membership_id,source_payment_id,points_delta::text,eligible_amount_vnd::text,
        earn_rate_vnd,policy_version,membership_version,created_at,reverses_transaction_id,refund_id
      FROM booking.loyalty_point_transactions WHERE source_payment_id=$1 AND transaction_type=$2`,
    [fixture.payment,type]).then(({rows})=>rows[0]);
    const earn = await query('EARN');
    const key = randomUUID();
    const result = (await refund(fixture.payment,key,defaults,'MANAGER').expect(201)).body.data;
    await refund(fixture.payment,key,defaults,'MANAGER').expect('Idempotency-Replayed','true').expect(200);
    const reversal = await query('REVERSAL');
    assert.deepEqual(await query('EARN'),earn);
    assert.deepEqual(reversal,{ ...earn,id:reversal.id,points_delta:'-100',
      created_at:new Date(result.completed_at),reverses_transaction_id:earn.id,refund_id:result.id });
    const after = await tier(user);
    assert.equal(after.total_earned,'100');
    assert.equal(after.balance,'0');
    assert.equal(after.tier.qualifying_points,'0');
    assert.equal(after.tier.current_tier,'STANDARD');
    assert.equal(after.tier.membership_eligible,false);
    assert.deepEqual(after.transactions.map(({transaction_type,points_delta})=>[transaction_type,points_delta]),
      [['REVERSAL','-100'],['EARN','100']]);
    assert.equal((await record(fixture)).reversals,1);
  });

  await runCase(['010/TC-04'],'own and staff privacy, role/snapshot boundaries, billing net and authoritative amount constraints',async () => {
    const user = randomUUID(), fixture = await prepare(user);
    const billing = () => get(`/api/v1/payments/bookings/${fixture.booking}/summary`,user).expect(200);
    const before = (await billing()).body.data;
    assert.equal(before.room.paid_amount,fixture.amount);
    assert.equal(before.room.refunded_amount,undefined);
    await owner(fixture.booking,user).expect(200,{ data:null });
    await owner(fixture.booking,other).expect(404);
    for (const role of ['USER','CUSTOMER','RECEPTIONIST','HOUSEKEEPING','SUPPORT']) {
      await refund(fixture.payment,randomUUID(),defaults,role).expect(403);
    }
    await refund(fixture.payment,randomUUID(),{ reason:'Invalid amount',amount:15 }).expect(400);
    await refund(fixture.payment,randomUUID(),{ reason:'  ' }).expect(400);
    const insert = (amount) => pool.query(`INSERT INTO booking.refunds
      (payment_id,amount,currency,provider,status,actor_id,idempotency_key,reason,created_at,completed_at)
      VALUES ($1,$2,'VND','MOCK','SUCCEEDED',$3,$4,'Constraint test',now(),now())`,
    [fixture.payment,amount,staff,randomUUID()]);
    await assert.rejects(insert(fixture.amount-1),{ code:'23503' });
    await assert.rejects(insert(fixture.amount),{ code:'23514' });
    await refund(fixture.payment,randomUUID()).expect(201);
    const after = (await billing()).body.data;
    assert.deepEqual(after.room,{
      booked_amount:fixture.amount, charged_amount:0, paid_amount:0, due_amount:0, status:'NOT_DUE',
      original_payment_amount:fixture.amount, gross_paid_amount:fixture.amount,
      refunded_amount:fixture.amount, net_paid_amount:0,
    });
    assert.deepEqual(after.totals,{ charged_amount:0,paid_amount:0,due_amount:0 });
    const receipt = (await owner(fixture.booking,user).set('X-Request-Id','refund-ci')
      .expect('X-Request-Id','refund-ci').expect('Cache-Control','no-store').expect(200)).body.data;
    for (const field of ['actor_id','reason','idempotency_key']) assert.equal(receipt[field],undefined);
    const list = (role) => get(staffPath+`?booking_id=${fixture.booking}&filter=REFUNDED`,staff,role).expect(200);
    const desk = (await list('RECEPTIONIST')).body;
    const audit = (await list('MANAGER')).body;
    assert.equal(desk.data[0].refund.actor_id,undefined);
    assert.equal(audit.data[0].refund.actor_id,staff);
    assert.equal(audit.data[0].refund.idempotency_key,undefined);
    assert.equal(audit.meta.has_more,false);
    await owner(fixture.booking,other).expect(404);
    await get(staffPath,other,'SUPPORT').expect(403);
  });
}

export async function verifyRefundUpgrade({ old, pool, customer, seedRoom, seedBooking, migrateBoth, ledger, migrations }) {
  await runCase(['010/TC-06'],'012 clean, upgrade 011 with real EARN and unchanged tier and billing, and safe rerun',async () => {
    const available = await migrations('booking-service');
    const existing = available.slice(0,12);
    assert.deepEqual(await ledger(pool,'booking'),available);
    assert.deepEqual(await ledger(old,'booking'),existing.slice(0,11));
    const room = randomUUID(), booking = randomUUID();
    await seedRoom(old,room);
    await seedBooking(old,booking,room,customer,90,'CONFIRMED',1000000);
    const service = paidVia(old);
    const {payment} = await service.prepare(customer,booking,randomUUID());
    assert.equal((await service.finalize(booking,payment.id,outcome)).status,'SUCCEEDED');
    const readTier = () => new LoyaltyRepository(old).summary({userId:customer},{page:1,limit:20,include_tier:'true'});
    const snapshot = (after = false) => old.query(`SELECT
      (SELECT jsonb_agg(to_jsonb(b) ORDER BY id) FROM booking.bookings b) AS bookings,
      (SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM booking.payments p) AS payments,
      (SELECT jsonb_agg(to_jsonb(o) ORDER BY id) FROM booking.service_orders o) AS orders,
      (SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM booking.memberships m) AS members,
      (SELECT jsonb_agg(to_jsonb(l) ${after ? "- 'refund_id' - 'reverses_transaction_id'" : ''} ORDER BY id)
        FROM booking.loyalty_point_transactions l) AS entries`).then(({rows})=>rows[0]);
    const before = await snapshot(), beforeTier = await readTier();
    assert.equal(beforeTier.tier.current_tier,'SILVER');
    assert.equal(before.entries.length,1);
    const [firstOld, firstClean, rerunOld] = await migrateBoth();
    assert.deepEqual(firstOld.trim().split(/\r?\n/).map((line)=>JSON.parse(line).version),['012_refunds.sql']);
    assert.equal(firstClean.trim(),'');
    assert.equal(rerunOld.trim(),'');
    assert.deepEqual(await ledger(old,'booking'),existing);
    assert.deepEqual(await snapshot(true),before);
    assert.deepEqual(await readTier(),beforeTier);
    assert.equal((await old.query('SELECT count(*)::int AS n FROM booking.refunds')).rows[0].n,0);
  });
}
