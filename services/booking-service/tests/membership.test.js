import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { ApiError } from '../src/utils/errors.js';

const owner = randomUUID();
const other = randomUUID();
const membershipId = randomUUID();
const now = '2026-12-06T00:00:00.000Z';
const profile = { id: membershipId, membership_code: 'CS-' + membershipId.replaceAll('-','').toUpperCase(),
  status: 'ACTIVE', joined_at: now, updated_at: now, version: 0 };
const config = { serviceName:'booking-service', nodeEnv:'test', jwtSecret:randomUUID(),
  jwtIssuer:'membership-test', jwtAudience:'membership-test' };
const token = (sub, role = 'USER', expiresIn = '2m') =>
  'Bearer ' + jwt.sign({ role, status:'ACTIVE' }, config.jwtSecret,
    { subject:sub, issuer:config.jwtIssuer, audience:config.jwtAudience, expiresIn });
const base = '/api/v1/membership';

function fixture() {
  const calls = [];
  const accounts = new Map();
  let record = null;
  const repository = {
    async findOwn(id) { calls.push(['own',id]); return id === owner ? record : null; },
    async enroll(id) {
      calls.push(['enroll',id]);
      const created = !record;
      if (created) record = { ...profile };
      return { membership:record, created };
    },
    async updateStatus(id, status, version) {
      calls.push(['update',id,status,version]);
      if (!record || record.version !== version || record.status === status) return null;
      record = { ...record, status, version:version + 1 };
      return record;
    },
    async list(query) {
      calls.push(['list',query]);
      return { data:record ? [record] : [], meta:{ page:query.page,limit:query.limit,total:record ? 1 : 0 } };
    },
    async findById(id) { calls.push(['detail',id]); return id === membershipId ? record : null; },
  };
  const identityClient = { async assertActive(id,requestId) {
    calls.push(['identity',id,requestId]);
    const value = accounts.get(id);
    if (value instanceof Error) throw value;
    return value ?? { id, role:'USER',status:'ACTIVE' };
  } };
  const app = createApp({ config, pool:{}, identityClient, membershipRepository:repository });
  return { calls, accounts, http:(method,path,auth) => {
    const operation = request(app)[method](base + path);
    return auth ? operation.set('Authorization',auth) : operation;
  } };
}

test('own read, opt-in, retry and reversible status keep the same profile', async () => {
  const { http, calls } = fixture();
  const auth = token(owner,'CUSTOMER');
  const get = (authorization = auth) => http('get','/me',authorization).expect('Cache-Control','no-store').expect(200);
  const enroll = () => http('post','/me/enrollment',auth).send({});
  assert.deepEqual((await get()).body,{data:null});
  assert.deepEqual(calls,[['own',owner]]);
  assert.deepEqual((await enroll().set('X-Request-Id','membership-local').expect(201)).body,{data:profile});
  assert.deepEqual(calls[1],['identity',owner,'membership-local']);
  assert.deepEqual((await enroll().expect(200)).body,{data:profile});
  assert.deepEqual((await get(token(other))).body,{data:null});
  const patch = (status,expected_version) => http('patch','/me/status',auth).send({status,expected_version});
  assert.equal((await patch('INACTIVE',0).expect(200)).body.data.status,'INACTIVE');
  assert.equal((await enroll().expect(200)).body.data.status,'INACTIVE');
  assert.equal((await patch('ACTIVE',0).expect(409)).body.error.code,'MEMBERSHIP_STATUS_CONFLICT');
  assert.equal((await patch('INACTIVE',1).expect(409)).body.error.code,'MEMBERSHIP_STATUS_CONFLICT');
  const resumed = (await patch('ACTIVE',1).expect(200)).body.data;
  assert.deepEqual(resumed,{...profile,version:2});
});

test('rejects invalid credentials, mass assignment and ineligible live roles before SQL', async () => {
  const { http, calls, accounts } = fixture();
  const auth = token(owner);
  await http('get','/me').expect(401).expect('Cache-Control','no-store');
  await http('get','/me','Bearer invalid').expect(401);
  await http('get','/me',token(owner,'USER',-1)).expect(401);
  await http('get','/me',token('bad-subject')).expect(401);
  await http('get','/me',token(owner,'UNKNOWN')).expect(401);
  for (const role of ['MANAGER','RECEPTIONIST','HOUSEKEEPING','SUPPORT']) await http('get','/me',token(owner,role)).expect(403);
  await http('post','/me/enrollment',token(owner,'ADMIN')).send({}).expect(403);
  await http('post','/me/enrollment',auth).send({user_id:other,role:'ADMIN'}).expect(400);
  await http('patch','/me/status',auth).send({status:'ACTIVE',expected_version:0,user_id:other}).expect(400);
  await http('patch','/me/status',auth).send({status:'INVALID',expected_version:0}).expect(400);
  await http('patch','/me/status',auth).send({status:'ACTIVE',expected_version:'0'}).expect(400);
  assert.deepEqual(calls,[]);
  accounts.set(owner,{id:owner,role:'MANAGER',status:'ACTIVE'});
  await http('post','/me/enrollment',auth).send({}).expect(403);
  accounts.set(owner,new ApiError(403,'ACCOUNT_LOCKED','Account locked'));
  await http('patch','/me/status',auth).send({status:'INACTIVE',expected_version:0}).expect(403);
  accounts.set(owner,new Error('Identity unavailable'));
  await http('post','/me/enrollment',auth).send({}).expect(503);
  assert.deepEqual(calls.map(([kind])=>kind),['identity','identity','identity']);
});

test('staff lookup is scoped, paged, private and read only', async () => {
  const { http, calls } = fixture();
  await http('post','/me/enrollment',token(owner)).send({}).expect(201);
  for (const role of ['USER','CUSTOMER','RECEPTIONIST','HOUSEKEEPING','SUPPORT']) {
    await http('get','/manage',token(other,role)).expect(403);
  }
  const manager = token(other,'MANAGER');
  const admin = token(other,'ADMIN');
  await http('get','/manage?q=abc%25',manager).expect(400);
  await http('get','/manage?page=0',manager).expect(400);
  await http('get','/manage?status=REMOVED',admin).expect(400);
  const list = await http('get','/manage?q=cs-ab&status=ACTIVE&page=2&limit=3',manager)
    .expect('Cache-Control','no-store').expect(200);
  assert.deepEqual(list.body,{data:[profile],meta:{page:2,limit:3,total:1}});
  assert.deepEqual(calls.at(-1),['list',{q:'CS-AB',status:'ACTIVE',page:2,limit:3}]);
  assert.deepEqual((await http('get','/manage/'+membershipId,admin).expect(200)).body,{data:profile});
  await http('get','/manage/'+other,manager).expect(404);
  await http('patch','/manage/'+membershipId,manager).send({status:'INACTIVE'}).expect(404);
  assert.deepEqual((await http('get','/me',admin).expect(200)).body,{data:null});
});
