import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { MembershipRepository } from '../../services/booking-service/src/modules/commerce/membership-repository.js';
import { runCase } from './support.mjs';

const date=(days)=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
const instant=(minutes)=>new Date(Date.now()+minutes*60000).toISOString();
const promos='/api/v1/promotions';
const vouchers='/api/v1/vouchers/manage';
const defaults=()=>({
  name:'CI campaign '+randomUUID().slice(0,8),description:'Synthetic price test',
  discount_type:'PERCENT_BPS',discount_value:2000,max_discount:null,min_amount:0,
  starts_at:instant(-15),ends_at:instant(30),active:true,visibility:'PUBLIC',
  requires_membership:false,minimum_tier:null,usage_limit:null,per_user_limit:null,
});

export async function verifyPromotions({pool,app,request,token,staff,customer,seedRoom,seedBooking}) {
  const memberships=new MembershipRepository(pool);
  const auth=(req,user=staff,role='ADMIN')=>req.set('Authorization','Bearer '+token(user,role));
  const campaign=async (fields={},role='ADMIN')=>{
    const rule={...defaults(),...fields};
    const {body:{data}}=await auth(request(app).post(promos+'/manage'),staff,role).send(rule).expect(201);
    return {rule,data};
  };
  const makeVoucher=async (promotion,active=true,code='CI-'+randomUUID().slice(0,8))=>
    (await auth(request(app).post(vouchers)).send({promotion_id:promotion,active,code}).expect(201)).body.data;
  const voucherUpdate=(item,active)=>auth(request(app).patch(vouchers+'/'+item.id))
    .send({code:item.code,active,expected_version:item.version});
  const quote=(payload,user=customer)=>auth(request(app).post(promos+'/quote'),user,'USER').send(payload);
  const checked=async (payload,user=customer)=>(await quote(payload,user).expect(200)).body.data;
  const pricing=(payload,quoted)=>({...payload,price_confirmation:quoted.price_confirmation});
  const booking=(payload,user=customer,key=randomUUID())=>auth(request(app).post('/api/v1/bookings'),user,'USER')
    .set('Idempotency-Key',key).send(payload);
  const pay=(id,user)=>auth(request(app).post(`/api/v1/bookings/${id}/payments`),user,'USER')
    .set('Idempotency-Key',randomUUID()).send({provider:'MOCK'});
  const status=(id,user)=>auth(request(app).get(`/api/v1/payments/bookings/${id}/summary`),user,'USER');
  const uses=(id)=>pool.query('SELECT count(*)::int AS n FROM booking.bookings WHERE promotion_id=$1',[id]).then(({rows})=>rows[0].n);
  async function stay(price=1000000,offset=8) {
    const room=randomUUID();
    await seedRoom(pool,room);
    await pool.query('UPDATE booking.rooms SET price_per_night=$2 WHERE id=$1',[room,price]);
    return {room_id:room,check_in_date:date(offset),check_out_date:date(offset+1),guests:1};
  }

  await runCase(['012/TC-01'],'authoritative fixed and bps pricing, boundaries, private voucher, tamper and stale quote',async ()=>{
    const base=await stay(100001);
    const {data:p}=await campaign({discount_value:3333,max_discount:33300,min_amount:100001});
    const payload={...base,promotion_id:p.id};
    const q=await checked(payload);
    assert.deepEqual([q.pricing.original_amount,q.pricing.discount_amount,q.pricing.final_amount],['100001','33300','66701']);
    assert.equal(await uses(p.id),0);
    await quote({...payload,total_price:1}).expect(400);
    await booking({...pricing(payload,q),discount_amount:1}).expect(400);
    await booking({...pricing(payload,q),price_confirmation:'0'.repeat(64)}).expect(409);
    await pool.query('UPDATE booking.rooms SET price_per_night=101001 WHERE id=$1',[base.room_id]);
    assert.equal((await booking(pricing(payload,q)).expect(409)).body.error.code,'PRICE_CHANGED');
    assert.equal(await uses(p.id),0);
    const fixed=(await campaign({discount_type:'FIXED_VND',discount_value:11000})).data;
    assert.equal((await checked({...base,promotion_id:fixed.id})).pricing.discount_amount,'11000');
    const tooCheap=(await campaign({min_amount:200000})).data;
    assert.equal((await quote({...base,promotion_id:tooCheap.id}).expect(409)).body.error.code,'PROMOTION_MINIMUM');
    const free=(await campaign({discount_value:10000})).data;
    assert.equal((await quote({...base,promotion_id:free.id}).expect(409)).body.error.code,'PROMOTION_AMOUNT_INVALID');
    const tiny=(await campaign({discount_value:1})).data;
    await quote({...await stay(1),promotion_id:tiny.id}).expect(409);
    const hidden=(await campaign({visibility:'PRIVATE'})).data;
    const active=await makeVoucher(hidden.id), paused=await makeVoucher(hidden.id,false);
    await quote({...base,promotion_id:hidden.id}).expect(409);
    await quote({...base,voucher_code:paused.code}).expect(409);
    await quote({...base,voucher_code:'NOT-FOUND'}).expect(409);
    await checked({...base,voucher_code:' '+active.code.toLowerCase()+' '});
    for (const [start,end] of [[-20,-10],[10,20]]) {
      const period=(await campaign({starts_at:instant(start),ends_at:instant(end)})).data;
      const code=await makeVoucher(period.id);
      await quote({...base,voucher_code:code.code}).expect(409);
    }
    const list=(await request(app).get(promos+'?limit=100').expect('Cache-Control','no-store').expect(200)).body.data;
    assert.ok(list.some(({id})=>id===p.id));
    assert.ok(!list.some(({id})=>id===hidden.id));
    assert.ok(!JSON.stringify(list).includes(active.code));
  });

  await runCase(['012/TC-02'],'legacy and new replay, last quota and per-user races, and overlap rollback',async ()=>{
    const old=await stay(), key=randomUUID();
    const legacy=(await booking(old,customer,key).expect(201)).body.data;
    const {rows:[saved]}=await pool.query('SELECT request_hash FROM booking.bookings WHERE id=$1',[legacy.id]);
    assert.equal(saved.request_hash,createHash('sha256').update(JSON.stringify(old)).digest('hex'));
    await booking(old,customer,key).expect('Idempotency-Replayed','true').expect(200);
    assert.equal(legacy.pricing,undefined);
    assert.equal((await booking({...old,guests:2},customer,key).expect(409)).body.error.code,'IDEMPOTENCY_KEY_REUSED');

    const scarce=(await campaign({usage_limit:1})).data;
    const code=await makeVoucher(scarce.id);
    const one=randomUUID(),two=randomUUID();
    const first={...await stay(),voucher_code:code.code};
    const second={...await stay(),voucher_code:code.code};
    const [q1,q2]=await Promise.all([checked(first,one),checked(second,two)]);
    const k1=randomUUID(), k2=randomUUID();
    const both=await Promise.all([booking(pricing(first,q1),one,k1),booking(pricing(second,q2),two,k2)]);
    assert.deepEqual(both.map(({status})=>status).sort(),[201,409]);
    const [winner, winnerQuote, user, winnerKey]=both[0].status===201 ? [first,q1,one,k1] : [second,q2,two,k2];
    await voucherUpdate(code,false).expect(200);
    await booking(pricing({...winner,voucher_code:' '+code.code.toLowerCase()+' '},winnerQuote),user,winnerKey)
      .expect('Idempotency-Replayed','true').expect(200);
    assert.equal((await booking({...pricing(winner,winnerQuote),price_confirmation:'1'.repeat(64)},user,winnerKey)
      .expect(409)).body.error.code,'IDEMPOTENCY_KEY_REUSED');
    assert.equal(await uses(scarce.id),1);

    const per=(await campaign({per_user_limit:1})).data;
    const perA={...await stay(),promotion_id:per.id},perB={...await stay(),promotion_id:per.id};
    const [a,b]=await Promise.all([checked(perA),checked(perB)]);
    const limit=await Promise.all([booking(pricing(perA,a)),booking(pricing(perB,b))]);
    assert.deepEqual(limit.map(({status})=>status).sort(),[201,409]);
    assert.equal(await uses(per.id),1);

    const reuse=(await campaign({usage_limit:1})).data;
    const reuseBody={...await stay(),promotion_id:reuse.id};
    const same=pricing(reuseBody,await checked(reuseBody)), sameKey=randomUUID();
    const twins=await Promise.all([booking(same,customer,sameKey),booking(same,customer,sameKey)]);
    assert.deepEqual(twins.map(({status})=>status).sort(),[200,201]);
    assert.equal(twins[0].body.data.id,twins[1].body.data.id);
    assert.equal(await uses(reuse.id),1);

    const overlap=(await campaign({usage_limit:1})).data;
    const plain=await stay();
    await booking(plain).expect(201);
    const attempted={...plain,promotion_id:overlap.id};
    assert.equal((await booking(pricing(attempted,await checked(attempted))).expect(409)).body.error.code,'ROOM_UNAVAILABLE');
    assert.equal(await uses(overlap.id),0);
    const next={...await stay(),promotion_id:overlap.id};
    await booking(pricing(next,await checked(next))).expect(201);
    assert.equal(await uses(overlap.id),1);
  });

  async function lockedChange(table,id,update,command,queryPattern) {
    const tx=await pool.connect();
    let pending;
    try {
      await tx.query('BEGIN');
      await tx.query(`SELECT id FROM booking.${table} WHERE id=$1 FOR NO KEY UPDATE`,[id]);
      pending=command().then((r)=>r);
      let waiting=false;
      for(let i=0;i<40&&!waiting;i+=1){
        const {rows:[row]}=await pool.query(`SELECT EXISTS(SELECT 1 FROM pg_stat_activity
          WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE $1) AS waiting`,[queryPattern]);
        waiting=row.waiting;
        if(!waiting) await delay(25);
      }
      assert.equal(waiting,true,'Checkout writer must wait for the authoritative row lock');
      await tx.query(update,[id]);
      await tx.query('COMMIT');
    } finally {await tx.query('ROLLBACK');tx.release();}
    assert.equal((await pending).body.error.code,'PRICE_CHANGED');
  }

  await runCase(['012/TC-03'],'concurrent rule/voucher/member changes and qualification snapshots',async ()=>{
    const p=(await campaign()).data;
    const v=await makeVoucher(p.id);
    const input={...await stay(),voucher_code:v.code};
    const end=pricing(input,await checked(input));
    await lockedChange('promotions',p.id,
      'UPDATE booking.promotions SET discount_value=1000,version=version+1 WHERE id=$1',
      ()=>booking(end),'%SELECT p.*,p.discount_value::text%');
    const fresh=pricing(input,await checked(input));
    await lockedChange('vouchers',v.id,'UPDATE booking.vouchers SET active=false,version=version+1 WHERE id=$1',
      ()=>booking(fresh),'%FROM booking.vouchers WHERE code=$1 AND promotion_id=$2 FOR NO KEY UPDATE%');
    assert.equal(await uses(p.id),0);

    const member=randomUUID();
    const {membership}=await memberships.enroll(member);
    const required=(await campaign({requires_membership:true,minimum_tier:'SILVER'})).data;
    const payload={...await stay(),promotion_id:required.id};
    assert.equal((await quote(payload,member).expect(409)).body.error.code,'PROMOTION_TIER_REQUIRED');
    const qualifying=await stay();
    const source=randomUUID();
    await seedBooking(pool,source,qualifying.room_id,member,35,'CONFIRMED',1000000);
    await pay(source,member).expect(201);
    const eligible=await checked(payload,member);
    assert.equal(eligible.pricing.policy.membership_tier,'SILVER');
    await lockedChange('memberships',membership.id,"UPDATE booking.memberships SET status='INACTIVE',version=version+1 WHERE id=$1",
      ()=>booking(pricing(payload,eligible),member),'%SELECT id,status FROM booking.memberships%FOR NO KEY UPDATE%');
    assert.equal((await quote(payload,member).expect(409)).body.error.code,'PROMOTION_MEMBERSHIP_REQUIRED');
    await memberships.updateStatus(member,'ACTIVE',1);
    const valid=await checked(payload,member);
    const {body:{data:saved}}=await booking(pricing(payload,valid),member).expect(201);
    await memberships.updateStatus(member,'INACTIVE',2);
    await assert.rejects(pool.query('UPDATE booking.bookings SET total_price=1 WHERE id=$1',[saved.id]),{code:'55000'});
    const read=(await auth(request(app).get('/api/v1/bookings/'+saved.id),member,'USER').expect(200)).body.data;
    assert.deepEqual(read.pricing,saved.pricing);
    assert.equal(read.pricing.policy.membership_tier,'SILVER');
  });

  await runCase(['012/TC-04'],'discounted payment, earning, invoice, refund, billing and adjustment use the final price',async ()=>{
    for (const role of ['USER','CUSTOMER','RECEPTIONIST','HOUSEKEEPING','SUPPORT']) {
      await auth(request(app).get(promos+'/manage'),staff,role).expect(403);
      await auth(request(app).post(vouchers),staff,role).send({}).expect(403);
    }
    const user=randomUUID();
    await memberships.enroll(user);
    const {data:p,rule}=await campaign({},'MANAGER');
    const v=await makeVoucher(p.id);
    await auth(request(app).post(vouchers)).send({promotion_id:p.id,active:true,code:v.code.toLowerCase()}).expect(409);
    const body={...await stay(),voucher_code:v.code};
    const q=await checked(body,user);
    assert.equal(q.estimated_points,'80');
    const reserved=(await booking(pricing(body,q),user).expect(201)).body.data;
    assert.equal(reserved.total_price,800000);
    assert.equal(reserved.price_per_night,1000000);
    const first=(await pay(reserved.id,user).expect(201)).body.data;
    assert.equal(first.amount,800000);
    const initialBill=(await status(reserved.id,user).expect(200)).body.data.room;
    assert.deepEqual([initialBill.original_room_amount,initialBill.discount_amount,initialBill.final_room_amount,initialBill.paid_amount],
      [1000000,200000,800000,800000]);
    const invoice=(await auth(request(app).post('/api/v1/invoices/staff/payments/'+first.id)).send({}).expect(201)).body.data;
    assert.equal(invoice.amount,'800000');
    const refund=(await auth(request(app).post('/api/v1/refunds/staff/payments/'+first.id)).set('Idempotency-Key',randomUUID())
      .send({reason:'Promo acceptance'}).expect(201)).body.data;
    assert.equal(refund.amount,'800000');
    const {rows:[adjusted]}=await pool.query('SELECT amount::text FROM booking.invoices WHERE reference_id=$1',[invoice.id]);
    assert.equal(adjusted.amount,'800000');
    const {rows:ledger}=await pool.query(`SELECT transaction_type,points_delta::int FROM booking.loyalty_point_transactions
      WHERE source_payment_id=$1 ORDER BY created_at,id`,[first.id]);
    assert.deepEqual(ledger,[{transaction_type:'EARN',points_delta:80},{transaction_type:'REVERSAL',points_delta:-80}]);
    const after=(await status(reserved.id,user).expect(200)).body.data.room;
    assert.deepEqual([after.booked_amount,after.original_room_amount,after.discount_amount,after.gross_paid_amount,
      after.refunded_amount,after.paid_amount,after.due_amount],[800000,1000000,200000,800000,800000,0,0]);
    await auth(request(app).patch(promos+'/manage/'+p.id),staff,'MANAGER').send({...rule,expected_version:p.version,active:false}).expect(200);
    const staffList=(await auth(request(app).get(promos+'/manage?q='+encodeURIComponent(rule.name)),staff,'MANAGER').expect(200)).body;
    assert.equal(staffList.data[0].usage_count,1);
    assert.equal(staffList.data[0].status,'PAUSED');
    const listed=(await auth(request(app).get(vouchers+'?promotion_id='+p.id),staff,'MANAGER').expect(200)).body.data;
    assert.equal(listed[0].usage_count,1);
    assert.equal(await uses(p.id),1);
  });
}

export async function verifyPromotionUpgrade({old,pool,oldApp,request,token,customer,ledger,migrations,migrateBoth}) {
  await runCase(['012/TC-06'],'013 to 014 preserves legacy hash, commerce snapshots and billing, with no promotion backfill',async ()=>{
    const versions=await migrations('booking-service');
    assert.deepEqual(await ledger(pool,'booking'),versions);
    assert.deepEqual(await ledger(old,'booking'),versions.slice(0,13));
    const {rows:[fixture]}=await old.query(`
      SELECT b.id,b.user_id,b.room_id,b.check_in_date::text,b.check_out_date::text,b.guests FROM booking.bookings b
      JOIN booking.refunds r ON EXISTS(SELECT 1 FROM booking.payments p WHERE p.id=r.payment_id AND p.booking_id=b.id)
      WHERE b.user_id=$1`,[customer]);
    assert.ok(fixture);
    const payload={room_id:fixture.room_id,check_in_date:fixture.check_in_date,
      check_out_date:fixture.check_out_date,guests:fixture.guests};
    const hash=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    const key=randomUUID();
    await old.query('UPDATE booking.bookings SET request_hash=$2,idempotency_key=$3 WHERE id=$1',[fixture.id,hash,key]);
    const snapshot=(expanded=false)=>old.query(`SELECT
      (SELECT jsonb_agg(to_jsonb(b) ${expanded?"- 'pricing_snapshot' - 'promotion_id' - 'voucher_id'":""} ORDER BY id)
        FROM booking.bookings b) AS bookings,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM booking.payments x) AS payments,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM booking.refunds x) AS refunds,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM booking.invoices x) AS invoices,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM booking.service_orders x) AS services,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM booking.memberships x) AS memberships,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM booking.loyalty_point_transactions x) AS loyalty`).then(({rows})=>rows[0]);
    const auth=(req)=>req.set('Authorization','Bearer '+token(customer,'USER'));
    const read=async(url)=>(await auth(request(oldApp).get(url)).expect(200)).body.data;
    const bill='/api/v1/payments/bookings/'+fixture.id+'/summary';
    const tier='/api/v1/membership/me/loyalty?include_tier=true';
    const before=await snapshot(), beforeBill=await read(bill), beforeTier=await read(tier);
    const [upgrade,clean,rerun]=await migrateBoth();
    assert.deepEqual(upgrade.trim().split(/\r?\n/).map((l)=>JSON.parse(l).version),['014_vouchers_promotions.sql']);
    assert.equal(clean.trim(),'');
    assert.equal(rerun.trim(),'');
    assert.deepEqual(await snapshot(true),before);
    assert.deepEqual(await read(bill),beforeBill);
    assert.deepEqual(await read(tier),beforeTier);
    const replay=await auth(request(oldApp).post('/api/v1/bookings')).set('Idempotency-Key',key).send(payload)
      .expect('Idempotency-Replayed','true').expect(200);
    assert.equal(replay.body.data.id,fixture.id);
    assert.equal(replay.body.data.pricing,undefined);
    assert.equal((await old.query('SELECT count(*)::int AS n FROM booking.bookings WHERE pricing_snapshot IS NOT NULL')).rows[0].n,0);
  });
}
