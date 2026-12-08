import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { BookingRepository } from '../src/repositories/booking-repository.js';

const config = {
  nodeEnv: 'test', frontendOrigin: 'http://localhost:5173', serviceName: 'booking-service',
  jwtSecret: 'test-secret-that-is-at-least-thirty-two-characters', jwtIssuer: 'test-issuer', jwtAudience: 'test-audience',
  identityServiceUrl: 'http://identity', notificationServiceUrl: 'http://notification', internalServiceKey: 'test-service-key-long-enough',
  identityTimeoutMs: 100, notificationTimeoutMs: 100, outboxMaxAttempts: 3, outboxBatchSize: 10
};

function fixture() {
  const calls = { search: [] };
  const repository = {
    searchRooms: async (filters) => { calls.search.push(filters); return { rooms: [], total: 0 }; },
    listAmenities: async () => ['Bữa sáng', 'Smart TV', 'Wi-Fi tốc độ cao']
  };
  const app = createApp({
    pool: { query: async () => ({ rows: [{ ok: 1 }] }) }, config, repository,
    identityClient: { assertActive: async () => ({ status: 'ACTIVE' }) },
    dispatcher: { dispatchById: async () => {}, retryBatch: async () => [] }
  });
  return { app, calls };
}

test('search nhận amenities dạng danh sách phân tách bằng dấu phẩy', async () => {
  const { app, calls } = fixture();
  const response = await request(app).get('/api/v1/rooms/search').query({ amenities: 'Bữa sáng, Smart TV' });
  assert.equal(response.status, 200);
  assert.deepEqual(calls.search[0].amenities, ['Bữa sáng', 'Smart TV']);
});

test('search nhận amenities lặp lại, loại trùng và khoảng trắng', async () => {
  const { app, calls } = fixture();
  const response = await request(app).get('/api/v1/rooms/search?amenities=Smart%20TV&amenities=%20Smart%20TV%20&amenities=Bồn%20tắm');
  assert.equal(response.status, 200);
  assert.deepEqual(calls.search[0].amenities, ['Smart TV', 'Bồn tắm']);
});

test('search không có amenities thì không áp dụng bộ lọc', async () => {
  const { app, calls } = fixture();
  await request(app).get('/api/v1/rooms/search?amenities=');
  await request(app).get('/api/v1/rooms/search');
  assert.equal(calls.search[0].amenities, undefined);
  assert.equal(calls.search[1].amenities, undefined);
});

test('search từ chối quá 10 tiện nghi', async () => {
  const { app } = fixture();
  const list = Array.from({ length: 11 }, (_, i) => `Tiện nghi ${i}`).join(',');
  const response = await request(app).get('/api/v1/rooms/search').query({ amenities: list });
  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'VALIDATION_ERROR');
});

test('GET /rooms/amenities trả danh sách và không bị route /rooms/:id bắt nhầm', async () => {
  const { app } = fixture();
  const response = await request(app).get('/api/v1/rooms/amenities');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data, ['Bữa sáng', 'Smart TV', 'Wi-Fi tốc độ cao']);
});

test('repository lọc bằng jsonb containment và truyền null khi không lọc', async () => {
  const queries = [];
  const repository = new BookingRepository({ query: async (sql, params) => { queries.push({ sql, params }); return { rows: [] }; } });
  const base = { page: 1, limit: 12 };
  await repository.searchRooms({ ...base, amenities: ['Bữa sáng', 'Smart TV'] });
  await repository.searchRooms({ ...base });
  assert.match(queries[0].sql, /r\.equipment @> \$9::jsonb/);
  assert.equal(queries[0].params[8], JSON.stringify(['Bữa sáng', 'Smart TV']));
  assert.equal(queries[1].params[8], null);
});
