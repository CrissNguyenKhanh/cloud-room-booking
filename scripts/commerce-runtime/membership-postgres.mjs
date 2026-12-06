import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../services/booking-service/src/app.js';
import { ApiError } from '../../services/booking-service/src/utils/errors.js';
import { runCase } from './support.mjs';

export async function verifyMembership({ pool, request, token, config, staff }) {
  const owner = randomUUID();
  const other = randomUUID();
  const absent = randomUUID();
  const accounts = new Map([[owner, 'USER'], [other, 'CUSTOMER'], [absent, 'USER']]);
  const activeChecks = [];
  const identityClient = { async assertActive(id, requestId) {
    activeChecks.push([id, requestId]);
    const role = accounts.get(id);
    if (role instanceof Error) throw role;
    return { id, role, status:'ACTIVE' };
  } };
  const app = createApp({ pool, config, identityClient });
  const api = (method,path,auth) => {
    const connection = request(app)[method](`/api/v1/membership${path}`);
    return auth ? connection.set('Authorization','Bearer ' + auth) : connection;
  };
  const get = (id, role = 'USER') => api('get','/me',token(id,role)).expect(200);
  const enroll = (id, role = 'USER') => api('post','/me/enrollment',token(id,role)).send({});
  const update = (id,status,expected_version,role = 'USER') =>
    api('patch','/me/status',token(id,role)).send({ status, expected_version });
  const items = () => pool.query('SELECT xmin::text, * FROM booking.memberships ORDER BY id').then(({rows}) => rows);
  let registered, separate;

  await runCase(['007/TC-02'], 'concurrent explicit enrollment arbitrates through PostgreSQL and preserves one member code', async () => {
    const wave = await Promise.all(Array.from({length:8}, () => enroll(owner)));
    assert.deepEqual(wave.map((reply) => reply.status).sort(),[200,200,200,200,200,200,200,201]);
    registered = wave.find((reply) => reply.status === 201).body.data;
    assert.match(registered.membership_code,/^CS-[0-9A-F]{32}$/);
    for (const reply of wave) assert.deepEqual(reply.body.data,registered);
    const same = await enroll(owner).expect(200);
    assert.deepEqual(same.body.data,registered);
    separate = (await enroll(other,'CUSTOMER').expect(201)).body.data;
    assert.notEqual(separate.membership_code,registered.membership_code);
    assert.equal((await items()).length,2);
    assert.equal((await pool.query('SELECT count(*)::int AS total FROM booking.memberships WHERE user_id=$1',[owner])).rows[0].total,1);
  });

  await runCase(['007/TC-01'], 'owner and absence reads are private and preserve all rows and row versions', async () => {
    const before = await items(), identityChecks = activeChecks.length;
    for (let i=0; i<2; i+=1) assert.deepEqual((await get(absent)).body,{data:null});
    assert.deepEqual((await get(owner)).body,{data:registered});
    assert.deepEqual((await get(other,'CUSTOMER')).body,{data:separate});
    assert.deepEqual((await get(staff,'ADMIN')).body,{data:null});
    assert.equal(activeChecks.length,identityChecks);
    assert.deepEqual(await items(),before);
  });

  await runCase(['007/TC-03'], 'JWT, role, input and live Identity refusals leave Membership rows unchanged', async () => {
    const before = await items(), first = activeChecks.length;
    await api('get','/me').expect(401).expect('Cache-Control','no-store');
    await api('get','/me','invalid.jwt').expect(401);
    await api('get','/me',token(absent,'USER',-1)).expect(401);
    await api('get','/me',token('invalid-uuid')).expect(401);
    for (const role of ['MANAGER','RECEPTIONIST','HOUSEKEEPING','SUPPORT']) await api('get','/me',token(staff,role)).expect(403);
    await enroll(staff,'ADMIN').expect(403);
    await api('post','/me/enrollment',token(absent)).send({user_id:owner,role:'ADMIN',membership_code:'INJECTED'}).expect(400);
    await api('patch','/me/status',token(owner)).send({status:'INACTIVE',expected_version:0,points:100}).expect(400);
    assert.equal(activeChecks.length,first);
    accounts.set(absent,'MANAGER');
    const denied = await enroll(absent).set('X-Request-Id','ci-membership-live').expect(403);
    assert.equal(denied.headers['x-request-id'],'ci-membership-live');
    assert.equal(denied.body.request_id,'ci-membership-live');
    assert.deepEqual(activeChecks.at(-1),[absent,'ci-membership-live']);
    accounts.set(absent,new ApiError(403,'ACCOUNT_LOCKED','Locked fixture'));
    await enroll(absent).expect(403);
    accounts.set(absent,new Error('Unavailable fixture'));
    await enroll(absent).expect(503);
    assert.deepEqual(await items(),before);
  });

  await runCase(['007/TC-04'], 'concurrent status CAS preserves original code and rejects stale writes', async () => {
    const pair = await Promise.all([update(owner,'INACTIVE',0),update(owner,'INACTIVE',0)]);
    assert.deepEqual(pair.map((reply) => reply.status).sort(),[200,409]);
    const paused = pair.find((reply) => reply.status === 200).body.data;
    assert.equal(paused.status,'INACTIVE');
    assert.equal(paused.version,1);
    assert.equal(paused.membership_code,registered.membership_code);
    assert.equal(paused.joined_at,registered.joined_at);
    assert.deepEqual((await enroll(owner).expect(200)).body.data,paused);
    await update(owner,'ACTIVE',0).expect(409);
    await update(owner,'INACTIVE',1).expect(409);
    await api('patch','/me/status',token(owner)).send({status:'DELETED',expected_version:1}).expect(400);
    const resumed = (await update(owner,'ACTIVE',1).expect(200)).body.data;
    assert.equal(resumed.version,2);
    assert.equal(resumed.status,'ACTIVE');
    assert.equal(resumed.membership_code,registered.membership_code);
    assert.equal(resumed.joined_at,registered.joined_at);
    await update(other,'INACTIVE',0,'CUSTOMER').expect(200);
  });

  await runCase(['007/TC-05'], 'manager and administrator staff lookup is scoped, paginated, and read-only', async () => {
    const before = await items();
    for (const role of ['USER','CUSTOMER','RECEPTIONIST','HOUSEKEEPING','SUPPORT']) await api('get','/manage',token(owner,role)).expect(403);
    const manager = token(staff,'MANAGER'), admin = token(staff,'ADMIN');
    const list = async (query, auth = manager) => (await api('get','/manage' + query, auth)
      .expect('Cache-Control','no-store').expect(200)).body;
    const first = await list('?limit=1');
    const second = await list('?limit=1&page=2');
    assert.equal(first.meta.total,2);
    assert.equal(second.meta.total,2);
    assert.notEqual(first.data[0].id,second.data[0].id);
    assert.deepEqual((await list('?q=' + registered.membership_code.toLowerCase() + '&status=ACTIVE')).data.map((row) => row.id),[registered.id]);
    assert.deepEqual((await list('?status=INACTIVE',admin)).data.map((row) => row.id),[separate.id]);
    await api('get','/manage?q=%25',manager).expect(400);
    await api('get','/manage?page=0',manager).expect(400);
    const detail = await api('get','/manage/' + registered.id,manager).expect(200);
    assert.deepEqual(Object.keys(detail.body.data).sort(),['id','joined_at','membership_code','status','updated_at','version']);
    await api('get','/manage/' + randomUUID(),admin).expect(404);
    await api('patch','/manage/' + registered.id,manager).send({status:'INACTIVE'}).expect(404);
    assert.deepEqual(await items(),before);
  });
}
