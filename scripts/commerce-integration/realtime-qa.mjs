import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {randomUUID} from 'node:crypto';

const root=resolve(import.meta.dirname,'../..');
const {WebSocket}=createRequire(join(root,'services/identity-service/package.json'))('ws');
const q=JSON.parse(await readFile('D:/rms/cloudstay-work/qa-config.json','utf8'));
const f=JSON.parse(await readFile('D:/rms/cloudstay-work/api-fixtures.json','utf8'));
assert.equal(q.host,'127.0.0.1');assert.equal(q.port,55435);assert.equal(q.container,'cloudstay-hien-qa-pg');
const bases={identity:'http://127.0.0.1:3101',notification:'http://127.0.0.1:3103'};
const results=[],sockets=[],tokens={};
async function api(service,method,path,{token,body,internal=false,status=200}={}){
 const r=await fetch(bases[service]+path,{method,headers:{'Content-Type':'application/json',
 ...(token?{Authorization:'Bearer '+token}:{}),...(internal?{'X-Service-Key':q.internalKey}:{})},
 body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
 const payload=await r.json();assert.equal(r.status,status,method+' '+path+' '+payload.error?.code);return payload.data;
}
async function check(name,run){try{await run();results.push({name,status:'PASS'});console.log('PASS '+name);}
 catch(e){results.push({name,status:'FAIL',code:e.code??e.name});throw e;}}
function connect(service,token){
 const path=service==='identity'?'/ws/support':'/ws';
 const socket=new WebSocket(bases[service].replace('http:','ws:')+path,{headers:{Origin:'http://127.0.0.1:5175'}});
 sockets.push(socket);const queue=[],waiters=[];
 const emit=value=>{const i=waiters.findIndex(w=>w.match(value));if(i<0)queue.push(value);else{const w=waiters.splice(i,1)[0];clearTimeout(w.timer);w.resolve(value);}};
 socket.on('message',raw=>emit(JSON.parse(raw.toString())));
 socket.on('close',code=>emit({type:'CLOSE',code}));socket.on('error',()=>emit({type:'SOCKET_ERROR'}));
 socket.on('open',()=>socket.send(JSON.stringify({type:'AUTH',token})));
 return {send:payload=>socket.send(JSON.stringify(payload)),wait(match){
  const i=queue.findIndex(match);if(i>=0)return Promise.resolve(queue.splice(i,1)[0]);
  return new Promise((resolve,reject)=>{const w={match,resolve,timer:setTimeout(()=>{waiters.splice(waiters.indexOf(w),1);reject(new Error('WebSocket QA timeout'));},10000)};waiters.push(w);});
 }};
}
let customer,support,other,notice,chat;
try{
 await check('Live Identity authenticates Customer and Support WebSockets',async()=>{
  for(const role of ['CUSTOMER','SUPPORT'])tokens[role]=(await api('identity','POST','/api/v1/auth/login',{
   body:{email:f.accounts[role].email,password:q.accountPassword}})).access_token;
  customer=connect('identity',tokens.CUSTOMER);support=connect('identity',tokens.SUPPORT);
  await Promise.all([customer,support].map(s=>s.wait(m=>m.type==='AUTH_OK')));
 });
 await check('Customer and Support exchange live chat messages with idempotent ACK',async()=>{
  chat=await api('identity','POST','/api/v1/support/tickets',{token:tokens.CUSTOMER,
   body:{channel:'LIVE_CHAT',category:'OTHER',initial_message:'Synthetic realtime QA'},status:201});
  for(const socket of [customer,support]){socket.send({type:'JOIN_TICKET',ticket_id:chat.id});await socket.wait(m=>m.type==='JOINED_TICKET'&&m.ticket_id===chat.id);}
  const key=randomUUID(),body='Synthetic WebSocket QA message';
  customer.send({type:'SEND_MESSAGE',ticket_id:chat.id,client_message_id:key,body});
  const ack=await customer.wait(m=>m.type==='MESSAGE_ACK'&&m.client_message_id===key);assert.equal(ack.deduplicated,false);
  const delivered=await support.wait(m=>m.type==='MESSAGE_CREATED'&&m.message.client_message_id===key);assert.equal(delivered.message.body,body);
  customer.send({type:'SEND_MESSAGE',ticket_id:chat.id,client_message_id:key,body});
  assert.equal((await customer.wait(m=>m.type==='MESSAGE_ACK'&&m.client_message_id===key)).deduplicated,true);
  support.send({type:'SEND_MESSAGE',ticket_id:chat.id,client_message_id:randomUUID(),body:'Synthetic staff reply'});
  await customer.wait(m=>m.type==='MESSAGE_CREATED'&&m.message.body==='Synthetic staff reply');
 });
 await check('Cross-user live chat room join is denied by live authorization',async()=>{
  const email='ws.'+randomUUID().slice(0,8)+'@hien-qa.invalid';
  await api('identity','POST','/api/v1/auth/register',{body:{email,password:q.accountPassword,full_name:'Synthetic WS cross-user'},status:201});
  const token=(await api('identity','POST','/api/v1/auth/login',{body:{email,password:q.accountPassword}})).access_token;
  other=connect('identity',token);await other.wait(m=>m.type==='AUTH_OK');
  other.send({type:'JOIN_TICKET',ticket_id:chat.id});
  const denied=await other.wait(m=>m.type==='ERROR'&&m.ticket_id===chat.id);assert.ok(['FORBIDDEN','NOT_FOUND','SUPPORT_TICKET_NOT_FOUND','TICKET_NOT_FOUND'].includes(denied.code));
 });
 await check('Notification WebSocket delivers a real internal QA event once',async()=>{
  notice=connect('notification',tokens.CUSTOMER);await notice.wait(m=>m.type==='AUTH_OK');
  const event={event_id:randomUUID(),event_type:'BOOKING_CREATED',aggregate_id:randomUUID(),user_id:f.accounts.CUSTOMER.id,
   payload:{booking_code:'WS-QA',room_name:'Synthetic WS QA'},occurred_at:new Date().toISOString()};
  const created=await api('notification','POST','/internal/v1/events',{body:event,internal:true,status:201});
  const push=await notice.wait(m=>m.type==='NOTIFICATION_CREATED'&&m.notification_id===created.id);assert.equal(push.audience,'USER');
  assert.equal((await api('notification','POST','/internal/v1/events',{body:event,internal:true})).id,created.id);
 });
 await check('Locked/revoked account cannot authenticate new sockets in Identity or Notification',async()=>{
  for(const service of ['identity','notification']){const denied=connect(service,f.sessions.OTHER);assert.equal((await denied.wait(m=>m.type==='CLOSE')).code,1008);}
 });
}finally{
 for(const socket of sockets)socket.terminate();
 await writeFile(join(root,'docs/HIEN-REALTIME-QA-RESULTS.json'),JSON.stringify({date:'2026-12-09',target:'isolated Docker loopback3101/3103',results},null,2)+'\n');
}
