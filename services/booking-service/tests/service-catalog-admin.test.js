import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { ServiceCatalogAdminRepository } from '../src/modules/commerce/service-catalog-admin-repository.js';

const id = '11111111-1111-4111-8111-111111111111';
const bookingId = '22222222-2222-4222-8222-222222222222';
const actor = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const orderId = '33333333-3333-4333-8333-333333333333';
const path = '/api/v1/services/admin';
const now = '2026-12-06T10:00:00.000Z';
const input = { name: 'Trà sáng', description: 'Trà nóng', price_amount: 0, currency: 'VND' };
const config = { nodeEnv: 'test', serviceName: 'booking-service', frontendOrigin: 'http://127.0.0.1:5173',
  jwtSecret: randomBytes(32).toString('hex'), jwtIssuer: 'catalog-admin-tests',
  jwtAudience: 'catalog-audience', catalogImageHosts: ['media.example.test'] };
function auth(req, role = 'MANAGER', subject = actor) {
  const token = jwt.sign({ role, status: 'ACTIVE' }, config.jwtSecret, {
    subject, issuer: config.jwtIssuer, audience: config.jwtAudience, expiresIn: '1m'
  });
  return req.set('Authorization', `Bearer ${token}`).set('X-Request-Id', 'catalog-005-check');
}

function fixture() {
  const rows = new Map();
  const orders = new Map();
  rows.set(id, { id, ...input, image_url: null, availability_status: 'AVAILABLE',
    version: 0, updated_at: null, updated_by: null });
  const serviceCatalogAdminRepository = {
    async list({ status, q, page, limit }) {
      const items = [...rows.values()];
      const available = items.filter((item) => item.availability_status === 'AVAILABLE').length;
      const filtered = items.filter((item) => (!status || item.availability_status === status) &&
        (!q || item.name.toLowerCase().includes(q.toLowerCase())));
      return { data: filtered.slice((page - 1) * limit, page * limit),
        meta: { page, limit, total: filtered.length, summary: { total: items.length, available, unavailable: items.length - available } } };
    },
    async create(payload, editor) {
      const item = { image_url: null, availability_status: 'UNAVAILABLE', ...payload, id: randomUUID(),
        version: 0, updated_by: editor, updated_at: now };
      rows.set(item.id, item);
      return item;
    },
    async update(requested, { expected_version, ...edit }, editor) {
      const item = rows.get(requested);
      if (!item || item.version !== expected_version) return null;
      const next = { ...item, ...edit, version: item.version + 1, updated_by: editor, updated_at: now };
      rows.set(requested, next);
      return next;
    },
    async exists(requested) { return rows.has(requested); }
  };
  const serviceCatalogRepository = { list: async () => [...rows.values()] };
  const repository = { transaction: async (work) => work({}) };
  const serviceOrderRepository = {
    findByKey: async (_db, _owner, key) => orders.get(key),
    lockOwnedBooking: async (_db, booking, owner) => booking === bookingId && owner === actor ? { status: 'CONFIRMED' } : null,
    lockService: async (_db, service) => rows.has(service) ? { status: rows.get(service).availability_status } : null,
    insert: async (_db, _owner, key, data) => {
      const service = rows.get(data.service_id);
      const row = { ...data, id: orders.size ? randomUUID() : orderId, service_name: service.name,
        unit_price: service.price_amount, total_amount: data.quantity * service.price_amount, status: 'PLACED',
        currency: 'VND', created_at: now };
      orders.set(key, row);
      return row;
    },
    findOwned: async (order, owner) => owner === actor ? [...orders.values()].find((item) => item.id === order) : null
  };
  const serviceOrderManagementRepository = {
    listStaff: async () => ({ data: [], meta: { page: 1, limit: 20, total: 0 } })
  };
  const app = createApp({ pool: {}, config, repository, serviceCatalogAdminRepository, serviceCatalogRepository,
    serviceOrderRepository, serviceOrderManagementRepository });
  return { app, rows };
}

test('catalog roles are narrower than staff order management', async () => {
  const { app } = fixture();
  await request(app).get(path).expect(401);
  await auth(request(app).get(path), 'ADMIN', 'bad-subject').expect(401);
  for (const role of ['CUSTOMER', 'USER', 'RECEPTIONIST', 'HOUSEKEEPING', 'SUPPORT']) {
    await auth(request(app).get(path), role).expect(403);
    await auth(request(app).post(path), role).send(input).expect(403);
    await auth(request(app).patch(path + '/' + id), role).send({ expected_version: 0, price_amount: 123 }).expect(403);
  }
  await auth(request(app).get('/api/v1/services/orders/manage'), 'RECEPTIONIST').expect(200);
  for (const role of ['MANAGER', 'ADMIN']) {
    await auth(request(app).get(path), role).expect(200).expect('Cache-Control', 'no-store');
    await auth(request(app).post(path), role).send(input).expect(201);
  }
  await auth(request(app).delete(path + '/' + id)).expect(404);
});

test('list separates filtered total from catalog-wide counts, rejects unknown query fields', async () => {
  const { app } = fixture();
  await auth(request(app).post(path)).send({ ...input, name: 'Massage' }).expect(201);
  const result = await auth(request(app).get(path)).query({ q: 'TRÀ', status: 'AVAILABLE', page: 2, limit: 1 }).expect(200);
  assert.deepEqual(result.body, { data: [], meta: { page: 2, limit: 1, total: 1,
    summary: { total: 2, available: 1, unavailable: 1 } } });
  await auth(request(app).get(path)).query({ limit: 51 }).expect(400);
  await auth(request(app).get(path)).query({ updated_by: actor }).expect(400);
});

test('create checks constraints and records the actor while allowing VND zero and int32 maximum', async () => {
  const { app } = fixture();
  for (const data of [{ name: ' ' }, { name: 'x'.repeat(121) }, { description: 'x'.repeat(1001) },
    { currency: 'USD' }, { price_amount: -1 }, { price_amount: 1.5 }, { price_amount: '0' },
    { price_amount: 2147483648 }, { updated_by: actor }, { availability_status: 'PAUSED' }]) {
    await auth(request(app).post(path)).send({ ...input, ...data }).expect(400);
  }
  for (const price_amount of [0, 2147483647]) {
    const { body } = await auth(request(app).post(path), 'ADMIN').send({ ...input, price_amount }).expect(201);
    assert.equal(body.data.price_amount, price_amount);
    assert.equal(body.data.availability_status, 'UNAVAILABLE');
    assert.equal(body.data.updated_by, actor);
    assert.equal(body.data.updated_at, now);
    assert.equal(body.data.version, 0);
  }
});

test('image policy rejects unsafe writes and suppresses unsafe legacy output for both projections', async () => {
  const { app, rows } = fixture();
  for (const image_url of ['http://media.example.test/a', 'https://other.example.test/a',
    'https://user:pass@media.example.test/a', 'https://media.example.test/a?signature=example',
    'https://media.example.test/a#', 'https://media.example.test:8443/a', 'https://media.example.test/\na']) {
    const result = await auth(request(app).post(path)).send({ ...input, image_url }).expect(400);
    assert.equal(result.body.error.code, 'INVALID_SERVICE_IMAGE');
    assert.equal(result.body.request_id, 'catalog-005-check');
  }
  rows.get(id).image_url = 'https://media.example.test/old?signature=example';
  assert.equal((await auth(request(app).get(path))).body.data[0].image_url, null);
  assert.equal((await request(app).get('/api/v1/services')).body.data[0].image_url, null);
  await auth(request(app).patch(path + '/' + id)).send({ expected_version: 0, image_url: 'https://media.example.test/a' }).expect(200);
  assert.equal((await request(app).get('/api/v1/services')).body.data[0].image_url, 'https://media.example.test/a');
  await auth(request(app).patch(path + '/' + id)).send({ expected_version: 1, image_url: null }).expect(200);
  assert.equal((await request(app).get('/api/v1/services')).body.data[0].image_url, null);
});

test('two edits using the same revision produce a winner and a conflict; missing ID is distinct', async () => {
  const { app } = fixture();
  const outcomes = await Promise.all([200, 300].map((price_amount) =>
    auth(request(app).patch(path + '/' + id)).send({ expected_version: 0, price_amount })));
  assert.deepEqual(outcomes.map((item) => item.status).sort(), [200, 409]);
  assert.equal(outcomes.find((item) => item.status === 200).body.data.version, 1);
  assert.equal(outcomes.find((item) => item.status === 409).body.error.code, 'SERVICE_VERSION_CONFLICT');
  await auth(request(app).patch(path + '/' + randomUUID())).send({ expected_version: 0, name: 'Mới' }).expect(404);
  await auth(request(app).patch(path + '/' + id)).send({ expected_version: 1, version: 9, price_amount: 0 }).expect(400);
  await auth(request(app).patch(path + '/' + id)).send({ expected_version: 1 }).expect(400);
});

test('public catalog reflects edits, new orders use new price, unavailable blocks only new orders', async () => {
  const { app } = fixture();
  const order = (key) => auth(request(app).post('/api/v1/services/orders'), 'CUSTOMER').set('Idempotency-Key', key)
    .send({ booking_id: bookingId, service_id: id, quantity: 2 });
  const old = (await order('order-old-005').expect(201)).body.data;
  await auth(request(app).patch(path + '/' + id)).send({ expected_version: 0, price_amount: 150000, name: 'Tên giá mới' }).expect(200);
  const publicResult = (await request(app).get('/api/v1/services').expect(200)).body.data[0];
  assert.equal(publicResult.name, 'Tên giá mới');
  assert.equal(publicResult.price_amount, 150000);
  assert.equal(publicResult.updated_by, undefined);
  const newer = (await order('order-new-005').expect(201)).body.data;
  assert.equal(newer.total_amount, 300000);
  await auth(request(app).patch(path + '/' + id)).send({ expected_version: 1, availability_status: 'UNAVAILABLE' }).expect(200);
  await order('order-blocked-005').expect(409);
  await order('order-old-005').expect(200, { data: old });
  await auth(request(app).get('/api/v1/services/orders/' + old.id), 'USER').expect(200, { data: old });
});

test('repository scopes update to catalog with parameterized compare-and-set', async () => {
  const seen = [];
  const db = { query: async (sql, values) => { seen.push([sql, values]); return { rows: [] }; } };
  await new ServiceCatalogAdminRepository(db).update(id, { expected_version: 4, price_amount: 0, image_url: null }, actor);
  assert.match(seen[0][0], /UPDATE booking\.hotel_services/);
  assert.match(seen[0][0], /WHERE id = \$1 AND version = \$2/);
  assert.match(seen[0][0], /version = version \+ 1, updated_at = clock_timestamp\(\), updated_by = \$9/);
  assert.deepEqual(seen[0][1], [id, 4, undefined, undefined, 0, undefined, true, null, actor]);
});
