import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BookingRepository } from '../../services/booking-service/src/repositories/booking-repository.js';
import { MembershipRepository } from '../../services/booking-service/src/modules/commerce/membership-repository.js';
import { MockPaymentProvider } from '../../services/booking-service/src/services/payment-provider.js';
import { PaymentService } from '../../services/booking-service/src/services/payment-service.js';
import { runCase } from './support.mjs';

export async function verifyTiers({pool,app,request,token,staff,seedRoom,seedBooking,seedOrder,fixtureCatalog}) {
  const memberships = new MembershipRepository(pool);
  const repository = new BookingRepository(pool);
  const provider = new MockPaymentProvider();
  const payments = new PaymentService(repository,provider);
  const base = '/api/v1/membership', flag = '?include_tier=true';
  const own = base + '/me/loyalty', staffPath = (id) => `${base}/manage/${id}/loyalty`;
  const http = (path, user, role='USER') => request(app).get(path).set('Authorization','Bearer '+token(user,role));
  const tierFor = async (user) => (await http(own+flag,user).expect(200)).body.data;
  const outcome = {success:true,transactionId:'MOCK-TIER-LAB'};
  async function prepare(user,amount) {
    const id = randomUUID(), room = randomUUID(), key = randomUUID();
    await seedRoom(pool,room);
    await seedBooking(pool,id,room,user,140,'CONFIRMED',amount);
    const {payment} = await payments.prepare(user,id,key);
    return {booking:id, id:payment.id,key};
  }
  async function earn(user,points) {
    const pending = await prepare(user,points*10000);
    assert.equal((await payments.finalize(pending.booking,pending.id,outcome)).status,'SUCCEEDED');
  }

  await runCase(['009/TC-01'],'tier threshold edges and exact decimals from genuine PostgreSQL payment accrual',async () => {
    const user = randomUUID();
    await memberships.enroll(user);
    for (const [topUp,current,amount,remaining,progress] of [
      [0,'STANDARD','0','100',0],[99,'STANDARD','99','1',9900],[1,'SILVER','100','200',0],
      [199,'SILVER','299','1',9950],[1,'GOLD','300','300',0],[299,'GOLD','599','1',9966],
      [1,'PLATINUM','600','0',10000],
    ]) {
      if (topUp) await earn(user,topUp);
      const snapshot = await tierFor(user);
      assert.equal(snapshot.tier.current_tier,current);
      assert.equal(snapshot.tier.qualifying_points,amount);
      assert.equal(snapshot.tier.remaining_points,remaining);
      assert.equal(snapshot.tier.progress_bps,progress);
      assert.equal(snapshot.balance,amount);
      assert.equal(snapshot.total_earned,amount);
      assert.equal(snapshot.tier.policy_version,'TIER_INTERNAL_V1');
    }
    const large = randomUUID(), maxBigint = '9223372036854775807';
    await memberships.enroll(large);
    for (let i=0;i<10;i+=1) {
      const pending = await prepare(large,10000);
      await pool.query('UPDATE booking.bookings SET total_price=$2::bigint WHERE id=$1',[pending.booking,maxBigint]);
      await pool.query('UPDATE booking.payments SET amount=$2::bigint WHERE id=$1',[pending.id,maxBigint]);
      await payments.finalize(pending.booking,pending.id,outcome);
    }
    const expected = String((BigInt(maxBigint)/10000n)*10n);
    assert.ok(BigInt(expected) > BigInt(Number.MAX_SAFE_INTEGER));
    const top = (await tierFor(large)).tier;
    assert.equal(top.qualifying_points,expected);
    assert.equal(top.current_tier,'PLATINUM');
    assert.equal(top.next_tier,null);
    assert.equal(top.next_threshold,null);
    assert.equal(top.remaining_points,'0');
    assert.deepEqual(top.catalog.map(({code,threshold})=>[code,threshold]),
      [['STANDARD','0'],['SILVER','100'],['GOLD','300'],['PLATINUM','600']]);
    assert.deepEqual(new Set(top.benefits.map(({status})=>status)),new Set(['AVAILABLE','PLANNED','DEPENDENCY']));
  });

  await runCase(['009/TC-02'],'tier, points and history advance together after commit; replay, failure and paused reads preserve data',async () => {
    const user = randomUUID();
    await memberships.enroll(user);
    await earn(user,99);
    const next = await prepare(user,10000);
    await seedOrder(pool,randomUUID(),next.booking,fixtureCatalog,'Unchanged tier lab order',120000);
    const snapshot = () => pool.query(`SELECT
      (SELECT total_price::text FROM booking.bookings WHERE id=$1) AS booked,
      (SELECT amount::text FROM booking.payments WHERE id=$2) AS paid,
      (SELECT jsonb_agg(to_jsonb(o) ORDER BY id) FROM booking.service_orders o WHERE booking_id=$1) AS orders`,
    [next.booking,next.id]).then(({rows})=>rows[0]);
    const prices = await snapshot();
    const before = await tierFor(user), staged = Promise.withResolvers(), release = Promise.withResolvers();
    const delayed = new PaymentService({
      findBookingForPayment:repository.findBookingForPayment.bind(repository),getPayment:repository.getPayment.bind(repository),
      markPaymentSucceeded:repository.markPaymentSucceeded.bind(repository),
      transaction: (work) => repository.transaction(async (db)=>{
        const value = await work(db);
        staged.resolve();
        await release.promise;
        return value;
      }),
    },provider);
    const update = delayed.finalize(next.booking,next.id,outcome);
    try {
      await Promise.race([staged.promise,update]);
      assert.deepEqual(await tierFor(user),before);
    } finally { release.resolve(); await update; }
    const after = await tierFor(user);
    assert.equal(after.balance,'100');
    assert.equal(after.tier.qualifying_points,'100');
    assert.equal(after.tier.current_tier,'SILVER');
    assert.equal(after.meta.total,'2');
    const replay = await request(app).post(`/api/v1/bookings/${next.booking}/payments`)
      .set('Authorization','Bearer '+token(user)).set('Idempotency-Key',next.key).send({provider:'MOCK'})
      .expect('Idempotency-Replayed','true').expect(200);
    assert.equal(replay.body.data.id,next.id);
    const failed = await prepare(user,9000000);
    assert.equal((await payments.finalize(failed.booking,failed.id,{success:false,failureReason:'Synthetic decline'})).status,'FAILED');
    assert.deepEqual(await tierFor(user),after);
    await memberships.updateStatus(user,'INACTIVE',0);
    const paused = await tierFor(user);
    assert.deepEqual(paused,{...after,tier:{...after.tier,membership_eligible:false}});
    await memberships.updateStatus(user,'ACTIVE',1);
    assert.deepEqual(await tierFor(user),after);
    assert.deepEqual(await snapshot(),prices);
  });

  await runCase(['009/TC-03'],'legacy and canonical own, staff scope and no-store with compatible 008 response',async () => {
    const owner = randomUUID(), foreign = randomUUID();
    const {membership} = await memberships.enroll(owner);
    await request(app).get(own+flag).expect(401);
    await http(own+flag,foreign).expect(200,{data:null});
    const before = (await http(own,owner).expect(200)).body.data;
    assert.equal(Object.hasOwn(before,'tier'),false);
    const legacy = (await http(own+flag,owner).set('X-Request-Id','tier-ci').expect('X-Request-Id','tier-ci')
      .expect('Cache-Control','no-store').expect(200)).body.data;
    const {tier,...loyalty} = legacy;
    assert.deepEqual(loyalty,before);
    assert.equal(tier.current_tier,'STANDARD');
    assert.deepEqual((await http(own+flag,owner,'CUSTOMER').expect(200)).body.data,legacy);
    for (const role of ['USER','CUSTOMER','RECEPTIONIST','HOUSEKEEPING','SUPPORT']) {
      await http(staffPath(membership.id)+flag,foreign,role).expect(403);
    }
    for (const role of ['MANAGER','ADMIN']) {
      assert.deepEqual((await http(staffPath(membership.id)+flag,staff,role).expect(200)).body.data,legacy);
    }
    await http(staffPath(randomUUID())+flag,staff,'ADMIN').expect(404);
    await http(own+'?include_tier=no',owner).expect(400);
    await request(app).patch(own).set('Authorization','Bearer '+token(owner)).send({tier:'GOLD'}).expect(404);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM booking.loyalty_point_transactions WHERE membership_id=$1',
      [membership.id])).rows[0].n,0);
  });
}
