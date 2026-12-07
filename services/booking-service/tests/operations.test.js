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

test('operation rooms require an allowed role, apply filters, and hide booking codes from housekeeping', async () => {
  let roomQueryValues;
  const pool = { query: async (sql, values) => {
    if (sql.includes('SELECT DISTINCT floor')) return { rows: [{ floor: 1 }, { floor: 2 }] };
    roomQueryValues = values;
    return { rows: [{ id: taskId, room_number: '101', name: 'Garden', room_type: 'deluxe', floor: 1, capacity: 2,
      status: 'ACTIVE', housekeeping_status: 'CLEAN', maintenance_status: 'NONE', occupancy_status: 'ARRIVING_TODAY', booking_code: 'BK-101' }] };
  } };
  const app = appFor(pool);
  assert.equal((await request(app).get('/api/v1/operations/rooms')).status, 401);
  const forbidden = await request(app).get('/api/v1/operations/rooms').set('Authorization', `Bearer ${token('USER')}`);
  assert.equal(forbidden.status, 403); assert.equal(forbidden.body.error.code, 'FORBIDDEN');
  const filtered = await request(app).get('/api/v1/operations/rooms?floor=1&housekeepingStatus=CLEAN&occupancyStatus=ARRIVING_TODAY')
    .set('Authorization', `Bearer ${token('HOUSEKEEPING')}`);
  assert.equal(filtered.status, 200); assert.deepEqual(roomQueryValues.slice(1), [1, 'CLEAN', null, 'ARRIVING_TODAY']);
  assert.deepEqual(filtered.body.data.floors, [1, 2]);
  assert.equal(filtered.body.data.rooms[0].booking_code, undefined);
  assert.equal(JSON.stringify(filtered.body.data).includes('guest'), false);
  assert.equal(filtered.body.data.summary.byOccupancy.ARRIVING_TODAY, 1);
  const receptionist = await request(app).get('/api/v1/operations/rooms').set('Authorization', `Bearer ${token('RECEPTIONIST')}`);
  assert.equal(receptionist.status, 200); assert.equal(receptionist.body.data.rooms[0].booking_code, 'BK-101');
});

test('room operation status route validates payload and restricts housekeeping maintenance updates', async () => {
  const roomId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const updates = [];
  const pool = { query: async () => ({ rows: [] }), connect: async () => ({
    query: async (sql, values = []) => {
      if (sql.includes('SELECT id FROM booking.rooms')) return { rowCount: 1, rows: [{ id: roomId }] };
      if (sql.includes('INSERT INTO booking.room_operation_statuses')) {
        updates.push(values);
        return { rows: [{ room_id: values[0], housekeeping_status: values[1] ?? 'CLEAN', maintenance_status: values[2] ?? 'NONE', updated_by: values[3] }] };
      }
      return { rows: [] };
    }, release() {},
  }) };
  const app = appFor(pool);
  const invalid = await request(app).patch(`/api/v1/operations/rooms/${roomId}/status`).set('Authorization', `Bearer ${token()}`).send({});
  assert.equal(invalid.status, 400); assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
  const badId = await request(app).patch('/api/v1/operations/rooms/not-a-uuid/status').set('Authorization', `Bearer ${token()}`).send({ housekeepingStatus: 'CLEAN' });
  assert.equal(badId.status, 400);
  const receptionist = await request(app).patch(`/api/v1/operations/rooms/${roomId}/status`).set('Authorization', `Bearer ${token('RECEPTIONIST')}`).send({ housekeepingStatus: 'DIRTY' });
  assert.equal(receptionist.status, 403);
  const cleaned = await request(app).patch(`/api/v1/operations/rooms/${roomId}/status`).set('Authorization', `Bearer ${token()}`).send({ housekeepingStatus: 'CLEANING' });
  assert.equal(cleaned.status, 200); assert.equal(cleaned.body.data.housekeeping_status, 'CLEANING');
  const reported = await request(app).patch(`/api/v1/operations/rooms/${roomId}/status`).set('Authorization', `Bearer ${token()}`).send({ maintenanceStatus: 'NEEDED' });
  assert.equal(reported.status, 200);
  for (const status of ['NONE', 'IN_PROGRESS']) {
    const denied = await request(app).patch(`/api/v1/operations/rooms/${roomId}/status`).set('Authorization', `Bearer ${token()}`).send({ maintenanceStatus: status });
    assert.equal(denied.status, 403); assert.equal(denied.body.error.code, 'FORBIDDEN');
  }
  const manager = await request(app).patch(`/api/v1/operations/rooms/${roomId}/status`).set('Authorization', `Bearer ${token('MANAGER')}`).send({ housekeepingStatus: 'INSPECTED', maintenanceStatus: 'IN_PROGRESS' });
  assert.equal(manager.status, 200); assert.equal(manager.body.data.maintenance_status, 'IN_PROGRESS');
  assert.equal(updates.length, 3); assert.ok(updates.every((values) => values[3] === userId));
});

test('updating room operation status returns 404 for an unknown room', async () => {
  const pool = { query: async () => ({ rows: [] }), connect: async () => ({
    query: async () => ({ rowCount: 0, rows: [] }), release() {},
  }) };
  const response = await request(appFor(pool)).patch('/api/v1/operations/rooms/dddddddd-dddd-4ddd-8ddd-dddddddddddd/status')
    .set('Authorization', `Bearer ${token('MANAGER')}`).send({ housekeepingStatus: 'DIRTY' });
  assert.equal(response.status, 404); assert.equal(response.body.error.code, 'ROOM_NOT_FOUND');
});

test('calendar endpoint validates date ranges and limits access to front-desk roles', async () => {
  const queries = [];
  const pool = { query: async (sql, values) => {
    queries.push({ sql, values });
    if (sql.includes('SELECT id, room_number')) return { rows: [{ id: taskId, room_number: '101', name: 'Garden', room_type: 'deluxe', floor: 1, capacity: 2 }] };
    if (sql.includes('SELECT DISTINCT floor')) return { rows: [{ floor: 1 }] };
    if (sql.includes('SELECT DISTINCT room_type')) return { rows: [{ room_type: 'deluxe' }] };
    return { rows: [{ booking_id: userId, room_id: taskId, booking_code: 'BK-101', stay_status: 'NOT_CHECKED_IN' }] };
  } };
  const app = appFor(pool);
  const forbidden = await request(app).get('/api/v1/operations/calendar').set('Authorization', `Bearer ${token('HOUSEKEEPING')}`);
  assert.equal(forbidden.status, 403); assert.equal(forbidden.body.error.code, 'FORBIDDEN');
  for (const query of ['?startDate=2026-01-01&endDate=2026-02-02', '?startDate=2026-01-02&endDate=2026-01-02']) {
    const invalid = await request(app).get(`/api/v1/operations/calendar${query}`).set('Authorization', `Bearer ${token('RECEPTIONIST')}`);
    assert.equal(invalid.status, 400); assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
  }
  const result = await request(app).get('/api/v1/operations/calendar?startDate=2026-01-01&endDate=2026-01-08&floor=1&roomType=deluxe')
    .set('Authorization', `Bearer ${token('MANAGER')}`);
  assert.equal(result.status, 200); assert.equal(result.body.data.rooms[0].bookings[0].stay_status, 'NOT_CHECKED_IN');
  assert.deepEqual(queries.find(({ sql }) => sql.includes('SELECT id, room_number')).values, [1, 'deluxe']);
  assert.deepEqual(queries.find(({ sql }) => sql.includes('SELECT b.id AS booking_id')).values, ['2026-01-01', '2026-01-08', 1, 'deluxe']);
});

test('arrivals and departures endpoints enforce RBAC and pass search/status filters', async () => {
  const calls = [];
  const pool = { query: async (sql, values) => {
    calls.push({ sql, values });
    if (sql.includes('s.status = \'CHECKED_IN\' AND b.check_out_date')) return { rows: [{ stay_id: taskId, booking_id: userId, isOverdue: true }] };
    return { rows: [{ booking_id: userId, booking_code: 'BK-101', room_number: '101', stay_id: null, stay_status: null }] };
  } };
  const app = appFor(pool);
  for (const endpoint of ['arrivals', 'departures']) {
    const forbidden = await request(app).get(`/api/v1/operations/${endpoint}`).set('Authorization', `Bearer ${token('HOUSEKEEPING')}`);
    assert.equal(forbidden.status, 403); assert.equal(forbidden.body.error.code, 'FORBIDDEN');
  }
  const arrivals = await request(app).get('/api/v1/operations/arrivals?date=2026-05-01&search=101&status=PENDING_CHECKIN')
    .set('Authorization', `Bearer ${token('RECEPTIONIST')}`);
  assert.equal(arrivals.status, 200); assert.equal(arrivals.body.data[0].booking_code, 'BK-101');
  const departures = await request(app).get('/api/v1/operations/departures?date=2026-05-01&search=BK&overdueOnly=true')
    .set('Authorization', `Bearer ${token('MANAGER')}`);
  assert.equal(departures.status, 200); assert.equal(departures.body.data[0].isOverdue, true);
  assert.deepEqual(calls[0].values, ['2026-05-01', '101', 'PENDING_CHECKIN']);
  assert.deepEqual(calls[1].values, ['2026-05-01', 'BK', true]);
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

