import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { BookingRepository } from '../../services/booking-service/src/repositories/booking-repository.js';
import { MembershipRepository } from '../../services/booking-service/src/modules/commerce/membership-repository.js';
import { PaymentService } from '../../services/booking-service/src/services/payment-service.js';
import { MockPaymentProvider } from '../../services/booking-service/src/services/payment-provider.js';
import { runCase } from './support.mjs';

export async function verifyLoyalty({pool, app, request, token, staff, seedRoom, seedBooking, fixtureCatalog}) {
  const repository = new BookingRepository(pool), memberships = new MembershipRepository(pool);
  const service = new PaymentService(repository, new MockPaymentProvider());
  const success = {success:true,transactionId:'MOCK-LOYALTY-LAB'};
  const failed = {success:false,failureReason:'CI payment declined'};
  const endpoint = '/api/v1/membership/me/loyalty';
  const own = (owner, query = '', role = 'USER') => request(app).get(endpoint + query).set('Authorization','Bearer ' + token(owner,role));
  const balance = async (owner, query) => (await own(owner,query).expect(200)).body.data;
  const staffRead = (id, role) => request(app).get(`/api/v1/membership/manage/${id}/loyalty`).set('Authorization','Bearer ' + token(staff,role));
  const begin = async (user, amount = 100000) => {
    const booking = randomUUID(), room = randomUUID(), key = randomUUID();
    await seedRoom(pool,room);
    await seedBooking(pool,booking,room,user,140,'CONFIRMED',amount);
    const created = await service.prepare(user,booking,key);
    return {booking,key,id:created.payment.id};
  };
  const finish = (p, outcome = success, handler = service) => handler.finalize(p.booking,p.id,outcome);
  const ledger = (id) => pool.query(`SELECT id, points_delta::text, eligible_amount_vnd::text, earn_rate_vnd,
    policy_version, membership_version FROM booking.loyalty_point_transactions WHERE source_payment_id=$1`,[id]).then(({rows}) => rows);
  let lookupUser, lookupMember;

  await runCase(['008/TC-01'], 'eligible room-only floor, no points for failure, pending, inactive or historical payment', async () => {
    lookupUser = randomUUID();
    const early = await begin(lookupUser);
    assert.equal((await finish(early)).status,'SUCCEEDED');
    assert.deepEqual(await ledger(early.id),[]);
    const {membership} = await memberships.enroll(lookupUser);
    lookupMember = membership;
    assert.equal((await balance(lookupUser)).balance,'0');
    const paid = await begin(lookupUser,19999);
    await pool.query(`INSERT INTO booking.service_orders
      (booking_id,service_id,user_id,service_name,quantity,unit_price,currency,idempotency_key,status,version,status_changed_at)
      VALUES($1,$2,$3,'Excluded service snapshot',1,120000,'VND',$4,'COMPLETED',3,clock_timestamp())`,
    [paid.booking,fixtureCatalog,lookupUser,randomUUID()]);
    assert.equal((await finish(paid)).status,'SUCCEEDED');
    const next = await begin(lookupUser,30000);
    assert.equal((await finish(next)).status,'SUCCEEDED');
    const tiny = await begin(lookupUser,9999);
    assert.equal((await finish(tiny)).status,'SUCCEEDED');
    const pending = await begin(lookupUser,60000);
    const declined = await begin(lookupUser,120000);
    assert.equal((await finish(declined,failed)).status,'FAILED');
    for (const candidate of [tiny,pending,declined,early]) assert.deepEqual(await ledger(candidate.id),[]);
    assert.deepEqual((await ledger(paid.id)).map(({points_delta,eligible_amount_vnd,earn_rate_vnd,policy_version}) =>
      [points_delta,eligible_amount_vnd,earn_rate_vnd,policy_version]),[['1','19999',10000,'ROOM_MOCK_V1']]);
    const history = await balance(lookupUser);
    assert.equal(history.balance,'4');
    assert.equal(history.total_earned,'4');
    await memberships.updateStatus(lookupUser,'INACTIVE',0);
    const inactive = await begin(lookupUser);
    await finish(inactive);
    assert.deepEqual(await ledger(inactive.id),[]);
    assert.deepEqual(await balance(lookupUser),history);

    const historicalUser = randomUUID();
    await pool.query(`INSERT INTO booking.memberships(user_id,joined_at,updated_at)
      VALUES($1,'2026-12-04T00:00:00Z','2026-12-04T00:00:00Z')`,[historicalUser]);
    const historical = await begin(historicalUser);
    await pool.query(`UPDATE booking.payments SET status='SUCCEEDED', paid_at='2026-12-05T16:59:59Z',
      provider_transaction_id='MOCK-PRE-POLICY' WHERE id=$1`,[historical.id]);
    assert.deepEqual(await ledger(historical.id),[]);
    const previous = randomUUID();
    await memberships.enroll(previous);
    const beforeJoin = await begin(previous);
    await pool.query(`UPDATE booking.payments p SET status='SUCCEEDED',paid_at=m.joined_at - interval '1 second',
      provider_transaction_id='MOCK-PRE-ENROLLMENT' FROM booking.memberships m WHERE p.id=$1 AND m.user_id=$2`,[beforeJoin.id,previous]);
    assert.deepEqual(await ledger(beforeJoin.id),[]);
  });

  await runCase(['008/TC-02'], 'competing payment finalizations and HTTP replay award once with unique-source protection', async () => {
    const user = randomUUID();
    await memberships.enroll(user);
    const pending = await begin(user);
    const [a,b] = await Promise.all([finish(pending),finish(pending)]);
    assert.equal(a.id,b.id);
    assert.equal(a.status,'SUCCEEDED');
    assert.equal(b.status,'SUCCEEDED');
    await request(app).post(`/api/v1/bookings/${pending.booking}/payments`).set('Authorization','Bearer ' + token(user))
      .set('Idempotency-Key',pending.key).send({provider:'MOCK'}).expect('Idempotency-Replayed','true').expect(200);
    assert.equal((await ledger(pending.id)).length,1);
    await assert.rejects(pool.query(`INSERT INTO booking.loyalty_point_transactions
      (membership_id,source_payment_id,transaction_type,points_delta,eligible_amount_vnd,earn_rate_vnd,policy_version,membership_version)
      SELECT membership_id,source_payment_id,transaction_type,points_delta,eligible_amount_vnd,earn_rate_vnd,policy_version,membership_version
      FROM booking.loyalty_point_transactions WHERE source_payment_id=$1`,[pending.id]),{code:'23505'});
  });

  await runCase(['008/TC-03'], 'enrollment not yet committed is ineligible, enrollment committed before finalize earns', async () => {
    const user = randomUUID();
    const pending = await begin(user);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('INSERT INTO booking.memberships(user_id) VALUES($1)',[user]);
      assert.equal((await finish(pending)).status,'SUCCEEDED');
      assert.deepEqual(await ledger(pending.id),[]);
      await client.query('COMMIT');
    } finally { await client.query('ROLLBACK'); client.release(); }
    assert.equal((await balance(user)).balance,'0');
    const after = randomUUID();
    const inFlight = await begin(after);
    await memberships.enroll(after);
    await finish(inFlight);
    assert.equal((await ledger(inFlight.id))[0].points_delta,'10');
  });

  async function blocked(pid) {
    for (let i=0;i<50;i+=1) {
      const response = await pool.query('SELECT cardinality(pg_blocking_pids($1)) > 0 AS blocked',[pid]);
      if (response.rows[0].blocked) return;
      await sleep(25);
    }
    assert.fail('Expected a real PostgreSQL lock wait');
  }
  const controlled = (tap, hold) => new PaymentService({
    findBookingForPayment:repository.findBookingForPayment.bind(repository),
    getPayment:repository.getPayment.bind(repository),
    markPaymentSucceeded:repository.markPaymentSucceeded.bind(repository),
    markPaymentFailed:repository.markPaymentFailed.bind(repository),
    transaction: (work) => repository.transaction(async (db) => {
      tap?.((await db.query('SELECT pg_backend_pid() AS id')).rows[0].id);
      const result = await work(db);
      if (hold) await hold();
      return result;
    }),
  });

  await runCase(['008/TC-04'], 'Membership update and payment hold both lock orders, then reactivation earns', async () => {
    const user = randomUUID();
    await memberships.enroll(user);
    const first = await begin(user), holder = await pool.connect();
    const started = Promise.withResolvers();
    let waiting;
    try {
      await holder.query('BEGIN');
      await new MembershipRepository(holder).updateStatus(user,'INACTIVE',0);
      waiting = finish(first,success,controlled(started.resolve));
      await blocked(await Promise.race([started.promise,waiting]));
      await holder.query('COMMIT');
      assert.equal((await waiting).status,'SUCCEEDED');
    } finally { await holder.query('ROLLBACK'); holder.release(); if (waiting) await waiting; }
    assert.deepEqual(await ledger(first.id),[]);

    await memberships.updateStatus(user,'ACTIVE',1);
    const next = await begin(user);
    const earned = Promise.withResolvers(), release = Promise.withResolvers();
    const accruing = finish(next,success,controlled(null,async () => { earned.resolve(); await release.promise; }));
    const writer = await pool.connect();
    let pausing;
    try {
      await Promise.race([earned.promise,accruing]);
      const pid = (await writer.query('SELECT pg_backend_pid() AS id')).rows[0].id;
      pausing = new MembershipRepository(writer).updateStatus(user,'INACTIVE',2);
      await blocked(pid);
      release.resolve();
      assert.equal((await accruing).status,'SUCCEEDED');
      assert.equal((await pausing).status,'INACTIVE');
    } finally { release.resolve(); await accruing; if (pausing) await pausing; writer.release(); }
    assert.equal((await ledger(next.id))[0].membership_version,2);
    await memberships.updateStatus(user,'ACTIVE',3);
    const resumed = await begin(user,25000);
    await finish(resumed);
    assert.equal((await ledger(resumed.id))[0].membership_version,4);
    assert.equal((await balance(user)).balance,'12');
  });

  await runCase(['008/TC-05'], 'ledger rejection rolls back success; stale recovery never earns and new attempt can earn', async () => {
    const user = randomUUID();
    await memberships.enroll(user);
    const attempt = await begin(user);
    await pool.query(`ALTER TABLE booking.loyalty_point_transactions
      ADD CONSTRAINT ci_reject_loyalty CHECK (policy_version <> 'ROOM_MOCK_V1') NOT VALID`);
    try {
      await assert.rejects(finish(attempt),{code:'23514'});
      const status = (await pool.query('SELECT status,paid_at FROM booking.payments WHERE id=$1',[attempt.id])).rows[0];
      assert.deepEqual(status,{status:'PENDING',paid_at:null});
      assert.deepEqual(await ledger(attempt.id),[]);
    } finally { await pool.query('ALTER TABLE booking.loyalty_point_transactions DROP CONSTRAINT ci_reject_loyalty'); }
    await pool.query("UPDATE booking.payments SET created_at=clock_timestamp()-interval '31 seconds' WHERE id=$1",[attempt.id]);
    assert.equal((await service.recoverDemoPayment(attempt.id,new Map([[attempt.booking,'SUCCESS']]))).status,'FAILED');
    assert.equal((await finish(attempt)).status,'FAILED');
    assert.deepEqual(await ledger(attempt.id),[]);
    const retry = await service.prepare(user,attempt.booking,randomUUID());
    assert.equal((await finish({booking:attempt.booking,id:retry.payment.id})).status,'SUCCEEDED');
    assert.equal((await ledger(retry.payment.id)).length,1);

    const slowRoom = randomUUID(), slowBooking = randomUUID();
    await seedRoom(pool,slowRoom);
    await seedBooking(pool,slowBooking,slowRoom,user,140);
    const release = Promise.withResolvers();
    const provider = { charge: () => release.promise };
    const timed = new PaymentService(repository,provider,{providerTimeoutMs:30});
    const timedPayment = await timed.create(user,slowBooking,randomUUID());
    assert.equal(timedPayment.payment.status,'FAILED');
    assert.match(timedPayment.payment.failure_reason,/timed out/);
    release.resolve(success);
    assert.equal((await service.finalize(slowBooking,timedPayment.payment.id,success)).status,'FAILED');
    assert.deepEqual(await ledger(timedPayment.payment.id),[]);
  });

  await runCase(['008/TC-06'], 'BIGINT floor and totals are exact beyond JavaScript safe integers, with stable pages and immutable entries', async () => {
    const user = randomUUID(), extreme = '9223372036854775807', points = BigInt(extreme) / 10000n;
    await memberships.enroll(user);
    for (let i=0;i<11;i+=1) {
      const fixture = await begin(user);
      await pool.query('UPDATE booking.bookings SET total_price=$2::bigint WHERE id=$1',[fixture.booking,extreme]);
      await pool.query('UPDATE booking.payments SET amount=$2::bigint WHERE id=$1',[fixture.id,extreme]);
      await finish(fixture);
      const [entry] = await ledger(fixture.id);
      assert.equal(entry.points_delta,String(points));
      assert.equal(entry.eligible_amount_vnd,extreme);
    }
    const expectTotal = String(11n * points);
    const first = await balance(user,'?page=1&limit=10');
    const second = await balance(user,'?page=2&limit=10');
    assert.equal(first.balance,expectTotal);
    assert.equal(second.total_earned,expectTotal);
    assert.equal(first.meta.total,'11');
    assert.equal(second.meta.total,'11');
    const transactionIds = [...first.transactions,...second.transactions].map(({id}) => id);
    assert.equal(new Set(transactionIds).size,11);
    assert.deepEqual((await balance(user,'?page=1&limit=10')).transactions,first.transactions);
    const next = await begin(user);
    const staged = Promise.withResolvers(), release = Promise.withResolvers();
    const finalize = finish(next,success,controlled(null,async () => { staged.resolve(); await release.promise; }));
    try {
      await Promise.race([staged.promise,finalize]);
      assert.deepEqual(await balance(user,'?page=1&limit=10'),first);
    } finally { release.resolve(); await finalize; }
    const after = await balance(user,'?page=1&limit=10');
    assert.equal(after.balance,String(BigInt(expectTotal) + 10n));
    assert.equal(after.meta.total,'12');
    assert.equal(after.transactions[0].points_delta,'10');
    await assert.rejects(pool.query('UPDATE booking.loyalty_point_transactions SET points_delta=1 WHERE id=$1',[transactionIds[0]]),{code:'55000'});
    await assert.rejects(pool.query('DELETE FROM booking.loyalty_point_transactions WHERE id=$1',[transactionIds[0]]),{code:'55000'});
  });

  await runCase(['008/TC-07'], 'actual API scopes Membership Loyalty reads, authorizes staff and exposes only public transaction fields', async () => {
    const target = `/api/v1/membership/manage/${lookupMember.id}/loyalty`;
    const before = (await pool.query('SELECT count(*)::int AS n FROM booking.loyalty_point_transactions')).rows[0].n;
    await request(app).get(endpoint).expect(401).expect('Cache-Control','no-store');
    await request(app).get(endpoint).set('Authorization','Bearer ' + token(lookupUser,'USER',-1)).expect(401);
    assert.equal((await own(randomUUID()).expect(200)).body.data,null);
    await own(lookupUser,'?membership_id=' + lookupMember.id).expect(400);
    for (const role of ['USER','CUSTOMER','RECEPTIONIST','HOUSEKEEPING','SUPPORT']) await staffRead(lookupMember.id,role).expect(403);
    const data = (await staffRead(lookupMember.id,'MANAGER').expect('Cache-Control','no-store').expect(200)).body.data;
    assert.deepEqual(data,await balance(lookupUser));
    assert.deepEqual((await staffRead(lookupMember.id,'ADMIN').expect(200)).body.data,data);
    assert.deepEqual(Object.keys(data.transactions[0]).sort(),['created_at','id','points_delta','transaction_type']);
    await staffRead(randomUUID(),'ADMIN').expect(404);
    await request(app).post(target).set('Authorization','Bearer ' + token(staff,'ADMIN')).send({delta:7}).expect(404);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM booking.loyalty_point_transactions')).rows[0].n,before);
  });
}
