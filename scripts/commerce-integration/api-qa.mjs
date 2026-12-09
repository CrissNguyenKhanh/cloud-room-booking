import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { resolve, join } from 'node:path';
import { todayInVietnam, addDays } from '../../services/booking-service/src/utils/stay.js';

const root=resolve(import.meta.dirname,'../..');
const req=createRequire(join(root,'services/booking-service/package.json'));
const {Pool}=req('pg');const bcrypt=createRequire(join(root,'services/identity-service/package.json'))('bcryptjs');
const q=JSON.parse(await readFile('D:/rms/cloudstay-work/qa-config.json','utf8'));
assert.equal(q.port,55435);assert.equal(q.container,'cloudstay-hien-qa-pg');
const db=new Pool({host:'127.0.0.1',port:55435,database:'neondb',user:'cloudstay_hien_admin',password:q.adminPassword});
const bases={identity:'http://127.0.0.1:3101',booking:'http://127.0.0.1:3102',notification:'http://127.0.0.1:3103'};
const results=[],accounts={},sessions={};
async function test(name,work){try{await work();results.push({name,status:'PASS'});console.log('PASS '+name);}
catch(error){results.push({name,status:'FAIL',error:error.message});console.error('FAIL '+name+' '+error.message);throw error;}}
async function api(service,method,path,{role='CUSTOMER',body,key,status=200}={}) {
  const response=await fetch(bases[service]+path,{method,headers:{'Content-Type':'application/json','X-Request-Id':'hien-qa-'+randomUUID(),
    ...(sessions[role]?{Authorization:'Bearer '+sessions[role]}:{}),...(key?{'Idempotency-Key':key}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const data=await response.json();
  assert.ok((Array.isArray(status)?status:[status]).includes(response.status),`${method} ${path}: HTTP ${response.status} ${data.error?.code??''}; expected ${status}`);
  return {data:data.data,body:data,status:response.status,headers:response.headers};
}
const today=todayInVietnam(),tag=randomUUID().slice(0,8),rooms=[];
const makeBooking=async(room,offset=0,voucher)=>{
  const body={room_id:room,check_in_date:addDays(today,offset),check_out_date:addDays(today,offset+1),guests:1,...(voucher?{voucher_code:voucher}:{})};
  if(voucher)body.price_confirmation=(await api('booking','POST','/api/v1/promotions/quote',{body})).data.price_confirmation;
  const key=randomUUID();return {booking:(await api('booking','POST','/api/v1/bookings',{body,key,status:201})).data,body,key};
};
let booking,payment,stay,service,order,promotion,voucher,invoice;
try{
  await test('Docker health and readiness: Identity, Booking, Notification',async()=>{
    for(const service of Object.keys(bases)){await api(service,'GET','/health',{role:'GUEST'});await api(service,'GET','/ready',{role:'GUEST'});}
  });
  await test('K01 Customer registration/login and synthetic seven-role fixture',async()=>{
    const hash=await bcrypt.hash(q.accountPassword,10);
    for(const role of ['ADMIN','MANAGER','RECEPTIONIST','HOUSEKEEPING','SUPPORT']){
      const email=`${role.toLowerCase()}.${tag}@hien-qa.invalid`;
      const user=(await db.query("INSERT INTO identity.users(email,password_hash,full_name,role) VALUES($1,$2,$3,$4) RETURNING id,email,role",[email,hash,'QA '+role,role])).rows[0];accounts[role]=user;
    }
    for(const role of ['CUSTOMER','OTHER']){
      const email=`${role.toLowerCase()}.${tag}@hien-qa.invalid`;
      const result=await api('identity','POST','/api/v1/auth/register',{role:'GUEST',body:{email,password:q.accountPassword,full_name:'QA '+role},status:201});
      accounts[role]={...result.data,email};
    }
    for(const [role,account] of Object.entries(accounts)){
      const login=await api('identity','POST','/api/v1/auth/login',{role:'GUEST',body:{email:account.email,password:q.accountPassword}});
      sessions[role]=login.data.access_token;assert.ok(sessions[role]);accounts[role].id=(await api('identity','GET','/api/v1/users/me',{role})).data.id;
    }
    for(let i=0;i<12;i++){const id=randomUUID();rooms.push(id);await db.query(`INSERT INTO booking.rooms(id,name,capacity,room_number,room_type,price_per_night)
      VALUES($1,$2,3,$2,'standard',100000)`,[id,'API-'+tag+'-'+i]);}
  });
  await test('Commerce RBAC across Guest, Customer, Admin, Support, Manager, Receptionist, Housekeeping',async()=>{
    const routes=[['/api/v1/membership/manage',['ADMIN','MANAGER']],['/api/v1/services/admin',['ADMIN','MANAGER']],
      ['/api/v1/services/orders/manage',['ADMIN','MANAGER','RECEPTIONIST']],['/api/v1/invoices/staff/payments',['ADMIN','MANAGER','RECEPTIONIST']],
      ['/api/v1/membership/me',['CUSTOMER','ADMIN']]];
    for(const role of ['GUEST','CUSTOMER','ADMIN','SUPPORT','MANAGER','RECEPTIONIST','HOUSEKEEPING']){
      await api('booking','GET','/api/v1/services',{role});
      for(const [route,allowed] of routes)await api('booking','GET',route,{role,status:role==='GUEST'?401:allowed.includes(role)?200:403});
      await api('identity','GET','/api/v1/admin/dashboard',{role,status:role==='GUEST'?401:role==='ADMIN'?200:403});
    }
  });
  await test('Membership enrollment is idempotent and uses verified live Identity',async()=>{
    const first=await api('booking','POST','/api/v1/membership/me/enrollment',{body:{},status:201});
    assert.equal((await api('booking','POST','/api/v1/membership/me/enrollment',{body:{}})).data.id,first.data.id);
  });
  await test('Promotion and voucher administration uses Manager permission; Receptionist cannot write',async()=>{
    const body={name:'QA '+tag,description:'QA only',discount_type:'FIXED_VND',discount_value:10000,max_discount:null,min_amount:0,
      starts_at:new Date(Date.now()-86400000).toISOString(),ends_at:new Date(Date.now()+7*86400000).toISOString(),active:true,
      visibility:'PRIVATE',requires_membership:false,minimum_tier:null,usage_limit:10,per_user_limit:10};
    await api('booking','POST','/api/v1/promotions/manage',{role:'RECEPTIONIST',body,status:403});
    promotion=(await api('booking','POST','/api/v1/promotions/manage',{role:'MANAGER',body,status:201})).data;
    voucher=(await api('booking','POST','/api/v1/vouchers/manage',{role:'MANAGER',body:{promotion_id:promotion.id,code:'QA_'+tag.toUpperCase(),active:true},status:201})).data;
  });
  await test('Voucher quote, booking and idempotent replay preserve confirmed price',async()=>{
    const created=await makeBooking(rooms[0],0,voucher.code);booking=created.booking;assert.equal(Number(booking.total_price),90000);
    assert.equal((await api('booking','POST','/api/v1/bookings',{body:created.body,key:created.key})).data.id,booking.id);
    const count=(await db.query('SELECT count(*)::int AS n FROM booking.outbox_events WHERE aggregate_id=$1 AND event_type=\'BOOKING_CREATED\'',[booking.id])).rows[0].n;assert.equal(count,1);
  });
  await test('Concurrent MOCK payments and loyalty do not duplicate successful transactions',async()=>{
    const key=randomUUID();const responses=await Promise.all([1,2].map(()=>api('booking','POST',`/api/v1/bookings/${booking.id}/payments`,{body:{provider:'MOCK'},key,status:[200,201]})));
    payment=(await api('booking','GET',`/api/v1/bookings/${booking.id}/payment`)).data;assert.equal(payment.status,'SUCCEEDED');
    assert.equal((await db.query("SELECT count(*)::int AS n FROM booking.payments WHERE booking_id=$1 AND status='SUCCEEDED'",[booking.id])).rows[0].n,1);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM booking.loyalty_point_transactions WHERE source_payment_id=$1 AND transaction_type='EARN'",[payment.id])).rows[0].n,1);
    assert.equal((await api('booking','GET','/api/v1/membership/me/loyalty?include_tier=true')).data.balance,'9');
  });
  await test('N07 Receptionist check-in; N15 Customer stay request',async()=>{
    const result=await api('booking','POST','/api/v1/operations/check-in',{role:'RECEPTIONIST',body:{bookingId:booking.id},status:201});stay=result.data.stay??result.data;
    await api('booking','POST',`/api/v1/bookings/${booking.id}/stay-requests`,{body:{category:'AMENITIES',title:'QA extra towel',notes:'QA synthetic'},status:201});
    await api('booking','GET',`/api/v1/bookings/${booking.id}/stay-requests`);
  });
  await test('Service catalog, Customer ordering and Staff transitions use one shared billing contract',async()=>{
    service=(await api('booking','POST','/api/v1/services/admin',{role:'MANAGER',body:{name:'QA breakfast '+tag,description:'Synthetic breakfast',price_amount:25000,currency:'VND',availability_status:'AVAILABLE'},status:201})).data;
    const key=randomUUID(),body={booking_id:booking.id,service_id:service.id,quantity:2};
    const responses=await Promise.all([1,2].map(()=>api('booking','POST','/api/v1/services/orders',{body,key,status:[200,201]})));
    order=responses[0].data;assert.equal(order.id,responses[1].data.id);
    for(const [version,status] of ['CONFIRMED','IN_PROGRESS','COMPLETED'].entries())await api('booking','POST',`/api/v1/services/orders/manage/${order.id}/transitions`,{role:'RECEPTIONIST',body:{status,expected_version:version},key:randomUUID(),status:201});
    const summary=(await api('booking','GET',`/api/v1/payments/bookings/${booking.id}/summary`)).data;
    assert.equal(summary.room.paid_amount,90000);assert.equal(summary.services.charged_amount,50000);assert.equal(summary.totals.due_amount,50000);
  });
  await test('N11 Voucher Room Transfer retains immutable snapshot and recorded payment',async()=>{
    const before=(await db.query('SELECT total_price,pricing_snapshot,promotion_id,voucher_id,nights,price_per_night FROM booking.bookings WHERE id=$1',[booking.id])).rows[0];
    await api('booking','POST',`/api/v1/operations/stays/${stay.id}/transfer`,{role:'RECEPTIONIST',body:{targetRoomId:rooms[1],reason:'QA same category'}});
    assert.deepEqual((await db.query('SELECT total_price,pricing_snapshot,promotion_id,voucher_id,nights,price_per_night FROM booking.bookings WHERE id=$1',[booking.id])).rows[0],before);
  });
  await test('N08 Checkout outbox and invoice match the paid room transaction',async()=>{
    await api('booking','POST',`/api/v1/operations/stays/${stay.id}/check-out`,{role:'RECEPTIONIST',body:{}});
    assert.equal((await db.query("SELECT count(*)::int AS n FROM booking.outbox_events WHERE aggregate_id=$1 AND event_type='STAY_CHECKED_OUT'",[stay.id])).rows[0].n,1);
    invoice=(await api('booking','POST',`/api/v1/invoices/staff/payments/${payment.id}`,{role:'MANAGER',body:{},status:201})).data;
    assert.equal(Number(invoice.amount),90000);await api('booking','GET',`/api/v1/invoices/me/${invoice.id}`);
    await api('booking','POST',`/api/v1/refunds/staff/payments/${payment.id}`,{role:'MANAGER',body:{reason:'QA after checkout'},key:randomUUID(),status:409});
  });
  await test('Early checkout blocks new service orders even before scheduled departure',async()=>{
    await api('booking','POST','/api/v1/services/orders',{body:{booking_id:booking.id,service_id:service.id,quantity:1},key:randomUUID(),status:409});
  });
  await test('IDOR: another Customer cannot access booking, payment summary, order or invoice',async()=>{
    for(const route of [`/api/v1/bookings/${booking.id}`,`/api/v1/payments/bookings/${booking.id}/summary`,`/api/v1/services/orders/${order.id}`,`/api/v1/invoices/me/${invoice.id}`])await api('booking','GET',route,{role:'OTHER',status:404});
  });
  await test('N01–N06,N10,N17,N18 Operations reads and Staff isolation',async()=>{
    for(const route of ['/api/v1/operations/reception/overview','/api/v1/operations/rooms','/api/v1/operations/calendar',
      '/api/v1/operations/arrivals','/api/v1/operations/departures','/api/v1/operations/stays','/api/v1/operations/analytics/room-usage','/api/v1/operations/logs']){
      await api('booking','GET',route,{role:'MANAGER'});await api('booking','GET',route,{role:'CUSTOMER',status:403});
    }
  });
  await test('N09 Walk-in booking, N12–N14/N16 housekeeping assignment and maintenance conflicts',async()=>{
    const walk=(await api('booking','POST','/api/v1/operations/walk-in-bookings',{role:'RECEPTIONIST',body:{roomId:rooms[2],checkInDate:today,checkOutDate:addDays(today,1),guests:1,checkInNow:true},key:randomUUID(),status:201})).data;
    assert.ok(walk.booking.id);assert.equal(walk.stay.status,'CHECKED_IN');await api('booking','GET','/api/v1/operations/housekeeping/staff',{role:'MANAGER'});
    await api('booking','PATCH',`/api/v1/operations/rooms/${rooms[3]}/status`,{role:'HOUSEKEEPING',body:{housekeepingStatus:'CLEAN'}});
    const task=(await api('booking','POST','/api/v1/operations/housekeeping/tasks',{role:'MANAGER',body:{roomId:rooms[3],taskType:'INSPECTION'},status:201})).data;
    await api('booking','PATCH',`/api/v1/operations/housekeeping/tasks/${task.id}/assign`,{role:'MANAGER',body:{assignedTo:accounts.HOUSEKEEPING.id}});
    await api('booking','PATCH',`/api/v1/operations/housekeeping/tasks/${task.id}/status`,{role:'HOUSEKEEPING',body:{status:'IN_PROGRESS'}});
    await api('booking','PATCH',`/api/v1/operations/housekeeping/tasks/${task.id}/status`,{role:'HOUSEKEEPING',body:{status:'COMPLETED'}});
    await api('booking','POST','/api/v1/operations/maintenance',{role:'MANAGER',body:{roomId:rooms[4],title:'QA blocked room',priority:'HIGH',blockStartDate:today,blockEndDate:addDays(today,2)},status:201});
    await api('booking','POST','/api/v1/bookings',{body:{room_id:rooms[4],check_in_date:today,check_out_date:addDays(today,1),guests:1},key:randomUUID(),status:409});
  });
  await test('Voucher refund-and-cancel is idempotent, reverses loyalty, retains redemption and emits cancellation',async()=>{
    const second=(await makeBooking(rooms[5],5,voucher.code)).booking;
    const paid=(await api('booking','POST',`/api/v1/bookings/${second.id}/payments`,{body:{provider:'MOCK'},key:randomUUID(),status:201})).data;
    const key=randomUUID(),body={reason:'QA refund before arrival'};
    const a=await api('booking','POST',`/api/v1/refunds/staff/payments/${paid.id}`,{role:'MANAGER',body,key,status:201});
    const b=await api('booking','POST',`/api/v1/refunds/staff/payments/${paid.id}`,{role:'MANAGER',body,key});assert.equal(a.data.id,b.data.id);
    assert.equal((await db.query('SELECT sum(points_delta)::text AS total FROM booking.loyalty_point_transactions WHERE source_payment_id=$1',[paid.id])).rows[0].total,'0');
    assert.equal((await db.query('SELECT voucher_id FROM booking.bookings WHERE id=$1',[second.id])).rows[0].voucher_id,voucher.id);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM booking.outbox_events WHERE aggregate_id=$1 AND event_type='BOOKING_CANCELLED'",[second.id])).rows[0].n,1);
  });
  await test('Voucher usage limit serializes concurrent redemption',async()=>{
    const rule={...promotion,name:'QA race '+tag,usage_limit:1,visibility:'PUBLIC'};
    const body=Object.fromEntries(['name','description','discount_type','discount_value','max_discount','min_amount','starts_at','ends_at','active','visibility','requires_membership','minimum_tier','usage_limit','per_user_limit'].map(k=>[k,rule[k]]));
    const limited=(await api('booking','POST','/api/v1/promotions/manage',{role:'MANAGER',body,status:201})).data;
    const intents=await Promise.all([rooms[6],rooms[7]].map(async room=>{
      const payload={room_id:room,check_in_date:addDays(today,8),check_out_date:addDays(today,9),guests:1,promotion_id:limited.id};
      payload.price_confirmation=(await api('booking','POST','/api/v1/promotions/quote',{body:payload})).data.price_confirmation;return payload;
    }));
    const responses=await Promise.all(intents.map(body=>api('booking','POST','/api/v1/bookings',{body,key:randomUUID(),status:[201,409]})));
    assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM booking.bookings WHERE promotion_id=$1',[limited.id])).rows[0].n,1);
  });
  await test('Notifications and revenue report consume live payment/refund/outbox data',async()=>{
    const notification=await api('notification','GET','/api/v1/notifications');assert.ok(notification.body.data.length>0);
    const revenue=await api('booking','GET',`/api/v1/reports/revenue?from=${today}&to=${addDays(today,1)}&timezone=Asia%2FHo_Chi_Minh&granularity=day`,{role:'MANAGER'});
    assert.ok(BigInt(revenue.data.summary.cash.gross_amount)>0n);assert.ok(BigInt(revenue.data.summary.cash.refunded_amount)>0n);
  });
  await test('K Support ticket and live chat REST remain operational; ADMIN audit logs accessible',async()=>{
    const ticket=(await api('identity','POST','/api/v1/support/tickets',{body:{category:'OTHER',subject:'QA support ticket',description:'Synthetic local QA support request'},status:201})).data;
    await api('identity','GET','/api/v1/support/tickets',{role:'SUPPORT'});
    const chat=(await api('identity','POST','/api/v1/support/tickets',{body:{channel:'LIVE_CHAT',category:'OTHER',initial_message:'QA live chat hello'},status:201})).data;
    await api('identity','GET',`/api/v1/support/tickets/${chat.id}/messages`);
    await api('identity','GET','/api/v1/admin/audit-logs',{role:'ADMIN'});
  });
  await test('Session revocation is enforced by Identity, Booking and Notification',async()=>{
    await api('identity','PATCH',`/api/v1/admin/users/${accounts.OTHER.id}/status`,{role:'ADMIN',body:{status:'LOCKED'}});
    await api('booking','GET','/api/v1/membership/me',{role:'OTHER',status:[401,403]});
    await api('notification','GET','/api/v1/notifications',{role:'OTHER',status:[401,403]});
    await api('identity','GET','/api/v1/users/me',{role:'OTHER',status:[401,403]});
  });
  await writeFile('D:/rms/cloudstay-work/api-fixtures.json',JSON.stringify({accounts,sessions,rooms,booking,payment,stay,service,order,promotion,voucher,invoice}));
}finally{
  await writeFile(join(root,'docs/HIEN-API-QA-RESULTS.json'),JSON.stringify({date:'2026-12-09',target:'Docker QA loopback 3101–3103 / PostgreSQL 55435',results},null,2)+'\n');
  await db.end();
}
