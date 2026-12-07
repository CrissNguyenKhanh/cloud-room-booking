import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BookingRepository } from '../../services/booking-service/src/repositories/booking-repository.js';
import { PaymentService } from '../../services/booking-service/src/services/payment-service.js';
import { MockPaymentProvider } from '../../services/booking-service/src/services/payment-provider.js';
import { MembershipRepository } from '../../services/booking-service/src/modules/commerce/membership-repository.js';
import { LoyaltyRepository } from '../../services/booking-service/src/modules/commerce/loyalty-repository.js';
import { runCase } from './support.mjs';

const invoices = '/api/v1/invoices';
const submit = (app, request, token, staff, payment, role = 'ADMIN') => request(app)
  .post(`/api/v1/refunds/staff/payments/${payment}`).set('Authorization','Bearer '+token(staff,role))
  .set('Idempotency-Key',randomUUID()).send({ reason:'Invoice runtime fixture' });

export async function verifyInvoices({pool,app,request,token,staff,other,seedRoom,seedBooking}) {
  const payments = new PaymentService(new BookingRepository(pool),new MockPaymentProvider());
  const memberships = new MembershipRepository(pool);
  const issue = (payment,role='ADMIN',body={}) => request(app).post(`${invoices}/staff/payments/${payment}`)
    .set('Authorization','Bearer '+token(staff,role)).send(body);
  const refund = (payment) => submit(app,request,token,staff,payment);
  const get = (path,user,role='USER') => request(app).get(path).set('Authorization','Bearer '+token(user,role));
  const own = (id,user) => get(`${invoices}/me/${id}`,user);
  const original = (payment) => pool.query('SELECT id,invoice_number,document_type,amount::text,reference_id,refund_id FROM booking.invoices WHERE payment_id=$1 ORDER BY issued_at,id',[payment]).then(({rows})=>rows);
  const billing = (booking,user) => get(`/api/v1/payments/bookings/${booking}/summary`,user).expect(200).then(({body})=>body.data);
  async function prepare(user,status='SUCCEEDED',amount='1000000') {
    const booking = randomUUID(), room = randomUUID();
    await seedRoom(pool,room);
    await seedBooking(pool,booking,room,user,90,'CONFIRMED',1000000);
    const {payment} = await payments.prepare(user,booking,randomUUID());
    if (amount !== '1000000') {
      await pool.query('UPDATE booking.bookings SET total_price=$2::bigint WHERE id=$1',[booking,amount]);
      await pool.query('UPDATE booking.payments SET amount=$2::bigint WHERE id=$1',[payment.id,amount]);
    }
    if (status === 'SUCCEEDED') await payments.finalize(booking,payment.id,{success:true,transactionId:'MOCK-INVOICE-CI'});
    if (status === 'FAILED') await payments.finalize(booking,payment.id,{success:false,failureReason:'Synthetic decline'});
    return {booking,room,id:payment.id};
  }
  const state = (payment) => pool.query(`SELECT p.status AS payment_status,b.status AS booking_status,
    (SELECT count(*)::int FROM booking.refunds WHERE payment_id=p.id) AS refunds,
    (SELECT count(*)::int FROM booking.outbox_events WHERE aggregate_id=b.id AND event_type='BOOKING_CANCELLED') AS cancels,
    (SELECT count(*)::int FROM booking.loyalty_point_transactions WHERE source_payment_id=p.id AND transaction_type='REVERSAL') AS reversals
    FROM booking.payments p JOIN booking.bookings b ON b.id=p.booking_id WHERE p.id=$1`,[payment]).then(({rows})=>rows[0]);

  await runCase(['011/TC-01'],'exact invoice snapshot, uniqueness, concurrent issuance, replay and append-only',async () => {
    const user = randomUUID();
    for (const status of ['PENDING','FAILED']) {
      const attempt=await prepare(user,status);
      const denied=await issue(attempt.id).expect(409);
      assert.equal(denied.body.error.code,'INVOICE_PAYMENT_NOT_ELIGIBLE');
      assert.deepEqual(await original(attempt.id),[]);
    }
    const payment = await prepare(user);
    const beforeBill = await billing(payment.booking,user);
    const responses = await Promise.all([issue(payment.id),issue(payment.id,'MANAGER')]);
    assert.deepEqual(responses.map((r)=>r.status).sort(),[200,201]);
    assert.deepEqual(responses[0].body,responses[1].body);
    const saved=responses[0].body.data;
    assert.equal(saved.amount,'1000000');
    assert.equal(saved.issued_by,undefined);
    assert.match(saved.invoice_number,/^CS-MOCK-[1-9]\d*$/);
    const paymentTime=(await pool.query('SELECT paid_at FROM booking.payments WHERE id=$1',[payment.id])).rows[0].paid_at;
    assert.equal(Date.parse(saved.transaction_at),+paymentTime);
    assert.ok(Date.parse(saved.issued_at)>=+paymentTime);
    await pool.query("UPDATE booking.bookings SET booking_code=booking_code || '-revised' WHERE id=$1",[payment.booking]);
    const after=await own(saved.id,user).expect(200);
    assert.deepEqual(after.body.data.document,saved);
    assert.deepEqual(await billing(payment.booking,user),beforeBill);
    await assert.rejects(pool.query('UPDATE booking.invoices SET amount=1 WHERE id=$1',[saved.id]),{code:'55000'});
    await assert.rejects(pool.query('DELETE FROM booking.invoices WHERE id=$1',[saved.id]),{code:'55000'});
    const exact=await prepare(user,'SUCCEEDED','9007199254740993');
    const second=(await issue(exact.id).expect(201)).body.data;
    assert.equal(second.amount,'9007199254740993');
    assert.notEqual(second.invoice_number,saved.invoice_number);
  });

  await runCase(['011/TC-02'],'invoice before and after refund, adjustment identity, immutable originals and single reversal',async () => {
    for (const issueFirst of [true,false]) {
      const user=randomUUID();
      await memberships.enroll(user);
      const payment=await prepare(user);
      const before=issueFirst ? (await issue(payment.id).expect(201)).body.data : null;
      const key=randomUUID();
      const send=()=>request(app).post(`/api/v1/refunds/staff/payments/${payment.id}`)
        .set('Authorization','Bearer '+token(staff,'ADMIN')).set('Idempotency-Key',key).send({reason:'Synthetic refund'});
      const refundResult=(await send().expect(201)).body.data;
      if (!issueFirst) assert.deepEqual(await original(payment.id),[]);
      const issued=(await issue(payment.id).expect(issueFirst?200:201)).body.data;
      await send().expect('Idempotency-Replayed','true').expect(200);
      await issue(payment.id).expect('Idempotency-Replayed','true').expect(200);
      const rows=await original(payment.id);
      assert.equal(rows.length,2);
      const {body:{data:detail}}=await own(issued.id,user).expect(200);
      if (before) assert.deepEqual(detail.document,before);
      assert.equal(detail.related.document_type,'REFUND_ADJUSTMENT');
      assert.deepEqual(detail.reconciliation,{original_amount:'1000000',refunded_amount:'1000000',net_collected_amount:'0'});
      const {body:{data:adjustment}}=await own(detail.related.id,user).expect(200);
      assert.equal(adjustment.document.reference_id,issued.id);
      assert.equal(adjustment.document.refund_id,refundResult.id);
      assert.equal(adjustment.document.amount,refundResult.amount);
      assert.equal(Date.parse(adjustment.document.transaction_at),Date.parse(refundResult.completed_at));
      assert.notEqual(adjustment.document.invoice_number,issued.invoice_number);
      assert.deepEqual(await state(payment.id),{payment_status:'SUCCEEDED',booking_status:'CANCELLED',refunds:1,cancels:1,reversals:1});
      const summary=await billing(payment.booking,user);
      assert.equal(summary.room.gross_paid_amount,1000000);
      assert.equal(summary.room.paid_amount,0);
    }
  });

  await runCase(['011/TC-03'],'issue and refund contention, rollback on failed adjustment in both transaction directions',async () => {
    const user=randomUUID();
    await memberships.enroll(user);
    for (const first of ['issue','refund']) {
      const payment=await prepare(user);
      const operations={issue:()=>issue(payment.id),refund:()=>refund(payment.id)};
      const outcomes=await Promise.all([operations[first](),operations[first==='issue'?'refund':'issue']()]);
      assert.deepEqual(outcomes.map(({status})=>status),[201,201]);
      assert.equal((await original(payment.id)).length,2);
      assert.equal((await state(payment.id)).reversals,1);
    }

    const forRefund=await prepare(user), forIssue=await prepare(user);
    await issue(forRefund.id).expect(201);
    await refund(forIssue.id).expect(201);
    await pool.query(`CREATE FUNCTION booking.reject_ci_adjustment() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Synthetic adjustment failure'; END $$;
      CREATE TRIGGER ci_invoice_fault BEFORE INSERT ON booking.invoices FOR EACH ROW
      WHEN (NEW.document_type='REFUND_ADJUSTMENT') EXECUTE FUNCTION booking.reject_ci_adjustment();`);
    try {
      const before=await state(forRefund.id), beforeIssue=await state(forIssue.id);
      await refund(forRefund.id).expect(500);
      await issue(forIssue.id).expect(500);
      assert.deepEqual(await state(forRefund.id),before);
      assert.deepEqual(await state(forIssue.id),beforeIssue);
      assert.equal((await original(forRefund.id)).length,1);
      assert.equal((await original(forIssue.id)).length,0);
    } finally {
      await pool.query('DROP TRIGGER ci_invoice_fault ON booking.invoices; DROP FUNCTION booking.reject_ci_adjustment()');
    }
    await refund(forRefund.id).expect(201);
    await issue(forIssue.id).expect(201);
    assert.equal((await original(forRefund.id)).length,2);
    assert.equal((await original(forIssue.id)).length,2);
  });

  await runCase(['011/TC-04'],'own scoped GET, legacy role, staff read, strict body and no issuance side effect',async () => {
    const user=randomUUID(), payment=await prepare(user);
    await get(`${invoices}/me?booking_id=${payment.booking}`,user).expect(200,
      {data:[],meta:{page:1,limit:20,has_more:false}});
    await get(`${invoices}/staff/payments?q=${payment.id}&filter=ELIGIBLE`,staff,'RECEPTIONIST').expect(200);
    assert.deepEqual(await original(payment.id),[]);
    for (const role of ['USER','CUSTOMER','RECEPTIONIST','HOUSEKEEPING','SUPPORT']) await issue(payment.id,role).expect(403);
    await issue(payment.id,'ADMIN',{amount:1}).expect(400);
    const invoice=(await issue(payment.id,'MANAGER').expect(201)).body.data;
    await own(invoice.id,other).expect(404);
    await get(`${invoices}/staff/${invoice.id}`,staff,'SUPPORT').expect(403);
    await get(`${invoices}/staff/${invoice.id}`,staff,'RECEPTIONIST').expect(200);
    await own(invoice.id,user).set('X-Request-Id','invoice-lab').expect('X-Request-Id','invoice-lab')
      .expect('Cache-Control','no-store').expect(200);
    const result=(await get(`${invoices}/staff/payments?q=${invoice.invoice_number}&filter=ISSUED`,staff,'ADMIN')
      .expect(200)).body.data;
    assert.equal(result.length,1);
    assert.equal(result[0].invoice.invoice_number,invoice.invoice_number);
    assert.equal(result[0].invoice.idempotency_key,undefined);
    assert.equal((await original(payment.id)).length,1);
  });
}

export async function verifyInvoiceUpgrade({old,pool,oldApp,request,token,staff,customer,ledger,migrations,migrateBoth}) {
  await runCase(['011/TC-06'],'012 upgrade and rerun keep commerce rows, existing refund, points, billing and tier without backfill',async () => {
    const available=await migrations('booking-service');
    const names=available.slice(0,13);
    assert.deepEqual(await ledger(pool,'booking'),available);
    assert.deepEqual(await ledger(old,'booking'),names.slice(0,12));
    const {rows:[source]}=await old.query(`SELECT p.id,p.booking_id FROM booking.payments p
      JOIN booking.loyalty_point_transactions t ON t.source_payment_id=p.id AND t.transaction_type='EARN'
      WHERE p.user_id=$1`,[customer]);
    await submit(oldApp,request,token,staff,source.id).expect(201);
    const snapshot=()=>old.query(`SELECT
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM booking.bookings x) AS bookings,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM booking.payments x) AS payments,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM booking.refunds x) AS refunds,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM booking.service_orders x) AS orders,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM booking.memberships x) AS memberships,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM booking.loyalty_point_transactions x) AS ledger`).then(({rows})=>rows[0]);
    const billing=()=>request(oldApp).get(`/api/v1/payments/bookings/${source.booking_id}/summary`)
      .set('Authorization','Bearer '+token(customer)).expect(200).then(({body})=>body.data);
    const loyalty=()=>new LoyaltyRepository(old).summary({userId:customer},{page:1,limit:20,include_tier:'true'});
    const before=await snapshot(), beforeBill=await billing(), beforeLoyalty=await loyalty();
    assert.equal(before.refunds.length,1);
    assert.equal(beforeLoyalty.balance,'0');
    const [upgrade,clean,rerun]=await migrateBoth();
    assert.deepEqual(upgrade.trim().split(/\r?\n/).map((line)=>JSON.parse(line).version),['013_invoices.sql']);
    assert.equal(clean.trim(),'');
    assert.equal(rerun.trim(),'');
    assert.deepEqual(await ledger(old,'booking'),names);
    assert.deepEqual(await snapshot(),before);
    assert.deepEqual(await billing(),beforeBill);
    assert.deepEqual(await loyalty(),beforeLoyalty);
    assert.equal((await old.query('SELECT count(*)::int AS n FROM booking.invoices')).rows[0].n,0);
  });
}
