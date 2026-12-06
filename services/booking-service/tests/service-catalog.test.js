import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';

const service = {
  id: '6e1ffcda-aa3a-47b4-8611-c794b340dc32', name: 'Dịch vụ mẫu', image_url: null,
  description: 'Dịch vụ mẫu chỉ đọc', price_amount: 0, currency: 'VND', availability_status: 'UNAVAILABLE'
};
const config = {
  nodeEnv: 'test', serviceName: 'booking-service', frontendOrigin: 'http://localhost:5173',
  catalogImageHosts: ['assets.example.com']
};
const appFor = (pool) => createApp({ pool, config, mediaStorage: {} });

test('catalog GET uses the public projection, preserves zero and sorts by name and id in SQL', async () => {
  const result = await request(appFor({ query: async (sql) => {
    assert.match(sql, /FROM booking\.hotel_services\s+ORDER BY name ASC, id ASC/);
    return { rows: [service, { ...service, id: '6e1ffcda-aa3a-47b4-8611-c794b340dc33',
      availability_status: 'AVAILABLE', image_url: 'https://assets.example.com/catalog.webp', internal: 'private' }] };
  } })).get('/api/v1/services').set('X-Request-Id', 'h12-public').expect(200);
  assert.equal(result.headers['x-request-id'], 'h12-public');
  assert.deepEqual(result.body, { data: [service, { ...service, id: '6e1ffcda-aa3a-47b4-8611-c794b340dc33',
    availability_status: 'AVAILABLE', image_url: 'https://assets.example.com/catalog.webp' }] });
});

test('catalog returns an empty array and exposes no mutation or detail route', async () => {
  let calls = 0;
  const app = appFor({ query: async () => { calls += 1; return { rows: [] }; } });
  await request(app).get('/api/v1/services').expect(200, { data: [] });
  await request(app).get('/api/v1/services').set('Authorization', 'Bearer fixture-token').expect(200, { data: [] });
  await request(app).post('/api/v1/services').send(service).expect(404);
  await request(app).patch('/api/v1/services').send(service).expect(404);
  await request(app).delete('/api/v1/services').expect(404);
  await request(app).get(`/api/v1/services/${service.id}`).expect(404);
  assert.equal(calls, 2);
});

test('catalog driver errors use the safe shared error envelope and request ID', async () => {
  const app = appFor({ query: async () => { throw Object.assign(new Error('redacted DSN'), { code: '42P01' }); } });
  const response = await request(app).get('/api/v1/services').set('X-Request-Id', 'h12-failed').expect(500);
  assert.equal(response.headers['x-request-id'], 'h12-failed');
  assert.deepEqual(response.body, { error: { code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ nội bộ' },
    request_id: 'h12-failed' });
});

test('catalog keeps unapproved and signed image URLs out of its public DTO', async () => {
  const URLs = [
    'https://other.example.com/catalog.webp',
    'https://assets.example.com/catalog.webp?signature=fixture',
    'https://demo:fixture@assets.example.com/catalog.webp'
  ];
  const app = appFor({ query: async () => ({ rows: URLs.map((image_url) => ({ ...service, image_url })) }) });
  const response = await request(app).get('/api/v1/services').expect(200);
  assert.deepEqual(response.body.data, URLs.map(() => service));
});
