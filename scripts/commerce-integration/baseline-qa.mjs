import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { resolve,join } from 'node:path';
const root=resolve(import.meta.dirname,'../..'),req=createRequire(join(root,'services/booking-service/package.json'));
const {Pool}=req('pg');const q=JSON.parse(await readFile('D:/rms/cloudstay-work/qa-config.json','utf8'));
const f=JSON.parse(await readFile('D:/rms/cloudstay-work/api-fixtures.json','utf8'));
const db=new Pool({host:'127.0.0.1',port:55435,user:'booking_app',password:q.bookingPassword,database:'neondb'});
const results=[];
async function request(method,path,role,body,key){const r=await fetch('http://127.0.0.1:3104'+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+f.sessions[role],...(key?{'Idempotency-Key':key}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,body:await r.json()};}
async function check(name,fn){await fn();results.push({name,status:'PASS'});console.log('PASS '+name);}
try{
 await check('Exact baseline 20cba249 serves room search, bookings and Operations against 001–017',async()=>{
  for(const path of ['/ready','/api/v1/rooms','/api/v1/bookings/me'])assert.equal((await request('GET',path,'CUSTOMER')).status,200);
  assert.equal((await request('GET','/api/v1/operations/calendar','RECEPTIONIST')).status,200);
 });
 await check('Baseline creates a plain booking and completes MOCK payment on upgraded schema',async()=>{
  const room=randomUUID();await db.query("INSERT INTO booking.rooms(id,name,capacity,room_number,room_type,price_per_night) VALUES($1,$2,2,$2,'standard',100000)",[room,'BASE-'+room.slice(0,8)]);
  const dates=(await db.query("SELECT current_date::text AS start,(current_date+1)::text AS finish")).rows[0];
  const booking=await request('POST','/api/v1/bookings','CUSTOMER',{room_id:room,check_in_date:dates.start,check_out_date:dates.finish,guests:1},randomUUID());assert.equal(booking.status,201);
  const payment=await request('POST',`/api/v1/bookings/${booking.body.data.id}/payments`,'CUSTOMER',{provider:'MOCK'},randomUUID());assert.ok([200,201].includes(payment.status));
 });
 await check('Backward compatibility boundary: old transfer lacks guarded Commerce transaction context',async()=>{
  const source=randomUUID(),target=randomUUID(),id=randomUUID(),stay=randomUUID();
  for(const room of [source,target])await db.query("INSERT INTO booking.rooms(id,name,capacity,room_number,room_type,price_per_night) VALUES($1,$2,2,$2,'standard',100000)",[room,'BASE-'+room.slice(0,8)]);
  await db.query(`INSERT INTO booking.bookings(id,room_id,user_id,booking_code,status,check_in_date,check_out_date,guests,nights,price_per_night,total_price,idempotency_key,request_hash,promotion_id,voucher_id,pricing_snapshot)
   SELECT $1::uuid,$2,user_id,$3,'CONFIRMED',current_date,current_date+1,guests,nights,price_per_night,total_price,$1::uuid::text,'baseline-qa',promotion_id,voucher_id,pricing_snapshot
   FROM booking.bookings WHERE id=$4`,[id,source,'BASE-'+id.slice(0,8),f.booking.id]);
  await db.query("INSERT INTO booking.stays(id,booking_id,room_id,status,checked_in_by) VALUES($1,$2,$3,'CHECKED_IN',$4)",[stay,id,source,f.accounts.RECEPTIONIST.id]);
  const response=await request('POST',`/api/v1/operations/stays/${stay}/transfer`,'RECEPTIONIST',{targetRoomId:target,reason:'QA baseline compatibility'});
  assert.equal(response.status,500);
  assert.equal((await db.query('SELECT room_id FROM booking.bookings WHERE id=$1',[id])).rows[0].room_id,source);
  results.push({name:'Old binary Room Transfer on new discounted bookings',status:'INCOMPATIBLE',impact:'A maintenance window is required; never route new Commerce writes to the baseline binary.'});
 });
}finally{await db.end();await writeFile(join(root,'docs/HIEN-BASELINE-COMPATIBILITY.json'),JSON.stringify({baseline:'20cba2499b0f2704f3cd2a0a3ae591d96066ff3c',database:'local QA upgraded 001–017',results,releaseStrategy:'Maintenance window; gate all writes, migrate, deploy new Booking, validate, then release Frontend and reopen traffic. Keep writes closed if rollback is required.'},null,2)+'\n');}
