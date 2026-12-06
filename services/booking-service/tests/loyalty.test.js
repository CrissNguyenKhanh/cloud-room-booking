import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';

const customer = randomUUID(), memberId = randomUUID(), other = randomUUID();
const config = { serviceName:'booking-service', nodeEnv:'test', jwtSecret:randomUUID(), jwtIssuer:'loyalty-test', jwtAudience:'loyalty-test' };
const summary = {
  balance:'9007199254740993', total_earned:'9007199254740993',
  transactions:[], policy:{version:'ROOM_MOCK_V1',earn_rate_vnd:10000,effective_at:'2026-12-05T17:00:00Z'},
  meta:{page:2,limit:1,total:'1'},
};
function fixture() {
  const calls = [];
  const app = createApp({ pool:{}, config, loyaltyRepository:{ async summary(scope, page) {
    calls.push([scope,page]);
    return scope.userId === customer || scope.membershipId === memberId ? summary : null;
  } } });
  const http = (method, tail, sub, role = 'USER', expiresIn = '2m') => {
    const httpRequest = request(app)[method]('/api/v1/membership' + tail);
    if (!sub) return httpRequest;
    const token = jwt.sign({role,status:'ACTIVE'},config.jwtSecret,{subject:sub,issuer:config.jwtIssuer,audience:config.jwtAudience,expiresIn});
    return httpRequest.set('Authorization','Bearer ' + token);
  };
  return { calls, http };
}

test('Loyalty own response preserves exact totals and uses subject rather than membership ID', async () => {
  const { calls,http } = fixture();
  const reply = await http('get','/me/loyalty?page=2&limit=1',customer).expect(200).expect('Cache-Control','no-store');
  assert.deepEqual(reply.body,{data:summary});
  assert.deepEqual(calls[0],[{userId:customer},{page:2,limit:1}]);
  assert.deepEqual((await http('get','/me/loyalty',other,'CUSTOMER').expect(200)).body,{data:null});
  assert.deepEqual((await http('get','/me/loyalty',other,'ADMIN').expect(200)).body,{data:null});
  await http('get','/me/loyalty?user_id=' + customer,other).expect(400);
  await http('get','/me/loyalty?limit=51',customer).expect(400);
  await http('get','/me/loyalty?page=0',customer).expect(400);
  assert.equal(calls.length,3);
});

test('Loyalty management is read-only with the existing Membership role boundary', async () => {
  const { calls,http } = fixture();
  const path = '/manage/' + memberId + '/loyalty';
  await http('get',path).expect(401).expect('Cache-Control','no-store');
  await http('get',path,other,'ADMIN',-1).expect(401);
  await http('get',path,'not-a-uuid','ADMIN').expect(401);
  for (const role of ['USER','CUSTOMER','RECEPTIONIST','HOUSEKEEPING','SUPPORT']) {
    await http('get',path,other,role).expect(403);
  }
  await http('post',path,other,'ADMIN').send({points_delta:999}).expect(404);
  assert.deepEqual(calls,[]);
  const manager = await http('get',path,other,'MANAGER').set('X-Request-Id','loyalty-read').expect(200);
  assert.deepEqual(manager.body,{data:summary});
  assert.equal(manager.headers['x-request-id'],'loyalty-read');
  assert.deepEqual(calls[0],[{membershipId:memberId},{page:1,limit:20}]);
  await http('get',path,other,'ADMIN').expect(200);
  await http('get','/manage/' + other + '/loyalty',other,'ADMIN').expect(404);
});
