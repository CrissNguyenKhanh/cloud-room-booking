import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { OperationsService } from '../src/services/operations-service.js';
import { OperationsRepository } from '../src/repositories/operations-repository.js';

const config = { nodeEnv: 'test', frontendOrigin: 'http://localhost:5173', serviceName: 'booking-service',
  jwtSecret: 'test-secret-that-is-at-least-thirty-two-characters', jwtIssuer: 'test-issuer', jwtAudience: 'test-audience',
  identityServiceUrl: 'http://identity', notificationServiceUrl: 'http://notification', internalServiceKey: 'test-service-key-long-enough',
  identityTimeoutMs: 100, notificationTimeoutMs: 100, outboxMaxAttempts: 3, outboxBatchSize: 10 };
const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const taskId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const token = (role = 'HOUSEKEEPING') => jwt.sign({ role, status: 'ACTIVE' }, config.jwtSecret,
  { subject: userId, issuer: config.jwtIssuer, audience: config.jwtAudience, expiresIn: '1h' });
const dispatcher = { dispatchById: async () => {}, retryBatch: async () => [] };

function appFor(pool = { query: async () => ({ rows: [] }) }) {
  return createApp({ pool, config, identityClient: { assertActive: async () => ({ status: 'ACTIVE' }) }, dispatcher });
}

test('operations routes enforce authentication and allowed roles using the shared error envelope', async () => {
  const app = appFor();
  const noAuth = await request(app).get('/api/v1/operations/reception/overview');
  assert.equal(noAuth.status, 401); assert.equal(noAuth.body.error.code, 'AUTH_REQUIRED'); assert.ok(noAuth.body.request_id);
  const forbidden = await request(app).get('/api/v1/operations/reception/overview').set('Authorization', `Bearer ${token('USER')}`);
  assert.equal(forbidden.status, 403); assert.equal(forbidden.body.error.code, 'FORBIDDEN');
});

test('reception overview and task listing validate queries and expose operational data only', async () => {
  const calls = [];
  const pool = { query: async (sql, values) => {
    calls.push({ sql, values });
    if (sql.includes('arrivals_count')) return { rows: [{ arrivals_count: 0, departures_count: 0, pending_count: 0, in_house_count: 2 }] };
    return { rows: [] };
  } };
  const app = appFor(pool);
  const overview = await request(app).get('/api/v1/operations/reception/overview').set('Authorization', `Bearer ${token('MANAGER')}`);
  assert.equal(overview.status, 200); assert.equal(overview.body.data.inHouseCount, 2);
  const badQuery = await request(app).get('/api/v1/operations/housekeeping/tasks?status=WRONG').set('Authorization', `Bearer ${token()}`);
  assert.equal(badQuery.status, 400); assert.equal(badQuery.body.error.code, 'VALIDATION_ERROR');
  const tasks = await request(app).get('/api/v1/operations/housekeeping/tasks?mine=true').set('Authorization', `Bearer ${token()}`);
  assert.equal(tasks.status, 200); assert.deepEqual(tasks.body.data, []);
  assert.ok(calls.some(({ sql }) => sql.includes('t.assigned_to')));
  assert.ok(calls.every(({ sql }) => !sql.includes('total_price') && !sql.includes('user_id')));
});

test('housekeeping status endpoint validates body and task id', async () => {
  const pool = { query: async () => ({ rows: [] }), connect: async () => ({
    query: async () => ({ rows: [] }), release() {},
  }) };
  const app = appFor(pool);
  const invalid = await request(app).patch(`/api/v1/operations/housekeeping/tasks/${taskId}/status`)
    .set('Authorization', `Bearer ${token()}`).send({ status: 'COMPLETED' });
  assert.equal(invalid.status, 404); assert.equal(invalid.body.error.code, 'NOT_FOUND');
  const malformed = await request(app).patch('/api/v1/operations/housekeeping/tasks/nope/status')
    .set('Authorization', `Bearer ${token()}`).send({ status: 'IN_PROGRESS' });
  assert.equal(malformed.status, 400); assert.equal(malformed.body.error.code, 'VALIDATION_ERROR');
});

test('service maps repository ownership and transition outcomes to API errors', async () => {
  const service = new OperationsService({
    updateHousekeepingTaskStatus: async () => ({ outcome: 'FORBIDDEN' }),
  });
  await assert.rejects(() => service.updateHousekeepingTaskStatus(taskId, 'IN_PROGRESS', { id: userId }), { status: 403, code: 'FORBIDDEN' });
});

test('repository claims an unassigned task and commits its room status in one transaction', async () => {
  const statements = [];
  const client = { query: async (sql, values = []) => {
    statements.push({ sql, values });
    if (sql.includes('SELECT id, room_id, assigned_to, status')) return { rows: [{ id: taskId, room_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', assigned_to: null, status: 'PENDING' }] };
    if (sql.includes('UPDATE booking.housekeeping_tasks')) return { rows: [{ id: taskId, status: 'IN_PROGRESS', assigned_to: userId }] };
    return { rows: [] };
  }, release() {} };
  const repository = new OperationsRepository({ connect: async () => client });
  const result = await repository.updateHousekeepingTaskStatus(taskId, 'IN_PROGRESS', { id: userId, role: 'HOUSEKEEPING' });
  assert.equal(result.outcome, 'OK'); assert.equal(result.task.assigned_to, userId);
  assert.equal(statements[0].sql, 'BEGIN'); assert.equal(statements.at(-1).sql, 'COMMIT');
  const roomStatus = statements.find(({ sql }) => sql.includes('INSERT INTO booking.room_operation_statuses'));
  assert.equal(roomStatus.values[1], 'CLEANING');
});

test('cancelling the last in-progress task marks the room DIRTY in the same transaction', async () => {
  const statements = [];
  const client = { query: async (sql, values = []) => {
    statements.push({ sql, values });
    if (sql.includes('SELECT id, room_id, assigned_to, status')) return { rows: [{ id: taskId, room_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', assigned_to: userId, status: 'IN_PROGRESS' }] };
    if (sql.includes('UPDATE booking.housekeeping_tasks')) return { rows: [{ id: taskId, status: 'CANCELLED' }] };
    if (sql.includes('SELECT EXISTS')) return { rows: [{ has_active_task: false }] };
    return { rows: [] };
  }, release() {} };
  const repository = new OperationsRepository({ connect: async () => client });
  const result = await repository.updateHousekeepingTaskStatus(taskId, 'CANCELLED', { id: userId, role: 'HOUSEKEEPING' });
  assert.equal(result.outcome, 'OK');
  const roomStatus = statements.find(({ sql }) => sql.includes('INSERT INTO booking.room_operation_statuses'));
  assert.match(roomStatus.sql, /'DIRTY'/); assert.equal(roomStatus.values[1], userId);
  assert.equal(statements[0].sql, 'BEGIN'); assert.equal(statements.at(-1).sql, 'COMMIT');
});

test('cancelling an in-progress task keeps the room CLEANING while another task remains active', async () => {
  const statements = [];
  const client = { query: async (sql, values = []) => {
    statements.push({ sql, values });
    if (sql.includes('SELECT id, room_id, assigned_to, status')) return { rows: [{ id: taskId, room_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', assigned_to: userId, status: 'IN_PROGRESS' }] };
    if (sql.includes('UPDATE booking.housekeeping_tasks')) return { rows: [{ id: taskId, status: 'CANCELLED' }] };
    if (sql.includes('SELECT EXISTS')) return { rows: [{ has_active_task: true }] };
    return { rows: [] };
  }, release() {} };
  const repository = new OperationsRepository({ connect: async () => client });
  const result = await repository.updateHousekeepingTaskStatus(taskId, 'CANCELLED', { id: userId, role: 'HOUSEKEEPING' });
  assert.equal(result.outcome, 'OK');
  assert.ok(statements.some(({ sql }) => sql.includes('SELECT EXISTS') && sql.includes("status = 'IN_PROGRESS'")));
  assert.equal(statements.some(({ sql }) => sql.includes('INSERT INTO booking.room_operation_statuses')), false);
  assert.equal(statements[0].sql, 'BEGIN'); assert.equal(statements.at(-1).sql, 'COMMIT');
});

