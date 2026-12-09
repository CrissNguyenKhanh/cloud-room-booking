import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { LoyaltyRepository } from '../src/modules/commerce/loyalty-repository.js';
import { membershipTier } from '../src/modules/commerce/tier-policy.js';

test('tier boundaries, progress, catalogue and exact integers', () => {
  for (const [amount,current,next,remaining,progress] of [
    ['0','STANDARD','SILVER','100',0], ['99','STANDARD','SILVER','1',9900],
    ['100','SILVER','GOLD','200',0], ['299','SILVER','GOLD','1',9950],
    ['300','GOLD','PLATINUM','300',0], ['599','GOLD','PLATINUM','1',9966],
    ['600','PLATINUM',null,'0',10000], ['9007199254740993','PLATINUM',null,'0',10000],
  ]) {
    const result = membershipTier(amount,'ACTIVE');
    assert.equal(result.qualifying_points,amount);
    assert.equal(result.current_tier,current);
    assert.equal(result.next_tier,next);
    assert.equal(result.remaining_points,remaining);
    assert.equal(result.progress_bps,progress);
    assert.equal(result.membership_eligible,true);
    if (!next) assert.equal(result.next_threshold,null);
  }
  const platinum = membershipTier('600','INACTIVE');
  assert.equal(platinum.membership_eligible,false);
  assert.equal(platinum.policy_version,'TIER_INTERNAL_V1');
  assert.deepEqual(platinum.catalog.map(({code,threshold}) => [code,threshold]),
    [['STANDARD','0'],['SILVER','100'],['GOLD','300'],['PLATINUM','600']]);
  assert.deepEqual(new Set(platinum.benefits.map(({status}) => status)),new Set(['AVAILABLE','PLANNED','DEPENDENCY']));
  assert.ok(platinum.benefits.filter(({status})=>status==='DEPENDENCY').every(({dependency})=>dependency));
});

test('Loyalty reads one snapshot and keeps its existing shape unless tier is requested', async () => {
  const seen = [];
  const base = {balance:'680',total_earned:'900',policy:{},transactions:[],meta:{page:1,limit:20,total:'0'}};
  const repo = new LoyaltyRepository({async query(sql,params) {
    seen.push({sql,params});
    return {rows:[{...base,membership_status:'INACTIVE',qualifying_points:'599'}]};
  }});
  const member = randomUUID();
  assert.deepEqual(await repo.summary({membershipId:member},{page:1,limit:20}),base);
  const result = await repo.summary({membershipId:member},{page:1,limit:20,include_tier:'true'});
  assert.equal(result.tier.current_tier,'GOLD');
  assert.equal(result.tier.qualifying_points,'599');
  assert.equal(result.tier.membership_eligible,false);
  assert.equal(result.balance,'680');
  assert.equal(result.total_earned,'900');
  assert.equal(seen.length,2);
  assert.deepEqual(seen[1].params,[null,member,1,20,0]);
  assert.match(seen[1].sql,/^\s*SELECT/);
});

test('tier opt-in reuses role and ownership checks, rejects malformed scope and stays private', async () => {
  const own = randomUUID(), staff = randomUUID(), member = randomUUID();
  const config = {serviceName:'booking-service',nodeEnv:'test',jwtSecret:randomUUID(),jwtIssuer:'tier',jwtAudience:'tier'};
  const seen = [];
  const application = createApp({pool:{},config,loyaltyRepository:{async summary(scope,query) {
    seen.push([scope,query]);
    return scope.userId === own || scope.membershipId === member ? {tier:membershipTier('100','ACTIVE')} : null;
  }}});
  const base = '/api/v1/membership';
  const get = (tail,subject,role='USER') => request(application).get(base+tail)
    .set('Authorization','Bearer '+jwt.sign({role,status:'ACTIVE'},config.jwtSecret,{subject,issuer:'tier',audience:'tier',expiresIn:'2m'}));
  const path = '/me/loyalty?include_tier=true', staffPath = '/manage/'+member+'/loyalty?include_tier=true';
  await request(application).get(base+path).expect(401);
  await get('/me/loyalty?include_tier=false',own).expect(400);
  await get('/me/loyalty?include_tier=true&user_id='+staff,own).expect(400);
  for (const role of ['USER','CUSTOMER','RECEPTIONIST','HOUSEKEEPING','SUPPORT']) await get(staffPath,own,role).expect(403);
  assert.equal(seen.length,0);
  const read = await get(path,own).set('X-Request-Id','tier-test').expect('Cache-Control','no-store').expect(200);
  assert.equal(read.headers['x-request-id'],'tier-test');
  assert.equal(read.body.data.tier.current_tier,'SILVER');
  await get(path,own,'CUSTOMER').expect(200);
  assert.deepEqual((await get(path,staff).expect(200)).body,{data:null});
  await get(staffPath,staff,'MANAGER').expect(200);
  await get(staffPath,staff,'ADMIN').expect(200);
  await get('/manage/'+own+'/loyalty?include_tier=true',staff,'ADMIN').expect(404);
  await request(application).post(base+'/me/loyalty').send({current_tier:'PLATINUM'}).expect(404);
  assert.deepEqual(seen[0],[{userId:own},{page:1,limit:20,include_tier:'true'}]);
});
