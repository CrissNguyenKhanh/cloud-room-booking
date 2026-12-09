import assert from 'node:assert/strict';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { migrateCommerce, PREREQUISITES, validateTarget } from '../migrate-neon-commerce.mjs';

const root=resolve(import.meta.dirname,'../..');
const require=createRequire(join(root,'services/booking-service/package.json'));
const { Client, Pool }=require('pg');
const q=JSON.parse(await readFile(process.env.CLOUDSTAY_QA_CONFIG ?? 'D:/rms/cloudstay-work/qa-config.json','utf8'));
assert.equal(q.host,'127.0.0.1'); assert.equal(q.port,55435); assert.equal(q.container,'cloudstay-hien-qa-pg');
const connection=(user,password,database='neondb')=>({host:q.host,port:q.port,user,password,database,connectionTimeoutMillis:10000});
const admin=new Client(connection(q.admin,q.adminPassword)); await admin.connect();
assert.equal((await admin.query('SELECT session_user AS role')).rows[0].role,'cloudstay_hien_admin');
const results=[];
async function check(name,fn) {
  try { await fn(); results.push({name,status:'PASS'}); console.log('PASS '+name); }
  catch(error) { results.push({name,status:'FAIL',code:error.code ?? error.name}); console.error('FAIL '+name+' '+(error.code ?? error.message)); throw error; }
}
const owner=new Client(connection('neondb_owner',q.ownerPassword));
const runtime=new Pool(connection('booking_app',q.bookingPassword));
const directories={identity:'identity-service',booking:'booking-service',notification:'notification-service'};
async function migrate(client,schema,files) {
  await client.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
  await client.query(`CREATE TABLE IF NOT EXISTS ${schema}.schema_migrations(version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  for(const file of files) {
    if((await client.query(`SELECT 1 FROM ${schema}.schema_migrations WHERE version=$1`,[file])).rowCount) continue;
    await client.query('BEGIN');
    try { await client.query(await readFile(join(root,'services',directories[schema],'db/migrations',file),'utf8'));
      await client.query(`INSERT INTO ${schema}.schema_migrations(version) VALUES ($1)`,[file]); await client.query('COMMIT'); }
    catch(error) {await client.query('ROLLBACK');throw error;}
  }
}
const roomIds=Array.from({length:6},()=>randomUUID());
const userId=randomUUID(), staffId=randomUUID();
async function room(db,id,type='standard') {
  await db.query(`INSERT INTO booking.rooms(id,name,capacity,room_number,room_type,price_per_night)
    VALUES ($1,$2,3,$2,$3,100000)`,[id,'QA-'+id.slice(0,8),type]);
}
async function booking(db,{id=randomUUID(),room=roomIds[0],user=userId,offset=0,promotion=null,voucher=null,amount=100000}={}) {
  const snapshot=promotion ? {currency:'VND',promotion_id:promotion,voucher_id:voucher,original_amount:'100000',discount_amount:String(100000-amount),final_amount:String(amount)}:null;
  await db.query(`INSERT INTO booking.bookings(id,room_id,user_id,booking_code,status,check_in_date,check_out_date,
    guests,nights,price_per_night,total_price,idempotency_key,request_hash,promotion_id,voucher_id,pricing_snapshot)
    VALUES ($1::uuid,$2,$3,$4,'CONFIRMED',(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+$5::int,
    (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+$5::int+1,1,1,100000,$6,$1::uuid::text,'qa',$7,$8,$9)`,
    [id,room,user,'QA-'+id.slice(0,12),offset,amount,promotion,voucher,snapshot]);return id;
}
let upgrade;
try {
  await check('QA roles are local and runtime has no admin privileges',async()=>{
    for(const [role,password] of [['neondb_owner',q.ownerPassword],['booking_app',q.bookingPassword],['identity_app',q.identityPassword],['notification_app',q.notificationPassword]]) {
      if(!(await admin.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[role])).rowCount)
        await admin.query(`CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '${password}'`);
    }
    await admin.query('ALTER DATABASE neondb OWNER TO neondb_owner');
    await admin.query('CREATE EXTENSION IF NOT EXISTS btree_gist');
    await owner.connect();
    const role=(await admin.query("SELECT rolsuper,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname='booking_app'")).rows[0];
    assert.deepEqual(role,{rolsuper:false,rolcreatedb:false,rolcreaterole:false});
  });
  await check('Baseline migrations 001–008 match main byte for byte',async()=>{
    for(const name of PREREQUISITES) {
      const old=execFileSync('git',['-c','safe.directory='+root.replaceAll('\\','/'),'show','20cba2499b0f2704f3cd2a0a3ae591d96066ff3c:services/booking-service/db/migrations/'+name],{cwd:root});
      const current=await readFile(join(root,'services/booking-service/db/migrations',name));
      assert.equal(current.toString('utf8').replaceAll('\r\n','\n'),old.toString('utf8').replaceAll('\r\n','\n'));
    }
  });
  await check('Fresh DB applies 001–017 and owner grants runtime trigger privileges',async()=>{
    await migrate(owner,'booking',PREREQUISITES);
    const url=new URL('postgresql://neondb_owner@127.0.0.1:55435/neondb');url.password=q.ownerPassword;
    validateTarget(url.href,{localTest:true,apply:true,confirmHost:'127.0.0.1'});
    await owner.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA booking TO booking_app');
    const result=await migrateCommerce(owner,{apply:true});assert.ok([0,9].includes(result.applied.length));
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM booking.schema_migrations')).rows[0].n,17);
    assert.equal((await owner.query("SELECT has_schema_privilege('booking_app','booking','CREATE') AS ok")).rows[0].ok,false);
  });
  await check('Rerun skips migrations; dry-run makes no changes',async()=>{
    assert.equal((await migrateCommerce(owner,{apply:true})).applied.length,0);
    assert.equal((await migrateCommerce(owner)).pending.length,0);
  });
  await check('Upgrade baseline data, legacy 003_reviews ledger and rollback are preserved',async()=>{
    const exists=(await admin.query("SELECT 1 FROM pg_database WHERE datname='cloudstay_hien_upgrade'")).rowCount;
    if(exists) {
      upgrade=new Client(connection('neondb_owner',q.ownerPassword,'cloudstay_hien_upgrade'));await upgrade.connect();
      assert.equal((await upgrade.query('SELECT count(*)::int AS n FROM booking.schema_migrations')).rows[0].n,18);
      assert.equal((await upgrade.query('SELECT count(*)::int AS n FROM booking.rooms')).rows[0].n,1);
      const prior=JSON.parse(await readFile(join(root,'docs/HIEN-DATABASE-QA-RESULTS.json'),'utf8'));
      assert.ok(prior.results.some(r=>r.name.startsWith('Upgrade baseline data')&&r.status==='PASS'));
      return; // Resume verified completed phase; never reset or repeat its fixtures.
    }
    await admin.query('CREATE DATABASE cloudstay_hien_upgrade OWNER neondb_owner');
    const upgradeAdmin=new Client(connection(q.admin,q.adminPassword,'cloudstay_hien_upgrade'));await upgradeAdmin.connect();
    await upgradeAdmin.query('CREATE EXTENSION btree_gist');await upgradeAdmin.end();
    upgrade=new Client(connection('neondb_owner',q.ownerPassword,'cloudstay_hien_upgrade'));await upgrade.connect();
    await migrate(upgrade,'booking',PREREQUISITES);
    await room(upgrade,randomUUID());
    await upgrade.query("INSERT INTO booking.schema_migrations(version) VALUES ('003_reviews.sql')");
    await assert.rejects(migrateCommerce(upgrade,{apply:true,database:'cloudstay_hien_upgrade',beforeCommit:()=>{throw new Error('Synthetic rollback');}}),/Synthetic rollback/);
    assert.equal((await upgrade.query("SELECT to_regclass('booking.promotions') AS table")).rows[0].table,null);
    assert.equal((await upgrade.query('SELECT count(*)::int AS n FROM booking.schema_migrations')).rows[0].n,9);
    const result=await migrateCommerce(upgrade,{apply:true,database:'cloudstay_hien_upgrade'});assert.equal(result.applied.length,9);
    assert.equal((await upgrade.query('SELECT count(*)::int AS n FROM booking.rooms')).rows[0].n,1);
    assert.equal((await upgrade.query("SELECT count(*)::int AS n FROM booking.schema_migrations WHERE version='003_reviews.sql'")).rows[0].n,1);
    assert.equal((await migrateCommerce(upgrade,{apply:true,database:'cloudstay_hien_upgrade'})).applied.length,0);
  });
  for(const [i,id] of roomIds.entries())await room(runtime,id,i===5?'suite':'standard');
  const promotionId=randomUUID(),voucherId=randomUUID();
  await runtime.query(`INSERT INTO booking.promotions(id,name,discount_type,discount_value,min_amount,starts_at,ends_at,
    active,visibility,requires_membership,updated_by,usage_limit,per_user_limit)
    VALUES ($1,'QA discount','FIXED_VND',10000,0,now()-interval '1 day',now()+interval '30 days',true,'PUBLIC',false,$2,100,10)`,[promotionId,staffId]);
  await runtime.query("INSERT INTO booking.vouchers(id,promotion_id,code,active,updated_by) VALUES($1,$2,$3,true,$4)",[voucherId,promotionId,'HIEN_QA_'+voucherId.slice(0,8).toUpperCase(),staffId]);
  const discounted=await booking(runtime,{promotion:promotionId,voucher:voucherId,amount:90000});
  const stayId=randomUUID();
  await runtime.query("INSERT INTO booking.stays(id,booking_id,room_id,status,checked_in_by) VALUES($1,$2,$3,'CHECKED_IN',$4)",[stayId,discounted,roomIds[0],staffId]);
  const before=(await runtime.query('SELECT total_price::text,pricing_snapshot,promotion_id,voucher_id,nights,price_per_night::text FROM booking.bookings WHERE id=$1',[discounted])).rows[0];
  await check('Runtime rejects arbitrary room_id UPDATE even with no GUC (NULL guard)',async()=>{
    await assert.rejects(runtime.query('UPDATE booking.bookings SET room_id=$2 WHERE id=$1',[discounted,roomIds[1]]),{code:'55000'});
    await assert.rejects(runtime.query('UPDATE booking.bookings SET total_price=80000 WHERE id=$1',[discounted]),{code:'55000'});
  });
  const {OperationsRepository}=await import('../../services/booking-service/src/repositories/operations-repository.js');
  const operations=new OperationsRepository(runtime);
  await check('Voucher booking Room Transfer N11 succeeds through Operations and retains all pricing',async()=>{
    const result=await operations.transferStayRoom({stayId,targetRoomId:roomIds[1],reason:'QA',userId:staffId,userRole:'RECEPTIONIST'});
    assert.equal(result.outcome,'OK');
    assert.deepEqual((await runtime.query('SELECT total_price::text,pricing_snapshot,promotion_id,voucher_id,nights,price_per_night::text FROM booking.bookings WHERE id=$1',[discounted])).rows[0],before);
    assert.equal((await runtime.query('SELECT room_id FROM booking.stays WHERE id=$1',[stayId])).rows[0].room_id,roomIds[1]);
    await assert.rejects(runtime.query('UPDATE booking.bookings SET room_id=$2 WHERE id=$1',[discounted,roomIds[2]]),{code:'55000'});
  });
  await check('Discounted transfer to another category is conservatively blocked',async()=>{
    assert.equal((await operations.transferStayRoom({stayId,targetRoomId:roomIds[5],reason:'QA',userId:staffId,userRole:'MANAGER'})).outcome,'ROOM_CATEGORY_CHANGE_REQUIRES_APPROVAL');
  });
  const memberId=randomUUID();
  await runtime.query("INSERT INTO booking.memberships(id,user_id,status) VALUES($1,$2,'ACTIVE')",[memberId,userId]);
  const paidBooking=await booking(runtime,{room:roomIds[2],offset:7});
  const paymentId=(await runtime.query(`INSERT INTO booking.payments(booking_id,user_id,provider,amount,currency,status,idempotency_key)
    VALUES($1,$2,'MOCK',100000,'VND','PENDING','qa-payment') RETURNING id`,[paidBooking,userId])).rows[0].id;
  await check('Runtime payment success awards points once with concurrent updates',async()=>{
    await Promise.all([1,2].map(()=>runtime.query("UPDATE booking.payments SET status='SUCCEEDED',paid_at=clock_timestamp(),provider_transaction_id='MOCK-QA' WHERE id=$1 AND status='PENDING'",[paymentId])));
    assert.equal((await runtime.query("SELECT count(*)::int AS n FROM booking.loyalty_point_transactions WHERE source_payment_id=$1 AND transaction_type='EARN'",[paymentId])).rows[0].n,1);
  });
  await check('Runtime invoice and full refund create one adjustment and reverse loyalty',async()=>{
    await runtime.query(`INSERT INTO booking.invoices(document_type,payment_id,booking_id,booking_code,check_in_date,check_out_date,amount,currency,transaction_at,issued_by)
      SELECT 'ROOM_PAYMENT',p.id,b.id,b.booking_code,b.check_in_date,b.check_out_date,p.amount,p.currency,p.paid_at,$2
      FROM booking.payments p JOIN booking.bookings b ON b.id=p.booking_id WHERE p.id=$1`,[paymentId,staffId]);
    const db=await runtime.connect();await db.query('BEGIN');
    try {
      await db.query("UPDATE booking.bookings SET status='CANCELLED' WHERE id=$1",[paidBooking]);
      await db.query(`INSERT INTO booking.refunds(payment_id,amount,currency,provider,status,actor_id,idempotency_key,reason,created_at,completed_at)
        VALUES($1,100000,'VND','MOCK','SUCCEEDED',$2,'qa-refund','QA full refund',clock_timestamp(),clock_timestamp())`,[paymentId,staffId]);
      await db.query('COMMIT');
    }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
    const points=(await runtime.query('SELECT sum(points_delta)::text AS total,count(*)::int AS n FROM booking.loyalty_point_transactions WHERE source_payment_id=$1',[paymentId])).rows[0];
    assert.deepEqual(points,{total:'0',n:2});
    assert.equal((await runtime.query('SELECT count(*)::int AS n FROM booking.invoices WHERE payment_id=$1',[paymentId])).rows[0].n,2);
  });
  await check('Duplicate refund is rejected and its transaction rolls back',async()=>{
    const db=await runtime.connect();await db.query('BEGIN');
    try {await assert.rejects(db.query(`INSERT INTO booking.refunds(payment_id,amount,currency,provider,status,actor_id,idempotency_key,reason,created_at,completed_at)
      VALUES($1,100000,'VND','MOCK','SUCCEEDED',$2,'qa-duplicate-refund','QA',clock_timestamp(),clock_timestamp())`,[paymentId,staffId]),{code:'23505'});}
    finally{await db.query('ROLLBACK');db.release();}
  });
  await check('Deferred refund constraint rolls back refund and loyalty reversal at COMMIT',async()=>{
    const source=await booking(runtime,{room:roomIds[4],offset:10});
    const payment=(await runtime.query(`INSERT INTO booking.payments(booking_id,user_id,provider,amount,currency,status,idempotency_key)
      VALUES($1,$2,'MOCK',100000,'VND','PENDING',$3) RETURNING id`,[source,userId,randomUUID()])).rows[0].id;
    await runtime.query("UPDATE booking.payments SET status='SUCCEEDED',paid_at=clock_timestamp(),provider_transaction_id=$2 WHERE id=$1",[payment,'MOCK-'+payment]);
    const db=await runtime.connect();await db.query('BEGIN');
    try {
      await db.query(`INSERT INTO booking.refunds(payment_id,amount,currency,provider,status,actor_id,idempotency_key,reason,created_at,completed_at)
        VALUES($1,100000,'VND','MOCK','SUCCEEDED',$2,$3,'QA invalid uncancelled refund',clock_timestamp(),clock_timestamp())`,[payment,staffId,randomUUID()]);
      await assert.rejects(db.query('COMMIT'),{code:'23514'});
    }finally{await db.query('ROLLBACK');db.release();}
    assert.equal((await runtime.query('SELECT count(*)::int AS n FROM booking.refunds WHERE payment_id=$1',[payment])).rows[0].n,0);
    assert.equal((await runtime.query('SELECT count(*)::int AS n FROM booking.loyalty_point_transactions WHERE source_payment_id=$1',[payment])).rows[0].n,1);
  });
  await check('Create independent Identity and Notification schemas with least privilege runtime',async()=>{
    for(const schema of ['identity','notification']) {
      await admin.query(`CREATE SCHEMA IF NOT EXISTS ${schema} AUTHORIZATION neondb_owner`);
      await admin.query(`ALTER SCHEMA ${schema} OWNER TO neondb_owner`);
      const files=(await readdir(join(root,'services',directories[schema],'db/migrations'))).filter(n=>n.endsWith('.sql')).sort();
      await migrate(owner,schema,files);
      await owner.query(`GRANT USAGE ON SCHEMA ${schema} TO ${schema}_app`);
      await owner.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA ${schema} TO ${schema}_app`);
      await owner.query(`GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA ${schema} TO ${schema}_app`);
    }
  });
  await writeFile('D:/rms/cloudstay-work/qa-fixtures.json',JSON.stringify({roomIds,userId,staffId,discounted,stayId,promotionId,voucherId,paidBooking,paymentId}));
  const env={NODE_ENV:'production',FRONTEND_ORIGIN:'http://127.0.0.1:5175',
    IDENTITY_DATABASE_URL:`postgresql://identity_app:${q.identityPassword}@cloudstay-hien-qa-pg:5432/neondb`,
    BOOKING_DATABASE_URL:`postgresql://booking_app:${q.bookingPassword}@cloudstay-hien-qa-pg:5432/neondb`,
    NOTIFICATION_DATABASE_URL:`postgresql://notification_app:${q.notificationPassword}@cloudstay-hien-qa-pg:5432/neondb`,
    JWT_SECRET:q.jwtSecret,JWT_ISSUER:'cloudstay-hien-qa',JWT_AUDIENCE:'cloudstay-hien-qa',
    INTERNAL_SERVICE_KEY:q.internalKey,IDENTITY_SERVICE_URL:'http://identity-service:3000',
    NOTIFICATION_SERVICE_URL:'http://notification-service:3000',PAYMENT_MOCK_DEMO_ENABLED:'false',
    SEED_DEMO_ACCOUNTS:'false',GOOGLE_CLIENT_ID:'',GOOGLE_CLIENT_SECRET:'',AUTH_RATE_LIMIT_MAX:'200',
    AVATAR_STORAGE_DRIVER:'none',SERVICE_CATALOG_IMAGE_HOSTS:'catalog-image.example.test'};
  await writeFile('D:/rms/cloudstay-work/qa-runtime.env',Object.entries(env).map(([k,v])=>`${k}=${v}`).join('\n')+'\n');
} finally {
  await mkdir(join(root,'docs'),{recursive:true});
  await writeFile(join(root,'docs/HIEN-DATABASE-QA-RESULTS.json'),JSON.stringify({date:'2026-12-09',target:'isolated-loopback:55435',results},null,2)+'\n');
  await runtime.end();await owner.end().catch(()=>{});await upgrade?.end();await admin.end();
}
