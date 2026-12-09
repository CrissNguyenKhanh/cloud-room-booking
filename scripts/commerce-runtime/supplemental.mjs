import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { BookingRepository } from '../../services/booking-service/src/repositories/booking-repository.js';
import { MockPaymentProvider } from '../../services/booking-service/src/services/payment-provider.js';
import { PaymentService } from '../../services/booking-service/src/services/payment-service.js';
import { ServiceOrderRepository } from '../../services/booking-service/src/modules/commerce/service-order-repository.js';
import { ServiceOrderService } from '../../services/booking-service/src/modules/commerce/service-order-service.js';
import { ServiceCatalogAdminRepository } from '../../services/booking-service/src/modules/commerce/service-catalog-admin-repository.js';
import { ServiceOrderManagementRepository } from '../../services/booking-service/src/modules/commerce/service-order-management-repository.js';
import { ServiceOrderManagementService } from '../../services/booking-service/src/modules/commerce/service-order-management-service.js';
import { validateCatalogFixture, assertCatalogFixtureConfig, seedCatalogFixtures } from '../../services/booking-service/scripts/seed-service-catalog-fixtures.js';
import { createApp } from '../../services/booking-service/src/app.js';
import { runCase } from './support.mjs';

export async function supplemental(ctx) {
  const { pool, clean, demo, app, request, token, customer, staff, other, roomId, bookings,
    seeds, paymentQuery, post, get, config, fixtureCatalog } = ctx;
  const repository = new BookingRepository(pool);
  const cases = (id) => ['H02/TC-' + id];
  async function fresh() {
    const id = randomUUID();
    const room = randomUUID();
    await seeds.seedRoom(pool, room);
    await seeds.seedBooking(pool, id, room, customer, 120);
    return id;
  }
  async function paymentWorker(action,booking,key = '') {
    const worker = fork(fileURLToPath(new URL('./payment-worker.mjs',import.meta.url)),
      [action,customer,booking,key],{env:demo,stdio:['ignore','ignore','ignore','ipc']});
    const exited = once(worker,'exit');
    try {
      const result = await Promise.race([
        once(worker,'message',{signal:AbortSignal.timeout(9000)}).then(([data]) => data),
        exited.then(() => { throw new Error('Payment worker exited before responding'); })
      ]);
      if (action === 'prepare') worker.kill('SIGKILL');
      const [code,signal] = await exited;
      assert.deepEqual([code,signal],action === 'prepare' ? [null,'SIGKILL'] : [0,null]);
      return result;
    } finally { if (worker.exitCode === null && worker.signalCode === null) worker.kill(); }
  }

  const pending = Promise.withResolvers();
  const unblock = Promise.withResolvers();
  const seen = [];
  const holdingProvider = {
    async charge(input) {
      seen.push(input);
      pending.resolve();
      await unblock.promise;
      return { success: true, transactionId: 'MOCK-CONTENDED' };
    }
  };
  const pendingApp = createApp({ pool, config, paymentProvider: holdingProvider });
  const blockedPost = (id, key) => request(pendingApp).post(`/api/v1/bookings/${id}/payments`)
    .set('Authorization','Bearer ' + token(customer)).set('Idempotency-Key',key).send({ provider:'MOCK' });
  const simultaneous = await fresh();
  const original = blockedPost(simultaneous, 'controlled-key-original').then((value) => value);
  try {
    await Promise.race([pending.promise, original.then(() => { throw new Error('Provider did not reach held phase'); })]);
    await runCase(['H02/TC-06','H02/TC-07'], 'concurrent same/different key while the real provider is gated', async () => {
      const [same, different] = await Promise.all([
        blockedPost(simultaneous,'controlled-key-original').expect(200),
        blockedPost(simultaneous,'controlled-different-key').expect(200)
      ]);
      assert.equal(same.headers['idempotency-replayed'],'true');
      assert.equal(different.headers['idempotency-replayed'],undefined);
      assert.equal(same.body.data.status,'PENDING');
      assert.equal(same.body.data.id,different.body.data.id);
      assert.equal(seen.length,1);
      const [row, extra] = await paymentQuery(pool, simultaneous);
      assert.equal(extra,undefined);
      assert.equal(row.idempotency_key,'controlled-key-original');
      assert.equal(row.id,same.body.data.id);
    });
  } finally {
    unblock.resolve();
    await original;
  }

  await runCase(cases('08'), 'terminal FAILED/SUCCEEDED replay remains same snapshot, no rows added', async () => {
    const attempts = [
      [bookings.failOnce, 'ci-terminal-failed', 'FAILED'],
      [bookings.race, 'ci-terminal-paid', 'SUCCEEDED']
    ];
    for (const [id,key,status] of attempts) {
      const first = await post(id,key).expect(201);
      const again = await post(id,key).expect(200);
      assert.equal(first.body.data.status,status);
      assert.deepEqual(again.body,first.body);
      assert.equal(again.headers['idempotency-replayed'],'true');
      assert.equal((await paymentQuery(pool,id)).length,1);
    }
  });

  await runCase(cases('22'), 'fixture-specific outcomes survive rollback, replay and fresh service instances', async () => {
    const first = await fresh(), reset = await fresh(), alwaysFail = await fresh(), normal = await fresh();
    const fixtures = new Map([[first,'FAIL_ONCE'],[reset,'FAIL_ONCE'],[alwaysFail,'FAILURE']]);
    const createPayments = () => new PaymentService(new BookingRepository(pool), new MockPaymentProvider({ fixtures }));
    const rollback = new BookingRepository(pool);
    const failAfterInsert = new Error('Synthetic rollback after prepare');
    const transact = rollback.transaction.bind(rollback);
    rollback.transaction = (work) => transact(async (db) => {
      await work(db);
      throw failAfterInsert;
    });
    const doomed = new PaymentService(rollback,new MockPaymentProvider({ fixtures }));
    await assert.rejects(doomed.create(customer,first,'ci-fixture-first'),failAfterInsert);
    assert.deepEqual(await paymentQuery(pool,first),[]);
    const firstFailed = await createPayments().create(customer,first,'ci-fixture-first');
    assert.equal(firstFailed.payment.status,'FAILED');
    const replay = await createPayments().create(customer,first,'ci-fixture-first');
    assert.equal(replay.payment.id,firstFailed.payment.id);
    assert.equal(replay.replayed,true);
    assert.equal((await paymentWorker('read',first)).id,firstFailed.payment.id);
    assert.equal((await createPayments().create(customer,first,'ci-fixture-retry')).payment.status,'SUCCEEDED');
    assert.equal((await createPayments().create(customer,reset,'ci-fixture-reset')).payment.status,'FAILED');
    assert.equal((await createPayments().create(customer,alwaysFail,'ci-fixture-fail')).payment.status,'FAILED');
    assert.equal((await createPayments().create(customer,normal,'ci-fixture-normal')).payment.status,'SUCCEEDED');
  });

  const cancel = (id, auth, admin = false) => request(app).post(
    admin ? `/api/v1/admin/bookings/${id}/cancel` : `/api/v1/bookings/${id}/cancel`)
    .set('Authorization', 'Bearer ' + auth).send({ reason:'CI synthetic cancellation' });
  await runCase(cases('24'), 'cross-booking replay and paid owner/admin cancellations are denied', async () => {
    assert.equal((await post(bookings.unitOther,'ci-clean-success').expect(409)).body.error.code,'IDEMPOTENCY_KEY_REUSED');
    for (const res of [
      await cancel(bookings.unitSuccess,token(customer)).expect(409),
      await cancel(bookings.unitSuccess,token(staff,'ADMIN'),true).expect(409)
    ]) assert.equal(res.body.error.code,'PAID_BOOKING_CANNOT_CANCEL');
  });

  await runCase(cases('19'), 'cancellation and finalization in both commit orders', async () => {
    const payments = new PaymentService(repository,new MockPaymentProvider(config.paymentDemo));
    const cancellationFirst = await fresh();
    const pending = await payments.prepare(customer,cancellationFirst,'ci-cancel-wins');
    await cancel(cancellationFirst,token(customer)).expect(200);
    const loses = await payments.finalize(cancellationFirst,pending.payment.id,{success:true,transactionId:'MOCK-MUST-FAIL'});
    assert.equal(loses.status,'FAILED');
    const finalizeFirst = await fresh();
    const started = await payments.prepare(customer,finalizeFirst,'ci-finalize-wins');
    const wins = await payments.finalize(finalizeFirst,started.payment.id,{success:true,transactionId:'MOCK-COMMITTED'});
    assert.equal(wins.status,'SUCCEEDED');
    assert.equal((await cancel(finalizeFirst,token(customer)).expect(409)).body.error.code,'PAID_BOOKING_CANNOT_CANCEL');
  });

  await runCase(cases('25'), 'late provider result exceeds the 2-second budget and cannot replace FAILED', async () => {
    const id = await fresh();
    const provider = { async charge() {
      await sleep(2120);
      return { success:true, transactionId:'MOCK-LATE-PROVIDER' };
    } };
    const service = new PaymentService(repository,provider);
    const first = await service.create(customer,id,'ci-timeout-key');
    assert.equal(first.payment.status,'FAILED');
    assert.match(first.payment.failure_reason,/timed out/i);
    await sleep(180);
    const second = await service.create(customer,id,'ci-timeout-key');
    assert.equal(second.payment.id,first.payment.id);
    assert.equal(second.payment.status,'FAILED');
    assert.equal((await paymentQuery(pool,id)).length,1);
    const delayedTimerId = await fresh();
    const delayedTimerProvider = { async charge() {
      // Emulate an event loop turn that returns a provider result before its overdue timer can fire.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,2075);
      return {success:true,transactionId:'MOCK-TIMER-CALLBACK-LATE'};
    } };
    const delayedTimer = new PaymentService(repository,delayedTimerProvider);
    const missedDeadline = await delayedTimer.create(customer,delayedTimerId,'ci-delayed-timer');
    assert.equal(missedDeadline.payment.status,'FAILED');
    assert.match(missedDeadline.payment.failure_reason,/timed out/i);
    assert.deepEqual((await paymentQuery(pool,delayedTimerId)).map((row) => row.status),['FAILED']);
  });

  const age = (id, seconds) => pool.query(
    "UPDATE booking.payments SET created_at = clock_timestamp() - ($2::int * interval '1 second') WHERE id = $1", [id,seconds]);
  await runCase(cases('26'), 'stopped Node process, restart before and after deadline, same-key recovery', async () => {
    const id = await fresh(), key = 'ci-interrupted-process';
    const committed = await paymentWorker('prepare',id,key);
    assert.equal(committed.status,'PENDING');
    assert.equal((await paymentWorker('read',id)).status,'PENDING');
    assert.deepEqual(await paymentWorker('create',id,key),{id:committed.id,status:'PENDING',replayed:true});
    await age(committed.id,31);
    assert.equal((await paymentWorker('read',id)).status,'PENDING');
    assert.deepEqual(await paymentWorker('create',id,key),{id:committed.id,status:'FAILED',replayed:true});
    assert.equal((await paymentQuery(pool,id)).length,1);
    const retry = await paymentWorker('create',id,'ci-after-process-restart');
    assert.equal(retry.status,'SUCCEEDED');
    assert.notEqual(retry.id,committed.id);
    assert.deepEqual((await paymentQuery(pool,id)).map((row) => row.status),['FAILED','SUCCEEDED']);
  });
  await runCase(['H02/TC-28','H02/TC-33'], 'stale row is recovered only by same key and late finalization cannot change either attempt', async () => {
    const id = await fresh();
    const service = new PaymentService(repository,new MockPaymentProvider(config.paymentDemo));
    const prepared = await service.prepare(customer,id,'ci-stale-same');
    await age(prepared.payment.id,31);
    const latest = await get(id,token(customer)).expect(200);
    assert.equal(latest.body.data.status,'PENDING');
    const different = await post(id,'ci-stale-different').expect(200);
    assert.equal(different.headers['idempotency-replayed'],undefined);
    assert.equal(different.body.data.status,'PENDING');
    assert.equal((await paymentQuery(pool,id)).length,1);
    const same = await post(id,'ci-stale-same').expect(200);
    assert.equal(same.headers['idempotency-replayed'],'true');
    assert.equal(same.body.data.id,prepared.payment.id);
    assert.equal(same.body.data.status,'FAILED');
    const newer = await post(id,'ci-stale-fresh').expect(201);
    assert.equal(newer.body.data.status,'SUCCEEDED');
    assert.equal((await service.finalize(id,prepared.payment.id,{success:true,transactionId:'MOCK-TOO-LATE'})).status,'FAILED');
    const all = await paymentQuery(pool,id);
    assert.deepEqual(all.map((row)=>row.status),['FAILED','SUCCEEDED']);
    assert.equal(all[1].id,newer.body.data.id);
  });

  await runCase(cases('27'), 'database clock crosses deadline while finalization waits on booking lock', async () => {
    const id = await fresh();
    const service = new PaymentService(repository,new MockPaymentProvider(config.paymentDemo));
    const attempt = await service.prepare(customer,id,'ci-waits-for-deadline');
    await age(attempt.payment.id,29);
    const lock = await pool.connect();
    try {
      await lock.query('BEGIN');
      await lock.query('SELECT id FROM booking.bookings WHERE id=$1 FOR UPDATE',[id]);
      const completion = service.finalize(id,attempt.payment.id,{success:true,transactionId:'MOCK-AFTER-WAIT'});
      await sleep(1450);
      await lock.query('COMMIT');
      assert.equal((await completion).status,'FAILED');
      assert.equal((await service.create(customer,id,'ci-waits-for-deadline')).payment.status,'FAILED');
    } finally { await lock.query('ROLLBACK'); lock.release(); }
    const otherId = await fresh();
    const early = await service.prepare(customer,otherId,'ci-early-finalize');
    assert.equal((await service.finalize(otherId,early.payment.id,{success:true,transactionId:'MOCK-BEFORE-DEADLINE'})).status,'SUCCEEDED');
    await age(early.payment.id,31);
    assert.equal(await service.recoverDemoPayment(early.payment.id,new Map([[otherId,'FAIL_ONCE']])),null);
    const recoveredId = await fresh();
    const recoverable = await service.prepare(customer,recoveredId,'ci-recovery-winner');
    await age(recoverable.payment.id,31);
    assert.equal((await service.recoverDemoPayment(recoverable.payment.id,new Map([[recoveredId,'FAIL_ONCE']]))).status,'FAILED');
    assert.equal((await service.finalize(recoveredId,recoverable.payment.id,{success:true,transactionId:'MOCK-AFTER-RECOVERY'})).status,'FAILED');
  });

  await runCase(['H12/TC-15'], 'catalog SQL constraints and fixture validator reject invalid inputs', async () => {
    const args = [randomUUID(),'Constraint sample','Synthetic',0,'VND','AVAILABLE'];
    const insert = `INSERT INTO booking.hotel_services(id,name,description,price,currency,status)
      VALUES ($1,$2,$3,$4,$5,$6)`;
    const client = await pool.connect();
    try {
      for (const [index,value,code] of [[1,'','23514'],[2,'','23514'],[3,-1,'23514'],[3,2147483648,'22003'],
        [4,'USD','23514'],[5,'UNKNOWN','23514']]) {
        await client.query('BEGIN');
        try {
          const entry = [...args]; entry[index] = value;
          await assert.rejects(client.query(insert,entry), { code });
        } finally { await client.query('ROLLBACK'); }
      }
      await client.query('BEGIN');
      try {
        await client.query(insert,args);
        const result = await client.query('SELECT price,image_url FROM booking.hotel_services WHERE id=$1',[args[0]]);
        assert.deepEqual(result.rows,[{price:0,image_url:null}]);
      } finally { await client.query('ROLLBACK'); }
    } finally { client.release(); }
    const validator = { id:args[0],name:args[1],description:args[2],price:0,currency:'VND',status:'AVAILABLE',image_url:null };
    assert.equal(validateCatalogFixture(validator).price,0);
    assert.throws(()=>validateCatalogFixture({...validator,price:0.5}));
    assert.throws(()=>validateCatalogFixture({...validator,price:'0'}));
    assert.throws(()=>assertCatalogFixtureConfig({...demo,H12_CATALOG_FIXTURE_ENABLED:'true',
      H12_CATALOG_LAB_TARGET:clean.target,H12_CATALOG_FIXTURE_IMAGE_HOST:'example.test',
      H12_CATALOG_FIXTURE_IMAGE_URL:'https://other.test/a'}));
  });

  await runCase(['H12/TC-18'], 'catalog seeding rerun preserves unrelated PostgreSQL row and rejects mismatched target', async () => {
    const independent = randomUUID();
    await pool.query(`INSERT INTO booking.hotel_services(id,name,description,price,currency,status)
      VALUES($1,'Independent fixture','Synthetic',0,'VND','UNAVAILABLE')`,[independent]);
    const capture = () => pool.query('SELECT id,name,price,status FROM booking.hotel_services ORDER BY id').then((res)=>res.rows);
    const connection = await pool.connect();
    try {
      const env = {...demo,H12_CATALOG_FIXTURE_ENABLED:'true',H12_CATALOG_LAB_TARGET:clean.target};
      assert.throws(()=>assertCatalogFixtureConfig({...env,H12_CATALOG_LAB_TARGET:clean.target + '_wrong'}));
      const cfg = assertCatalogFixtureConfig(env);
      await seedCatalogFixtures(connection,cfg);
      const first = await capture();
      await seedCatalogFixtures(connection,cfg);
      assert.deepEqual(await capture(),first);
      assert.ok(first.some((row)=>row.id===independent && row.price===0));
    } finally { connection.release(); }
  });

  await runCase(['003/TC-18','005/TC-11'], 'price and availability lock races in both orders and database checkout cutoff', async () => {
    const booked = await fresh();
    const catalog = new ServiceCatalogAdminRepository(pool);
    const service = await catalog.create({ name:'Lock fixture',description:'Synthetic lab only',
      price_amount:100,availability_status:'AVAILABLE' },staff);
    const intent = { booking_id:booked,service_id:service.id,quantity:2 };
    const orders = new ServiceOrderService(new ServiceOrderRepository(pool),repository);
    async function orderFirst(edit, version) {
      const held = Promise.withResolvers(), release = Promise.withResolvers();
      const delayed = new ServiceOrderService(new ServiceOrderRepository(pool),{
        transaction: (work) => repository.transaction(async (db) => {
          const result = await work(db);
          held.resolve(result);
          await release.promise;
          return result;
        })
      });
      const created = delayed.create(customer,randomUUID(),intent);
      try {
        const result = await Promise.race([created,held.promise]);
        const update = catalog.update(service.id,{ ...edit, expected_version:version },staff);
        await sleep(60);
        release.resolve();
        await created;
        assert.equal((await update).version,version + 1);
        return result.order;
      } finally { release.resolve(); }
    }
    async function catalogFirst(edit, version, error) {
      const writer = await pool.connect();
      try {
        await writer.query('BEGIN');
        await new ServiceCatalogAdminRepository(writer).update(service.id,{ ...edit,expected_version:version },staff);
        const created = orders.create(customer,randomUUID(),intent);
        const outcome = error ? assert.rejects(created,{code:error}) : created;
        await sleep(60);
        await writer.query('COMMIT');
        return await outcome;
      } finally { await writer.query('ROLLBACK'); writer.release(); }
    }
    const old = await orderFirst({ price_amount:200 },0);
    assert.equal(old.unit_price,100);
    const newPrice = await catalogFirst({ price_amount:300 },1);
    assert.equal(newPrice.order.total_amount,600);
    const placedBeforeClosing = await orderFirst({ availability_status:'UNAVAILABLE' },2);
    assert.equal(placedBeforeClosing.unit_price,300);
    await catalog.update(service.id,{availability_status:'AVAILABLE',expected_version:3},staff);
    await catalogFirst({ availability_status:'UNAVAILABLE' },4,'SERVICE_UNAVAILABLE');
    await catalog.update(service.id,{availability_status:'AVAILABLE',expected_version:5},staff);
    await pool.query("UPDATE booking.bookings SET check_in_date=current_date-1,check_out_date=current_date WHERE id=$1",[booked]);
    await assert.rejects(orders.create(customer,randomUUID(),intent),{code:'BOOKING_NOT_ELIGIBLE'});
    assert.equal((await orders.getOwn(customer,old.id)).unit_price,100);
    await pool.query("UPDATE booking.bookings SET status='CANCELLED' WHERE id=$1",[booked]);
    await assert.rejects(orders.create(customer,randomUUID(),intent),{code:'BOOKING_NOT_ELIGIBLE'});
    assert.equal((await orders.getOwn(customer,newPrice.order.id)).total_amount,600);
  });

  const management = new ServiceOrderManagementService(new ServiceOrderManagementRepository(pool),repository);
  await runCase(['004/TC-14'], 'competing transition plus booking cancellation owned by another connection', async () => {
    const booked = await fresh(), order = randomUUID();
    await seeds.seedOrder(pool,order,booked,fixtureCatalog,'Concurrent management fixture',120000);
    const contenders = await Promise.allSettled(['first-cas-key','second-cas-key'].map((key)=>
      management.transition(order,staff,key,{status:'CONFIRMED',expected_version:0})));
    assert.equal(contenders.filter((item)=>item.status==='fulfilled').length,1);
    assert.equal(contenders.find((item)=>item.status==='rejected').reason.code,'SERVICE_ORDER_VERSION_CONFLICT');
    assert.equal((await management.detail(order)).history.length,1);
    const writer = await pool.connect();
    try {
      await writer.query('BEGIN');
      await writer.query("UPDATE booking.bookings SET status='CANCELLED' WHERE id=$1",[booked]);
      const execution = assert.rejects(management.transition(order,staff,'cannot-start-key',{
        status:'IN_PROGRESS',expected_version:1}),{code:'BOOKING_NOT_ELIGIBLE'});
      await writer.query('COMMIT');
      await execution;
    } finally { await writer.query('ROLLBACK'); writer.release(); }
    assert.equal((await management.detail(order)).history.length,1);
  });

  await runCase(['004/TC-15'], 'audit constraint failure rolls back state, replay survives later action', async () => {
    const booked = await fresh(), order = randomUUID();
    await seeds.seedOrder(pool,order,booked,fixtureCatalog,'Rollback fixture',120000);
    const failing = new ServiceOrderManagementRepository(pool);
    const transition = failing.transition.bind(failing);
    failing.transition = (db, args) => transition(db,{...args,reason:'Disallowed for confirm'});
    await assert.rejects(new ServiceOrderManagementService(failing,repository).transition(order,staff,'ci-rejected-audit',{
      status:'CONFIRMED',expected_version:0}),{code:'INTERNAL_ERROR'});
    const untouched = await management.detail(order);
    assert.equal(untouched.status,'PLACED');
    assert.equal(untouched.version,0);
    assert.deepEqual(untouched.history,[]);
    const first = await management.transition(order,staff,'ci-first-audit-key',{status:'CONFIRMED',expected_version:0});
    await management.transition(order,staff,'ci-next-audit-key',{status:'IN_PROGRESS',expected_version:1});
    const replay = await management.transition(order,staff,'ci-first-audit-key',{status:'CONFIRMED',expected_version:0});
    assert.deepEqual(replay,{event:first.event,replayed:true});
    assert.equal((await management.detail(order)).history.length,2);
  });
}
