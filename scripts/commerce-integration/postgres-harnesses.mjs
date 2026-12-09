import { readFile,writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve,join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const root=resolve(import.meta.dirname,'../..'),req=createRequire(join(root,'services/booking-service/package.json'));
const {Pool}=req('pg'),exec=promisify(execFile);
const q=JSON.parse(await readFile('D:/rms/cloudstay-work/qa-config.json','utf8'));
if(q.port!==55435||q.container!=='cloudstay-hien-qa-pg')throw Error('Wrong QA target');
const witness='postgresql://booking_app@127.0.0.1:55435/neondb';const url=new URL(witness);url.password=q.bookingPassword;
const pool=new Pool({connectionString:url.href});const results=[];
const env={...process.env,NODE_ENV:'test',BOOKING_DATABASE_URL:url.href,FRONTEND_ORIGIN:'http://127.0.0.1:5175',
 JWT_SECRET:q.jwtSecret,JWT_ISSUER:'cloudstay-hien-qa',JWT_AUDIENCE:'cloudstay-hien-qa',INTERNAL_SERVICE_KEY:q.internalKey,
 IDENTITY_SERVICE_URL:'http://127.0.0.1:3101',NOTIFICATION_SERVICE_URL:'http://127.0.0.1:3103',
 NODE_OPTIONS:'--max-old-space-size=256 --max-semi-space-size=8'};
async function fixture(){const room=randomUUID(),booking=randomUUID(),user=randomUUID(),service=randomUUID();
 await pool.query(`INSERT INTO booking.rooms(id,name,capacity,room_number,room_type,price_per_night) VALUES($1,$2,2,$2,'standard',100000)`,[room,'PG-'+room.slice(0,10)]);
 await pool.query(`INSERT INTO booking.bookings(id,room_id,user_id,booking_code,status,check_in_date,check_out_date,guests,nights,price_per_night,total_price,idempotency_key,request_hash)
 VALUES($1::uuid,$2,$3,$4,'CONFIRMED',current_date+20,current_date+21,1,1,100000,100000,$1::uuid::text,'pg-qa')`,[booking,room,user,'PG-'+booking.slice(0,10)]);
 await pool.query("INSERT INTO booking.hotel_services(id,name,description,price,currency,status) VALUES($1,$2,'Synthetic PG fixture',25000,'VND','AVAILABLE')",[service,'PG-'+service.slice(0,10)]);
 return {booking,user,service};}
async function run(file,extra){let stdout='';try{const output=await exec(process.execPath,['--test','--test-concurrency=1','--test-reporter=tap','services/booking-service/tests/'+file+'.integration.test.js'],{cwd:root,env:{...env,...extra},timeout:90000,maxBuffer:3e6});stdout=output.stdout;
 if(!/^# pass 1$/m.test(stdout)||!/^# skipped 0$/m.test(stdout))throw Error('Harness did not run');results.push({name:file,status:'PASS'});console.log('PASS '+file);
 }catch(error){stdout=error.stdout??stdout;results.push({name:file,status:'FAIL'});console.error('FAIL '+file);process.exitCode=1;}
 await writeFile('D:/rms/cloudstay-work/pg-'+file+'.log',stdout);}
try{
 const payment=await fixture();await run('payment-recovery',{H02_PAYMENT_PG_ENABLED:'true',H02_PAYMENT_PG_BOOKING_ID:payment.booking,
  PAYMENT_MOCK_DEMO_ENABLED:'true',PAYMENT_MOCK_LAB_TARGET:witness,PAYMENT_MOCK_FIXTURES:JSON.stringify({[payment.booking]:'FAIL_ONCE'})});
 await run('service-catalog',{H12_CATALOG_PG_ENABLED:'true',H12_CATALOG_FIXTURE_ENABLED:'true',H12_CATALOG_LAB_TARGET:witness});
 const order=await fixture();await run('service-orders',{SERVICE_ORDER_PG_ENABLED:'true',SERVICE_ORDER_TEST_TARGET:witness,SERVICE_ORDER_TEST_BOOKING_ID:order.booking,SERVICE_ORDER_TEST_SERVICE_ID:order.service});
 const management=await fixture();const id=randomUUID();await pool.query(`INSERT INTO booking.service_orders(id,booking_id,service_id,user_id,service_name,quantity,unit_price,currency,idempotency_key)
 VALUES($1,$2,$3,$4,'Synthetic PG order',1,25000,'VND',$5)`,[id,management.booking,management.service,management.user,randomUUID()]);
 await run('service-order-management',{SERVICE_ORDER_MANAGEMENT_PG_ENABLED:'true',SERVICE_ORDER_MANAGEMENT_TEST_TARGET:witness,SERVICE_ORDER_MANAGEMENT_TEST_ORDER_ID:id,SERVICE_ORDER_MANAGEMENT_TEST_ACTOR_ID:randomUUID()});
 const catalog=await fixture();await run('service-catalog-admin',{SERVICE_CATALOG_ADMIN_PG_ENABLED:'true',SERVICE_CATALOG_ADMIN_TEST_TARGET:witness,SERVICE_CATALOG_ADMIN_TEST_BOOKING_ID:catalog.booking,SERVICE_CATALOG_ADMIN_TEST_ACTOR_ID:randomUUID()});
}finally{await pool.end();await writeFile(join(root,'docs/HIEN-POSTGRES-HARNESS-RESULTS.json'),JSON.stringify({date:'2026-12-09',target:'booking_app@127.0.0.1:55435/neondb',results},null,2)+'\n');}
