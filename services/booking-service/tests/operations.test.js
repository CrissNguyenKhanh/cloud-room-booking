import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { OperationsService } from '../src/services/operations-service.js';
import { OperationsRepository } from '../src/repositories/operations-repository.js';
import { todayInVietnam, addDays } from '../src/utils/stay.js';

const config = { nodeEnv: 'test', frontendOrigin: 'http://localhost:5173', serviceName: 'booking-service',
  jwtSecret: 'test-secret-that-is-at-least-thirty-two-characters', jwtIssuer: 'test-issuer', jwtAudience: 'test-audience',
  identityServiceUrl: 'http://identity', notificationServiceUrl: 'http://notification', internalServiceKey: 'test-service-key-long-enough',
  identityTimeoutMs: 100, notificationTimeoutMs: 100, outboxMaxAttempts: 3, outboxBatchSize: 10 };
const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const taskId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const token = (role = 'HOUSEKEEPING') => jwt.sign({ role, status: 'ACTIVE' }, config.jwtSecret,
  { subject: userId, issuer: config.jwtIssuer, audience: config.jwtAudience, expiresIn: '1h' });
const dispatcher = { dispatchById: async () => {}, retryBatch: async () => [] };
const bookingId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const stayId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const roomId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const currentDate = todayInVietnam();

function stayPool({ booking = {}, stayStatus = 'CHECKED_IN', housekeepingStatus = 'CLEAN', maintenanceStatus = 'NONE' } = {}) {
  const statements = [];
  const bookingRow = { id: bookingId, booking_code: 'CS-TEST-1', room_id: roomId, status: 'CONFIRMED',
    check_in_date: addDays(currentDate, -1), check_out_date: addDays(currentDate, 2), room_number: '101',
    room_name: 'Garden', ...booking };
  const stayRow = { id: stayId, booking_id: bookingId, room_id: roomId, status: stayStatus,
    checked_in_at: `${currentDate}T08:00:00.000Z`, checked_out_at: null, notes: '', total_price: 2500000 };
  const pool = {
    statements,
    async query(sql, values = []) {
      statements.push({ sql, values, transaction: false });
      if (sql.includes('FROM booking.stays s JOIN booking.bookings')) return { rows: [{ stay_id: stayId, status: stayStatus, booking_code: 'CS-TEST-1' }] };
      return { rows: [] };
    },
    async connect() {
      return { async query(sql, values = []) {
        statements.push({ sql, values, transaction: true });
        if (sql.includes('FROM booking.bookings b JOIN booking.rooms')) return { rows: booking.missing ? [] : [bookingRow] };
        if (sql.includes("WHERE booking_id = $1 AND status IN")) return { rows: booking.existingStay ? [{ id: stayId }] : [] };
        if (sql.includes('FROM booking.room_operation_statuses WHERE')) return { rows: [{ housekeeping_status: housekeepingStatus, maintenance_status: maintenanceStatus }] };
        if (sql.includes('INSERT INTO booking.stays')) return { rows: [{ ...stayRow, status: 'CHECKED_IN', checked_in_by: userId }] };
        if (sql.includes('FROM booking.stays s') && sql.includes('FOR UPDATE OF s')) return { rows: [{ ...stayRow, status: stayStatus }] };
        if (sql.includes("UPDATE booking.stays SET status = 'CHECKED_OUT'")) return { rows: [{ ...stayRow, status: 'CHECKED_OUT', checked_out_at: '2026-12-06T08:00:00Z', checked_out_by: userId }] };
        if (sql.includes('INSERT INTO booking.housekeeping_tasks')) return { rows: [{ id: taskId, room_id: roomId,
          stay_id: stayId, task_type: 'CHECKOUT_CLEAN', priority: 'HIGH', status: 'PENDING', created_by: userId }] };
        return { rows: [], rowCount: 1, release() {} };
      }, release() {} };
    },
  };
  return pool;
}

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
  for (const status of ['NEEDED', 'NONE', 'IN_PROGRESS']) {
    const denied = await request(app).patch(`/api/v1/operations/rooms/${roomId}/status`).set('Authorization', `Bearer ${token()}`).send({ maintenanceStatus: status });
    assert.equal(denied.status, 403); assert.equal(denied.body.error.code, 'FORBIDDEN');
  }
  const manager = await request(app).patch(`/api/v1/operations/rooms/${roomId}/status`).set('Authorization', `Bearer ${token('MANAGER')}`).send({ housekeepingStatus: 'INSPECTED', maintenanceStatus: 'IN_PROGRESS' });
  assert.equal(manager.status, 200); assert.equal(manager.body.data.maintenance_status, 'IN_PROGRESS');
  assert.equal(updates.length, 2); assert.ok(updates.every((values) => values[3] === userId));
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

test('creating housekeeping tasks enforces manager RBAC, validates input, checks the room, and returns room details', async () => {
  const room = { id: roomId, room_number: '101', room_name: 'Garden', floor: 1 };
  const inserted = { id: taskId, room_id: roomId, task_type: 'STAY_OVER', priority: 'NORMAL', status: 'PENDING',
    assigned_to: null, due_at: null, notes: '', created_by: userId };
  const makePool = (roomExists = true) => ({ query: async () => ({ rows: [] }), connect: async () => ({
    query: async (sql) => sql.includes('FROM booking.rooms WHERE id') ? { rows: roomExists ? [room] : [] }
      : sql.includes('INSERT INTO booking.housekeeping_tasks') ? { rows: [inserted] } : { rows: [] },
    release() {},
  }) });
  for (const role of ['HOUSEKEEPING', 'RECEPTIONIST', 'CUSTOMER']) {
    const forbidden = await request(appFor(makePool())).post('/api/v1/operations/housekeeping/tasks')
      .set('Authorization', `Bearer ${token(role)}`).send({ roomId });
    assert.equal(forbidden.status, 403); assert.equal(forbidden.body.error.code, 'FORBIDDEN');
  }
  const app = appFor(makePool());
  const invalid = await request(app).post('/api/v1/operations/housekeeping/tasks')
    .set('Authorization', `Bearer ${token('MANAGER')}`).send({ taskType: 'WRONG' });
  assert.equal(invalid.status, 400);
  const missingRoom = await request(appFor(makePool(false))).post('/api/v1/operations/housekeeping/tasks')
    .set('Authorization', `Bearer ${token('ADMIN')}`).send({ roomId, taskType: 'STAY_OVER' });
  assert.equal(missingRoom.status, 404); assert.equal(missingRoom.body.error.code, 'ROOM_NOT_FOUND');
  const whitespaceAssignee = await request(app).post('/api/v1/operations/housekeeping/tasks')
    .set('Authorization', `Bearer ${token('MANAGER')}`).send({ roomId, assignedTo: '   ' });
  assert.equal(whitespaceAssignee.status, 400);
  const created = await request(app).post('/api/v1/operations/housekeeping/tasks')
    .set('Authorization', `Bearer ${token('MANAGER')}`).send({ roomId, assignedTo: '', notes: null });
  assert.equal(created.status, 201); assert.equal(created.body.data.status, 'PENDING');
  assert.equal(created.body.data.task_type, 'STAY_OVER'); assert.equal(created.body.data.room_number, '101');
  assert.equal(created.body.data.room_name, 'Garden');
});

test('assigning housekeeping tasks enforces manager RBAC and handles open and closed tasks transactionally', async () => {
  const assignmentValues = [];
  const makePool = (status = 'PENDING') => ({ query: async () => ({ rows: [] }), connect: async () => ({
    query: async (sql, values = []) => {
      if (sql.includes('SELECT id, status FROM booking.housekeeping_tasks')) return { rows: [{ id: taskId, status }] };
      if (sql.includes('UPDATE booking.housekeeping_tasks SET')) {
        assignmentValues.push(values);
        return { rows: [{ id: taskId, room_id: roomId, assigned_to: values[2], task_type: 'STAY_OVER',
          priority: values[3] ? values[4] : 'HIGH', status, notes: '', due_at: null }] };
      }
      if (sql.includes('FROM booking.rooms WHERE id')) return { rows: [{ room_number: '101', room_name: 'Garden', floor: 1 }] };
      return { rows: [] };
    }, release() {},
  }) });
  for (const role of ['HOUSEKEEPING', 'RECEPTIONIST', 'CUSTOMER']) {
    const forbidden = await request(appFor(makePool())).patch(`/api/v1/operations/housekeeping/tasks/${taskId}/assign`)
      .set('Authorization', `Bearer ${token(role)}`).send({ assignedTo: userId });
    assert.equal(forbidden.status, 403); assert.equal(forbidden.body.error.code, 'FORBIDDEN');
  }
  const managerApp = appFor(makePool());
  const badId = await request(managerApp).patch('/api/v1/operations/housekeeping/tasks/not-a-uuid/assign')
    .set('Authorization', `Bearer ${token('MANAGER')}`).send({ assignedTo: userId });
  assert.equal(badId.status, 400);
  for (const assignedTo of ['', '   ']) {
    const blankAssignee = await request(managerApp).patch(`/api/v1/operations/housekeeping/tasks/${taskId}/assign`)
      .set('Authorization', `Bearer ${token('MANAGER')}`).send({ assignedTo });
    assert.equal(blankAssignee.status, 400);
  }
  for (const status of ['COMPLETED', 'CANCELLED']) {
    const closed = await request(appFor(makePool(status))).patch(`/api/v1/operations/housekeeping/tasks/${taskId}/assign`)
      .set('Authorization', `Bearer ${token('ADMIN')}`).send({ assignedTo: userId });
    assert.equal(closed.status, 409); assert.equal(closed.body.error.code, 'TASK_CLOSED');
  }
  const assigned = await request(managerApp).patch(`/api/v1/operations/housekeeping/tasks/${taskId}/assign`)
    .set('Authorization', `Bearer ${token('MANAGER')}`).send({ assignedTo: userId, priority: 'HIGH' });
  assert.equal(assigned.status, 200); assert.equal(assigned.body.data.room_number, '101');
  assert.equal(assigned.body.data.priority, 'HIGH');
  assert.deepEqual(assignmentValues.at(-1), [taskId, true, userId, true, 'HIGH', false, null, false, null]);
  const unassigned = await request(managerApp).patch(`/api/v1/operations/housekeeping/tasks/${taskId}/assign`)
    .set('Authorization', `Bearer ${token('MANAGER')}`).send({ assignedTo: null });
  assert.equal(unassigned.status, 200); assert.equal(unassigned.body.data.assigned_to, null);
  assert.deepEqual(assignmentValues.at(-1), [taskId, true, null, false, null, false, null, false, null]);
});

test('housekeeping task list accepts assignee, type, priority and room filters without guest data', async () => {
  const calls = [];
  const pool = { query: async (sql, values) => {
    calls.push({ sql, values });
    if (sql.includes('FROM booking.housekeeping_tasks t')) return { rows: [{ id: taskId, room_number: '101', room_name: 'Garden', floor: 1, task_type: 'CHECKOUT_CLEAN', priority: 'HIGH', status: 'PENDING' }] };
    return { rows: [] };
  } };
  const app = appFor(pool);
  const filtered = await request(app).get(`/api/v1/operations/housekeeping/tasks?assignedTo=UNASSIGNED&taskType=CHECKOUT_CLEAN&priority=HIGH&roomId=${roomId}`)
    .set('Authorization', `Bearer ${token('MANAGER')}`);
  assert.equal(filtered.status, 200); assert.equal(filtered.body.data[0].floor, 1);
  assert.deepEqual(calls.at(-1).values, [null, false, null, 'UNASSIGNED', 'CHECKOUT_CLEAN', 'HIGH', roomId]);
  const myTasks = await request(app).get('/api/v1/operations/housekeeping/tasks?mine=true')
    .set('Authorization', `Bearer ${token('HOUSEKEEPING')}`);
  assert.equal(myTasks.status, 200); assert.equal(calls.at(-1).values[1], true); assert.equal(calls.at(-1).values[2], userId);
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
    if (sql.includes('FROM booking.housekeeping_tasks t')) return { rows: [{ id: taskId, room_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', assigned_to: null, status: 'PENDING' }] };
    if (sql.includes('UPDATE booking.housekeeping_tasks')) return { rows: [{ id: taskId, status: 'IN_PROGRESS', assigned_to: userId }] };
    return { rows: [] };
  }, release() {} };
  const repository = new OperationsRepository({ connect: async () => client });
  const result = await repository.updateHousekeepingTaskStatus(taskId, 'IN_PROGRESS', { id: userId, role: 'HOUSEKEEPING' });
  assert.equal(result.outcome, 'OK'); assert.equal(result.task.assigned_to, userId);
  assert.equal(statements[0].sql, 'BEGIN'); assert.equal(statements.at(-1).sql, 'COMMIT');
  const roomStatus = statements.find(({ sql }) => sql.includes('INSERT INTO booking.room_operation_statuses'));
  assert.match(roomStatus.sql, /'CLEANING'/); assert.equal(roomStatus.values[1], userId);
});

test('cancelling the last in-progress task marks the room DIRTY in the same transaction', async () => {
  const statements = [];
  const client = { query: async (sql, values = []) => {
    statements.push({ sql, values });
    if (sql.includes('FROM booking.housekeeping_tasks t')) return { rows: [{ id: taskId, room_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', assigned_to: userId, status: 'IN_PROGRESS' }] };
    if (sql.includes('UPDATE booking.housekeeping_tasks')) return { rows: [{ id: taskId, status: 'CANCELLED' }] };
    if (sql.includes('SELECT EXISTS')) return { rows: [{ has_active_task: false }] };
    return { rows: [] };
  }, release() {} };
  const repository = new OperationsRepository({ connect: async () => client });
  const result = await repository.updateHousekeepingTaskStatus(taskId, 'CANCELLED', { id: userId, role: 'HOUSEKEEPING' });
  assert.equal(result.outcome, 'OK');
  const roomStatus = statements.find(({ sql }) => sql.includes('INSERT INTO booking.room_operation_statuses'));
  assert.equal(roomStatus.values[1], 'DIRTY'); assert.equal(roomStatus.values[2], userId);
  assert.equal(statements[0].sql, 'BEGIN'); assert.equal(statements.at(-1).sql, 'COMMIT');
});

test('cancelling an in-progress task keeps the room CLEANING while another task remains active', async () => {
  const statements = [];
  const client = { query: async (sql, values = []) => {
    statements.push({ sql, values });
    if (sql.includes('FROM booking.housekeeping_tasks t')) return { rows: [{ id: taskId, room_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', assigned_to: userId, status: 'IN_PROGRESS' }] };
    if (sql.includes('UPDATE booking.housekeeping_tasks')) return { rows: [{ id: taskId, status: 'CANCELLED' }] };
    if (sql.includes('SELECT EXISTS')) return { rows: [{ has_active_task: true }] };
    return { rows: [] };
  }, release() {} };
  const repository = new OperationsRepository({ connect: async () => client });
  const result = await repository.updateHousekeepingTaskStatus(taskId, 'CANCELLED', { id: userId, role: 'HOUSEKEEPING' });
  assert.equal(result.outcome, 'OK');
  assert.ok(statements.some(({ sql }) => sql.includes('SELECT EXISTS') && sql.includes("status = 'IN_PROGRESS'")));
  const roomStatus = statements.find(({ sql }) => sql.includes('INSERT INTO booking.room_operation_statuses'));
  assert.equal(roomStatus.values[1], 'CLEANING');
  assert.equal(statements[0].sql, 'BEGIN'); assert.equal(statements.at(-1).sql, 'COMMIT');
});

test('check-in accepts QR and booking code for front-desk roles, while housekeeping is forbidden', async () => {
  const pool = stayPool(); const app = appFor(pool);
  const forbidden = await request(app).post('/api/v1/operations/check-in')
    .set('Authorization', `Bearer ${token('HOUSEKEEPING')}`).send({ qrCode: 'CLOUDSTAY:CS-TEST-1' });
  assert.equal(forbidden.status, 403); assert.equal(forbidden.body.error.code, 'FORBIDDEN');
  const checkedIn = await request(app).post('/api/v1/operations/check-in')
    .set('Authorization', `Bearer ${token('RECEPTIONIST')}`).send({ qrCode: 'CLOUDSTAY:CS-TEST-1', notes: 'Guest arrived' });
  assert.equal(checkedIn.status, 201); assert.equal(checkedIn.body.data.stay.status, 'CHECKED_IN');
  assert.equal(checkedIn.body.data.bookingCode, 'CS-TEST-1'); assert.equal(checkedIn.body.data.roomNumber, '101');
  assert.deepEqual(pool.statements.find(({ sql }) => sql.includes('FROM booking.bookings b JOIN booking.rooms')).values, ['CS-TEST-1']);
  assert.ok(pool.statements.some(({ sql }) => sql.includes('FOR UPDATE OF b')));
  assert.equal(pool.statements[0].sql, 'BEGIN'); assert.equal(pool.statements.at(-1).sql, 'COMMIT');
  const codeResponse = await request(appFor(stayPool())).post('/api/v1/operations/check-in')
    .set('Authorization', `Bearer ${token('ADMIN')}`).send({ bookingCode: 'CS-TEST-1' });
  assert.equal(codeResponse.status, 201); assert.equal(codeResponse.body.data.stay.status, 'CHECKED_IN');
});

test('check-in validates selectors and returns not found for an unknown booking', async () => {
  const app = appFor(stayPool({ booking: { missing: true } }));
  const empty = await request(app).post('/api/v1/operations/check-in').set('Authorization', `Bearer ${token('ADMIN')}`).send({});
  assert.equal(empty.status, 400);
  const badId = await request(app).post('/api/v1/operations/check-in').set('Authorization', `Bearer ${token('ADMIN')}`).send({ bookingId: 'bad' });
  assert.equal(badId.status, 400);
  const missing = await request(app).post('/api/v1/operations/check-in').set('Authorization', `Bearer ${token('MANAGER')}`).send({ bookingCode: 'CS-MISSING' });
  assert.equal(missing.status, 404); assert.equal(missing.body.error.code, 'BOOKING_NOT_FOUND');
});

test('check-in rejects dirty, cleaning, maintenance and already-used bookings', async () => {
  for (const scenario of [
    [{ housekeepingStatus: 'DIRTY' }, 'ROOM_NOT_READY'],
    [{ housekeepingStatus: 'CLEANING' }, 'ROOM_NOT_READY'],
    [{ maintenanceStatus: 'IN_PROGRESS' }, 'ROOM_UNAVAILABLE'],
    [{ booking: { existingStay: true } }, 'STAY_ALREADY_EXISTS'],
    [{ booking: { status: 'CANCELLED' } }, 'BOOKING_NOT_CONFIRMED'],
    [{ booking: { check_in_date: addDays(currentDate, 1) } }, 'CHECK_IN_NOT_STARTED'],
    [{ booking: { check_out_date: currentDate } }, 'CHECK_IN_EXPIRED'],
  ]) {
    const [options, expected] = scenario;
    const result = await request(appFor(stayPool(options))).post('/api/v1/operations/check-in')
      .set('Authorization', `Bearer ${token('ADMIN')}`).send({ bookingCode: 'CS-TEST-1' });
    assert.equal(result.status, 409); assert.equal(result.body.error.code, expected);
  }
});

test('check-out updates the stay, room, cleaning task and outbox in one transaction', async () => {
  const pool = stayPool(); const app = appFor(pool);
  const response = await request(app).post(`/api/v1/operations/stays/${stayId}/check-out`)
    .set('Authorization', `Bearer ${token('MANAGER')}`).send({ notes: 'Late checkout' });
  assert.equal(response.status, 200);
  assert.equal(response.body.data.stay.status, 'CHECKED_OUT');
  assert.equal(response.body.data.housekeepingTask.task_type, 'CHECKOUT_CLEAN');
  assert.equal(response.body.data.totalPrice, 2500000);
  assert.ok(pool.statements.some(({ sql }) => sql.includes('FOR UPDATE OF s')));
  const roomUpdate = pool.statements.find(({ sql }) => sql.includes('INSERT INTO booking.room_operation_statuses'));
  assert.match(roomUpdate.sql, /'DIRTY'/); assert.equal(roomUpdate.values[1], userId);
  const outbox = pool.statements.find(({ sql }) => sql.includes('INSERT INTO booking.outbox_events'));
  assert.ok(outbox); assert.equal(outbox.values[0], stayId); assert.equal(outbox.values[1], userId);
  assert.equal(pool.statements[0].sql, 'BEGIN'); assert.equal(pool.statements.at(-1).sql, 'COMMIT');
  assert.ok(pool.statements.every((statement) => statement.transaction));
});

test('operations stays endpoint filters stays for reception staff and blocks housekeeping', async () => {
  const pool = stayPool(); const app = appFor(pool);
  const forbidden = await request(app).get('/api/v1/operations/stays').set('Authorization', `Bearer ${token('HOUSEKEEPING')}`);
  assert.equal(forbidden.status, 403);
  const response = await request(app).get('/api/v1/operations/stays?status=ALL&search=CS&floor=1')
    .set('Authorization', `Bearer ${token('RECEPTIONIST')}`);
  assert.equal(response.status, 200); assert.equal(response.body.data[0].booking_code, 'CS-TEST-1');
  assert.deepEqual(pool.statements.at(-1).values, ['ALL', 'CS', 1]);
});

test('operations routes enforce live session_version revocation when enforceLiveSession is enabled', async () => {
  const { ApiError } = await import('../src/utils/errors.js');
  const liveApp = createApp({
    pool: stayPool(),
    config: { ...config, enforceLiveSession: true },
    identityClient: {
      assertActive: async (_uid, _reqId, expectedSv) => {
        if (Number(expectedSv) !== 2) throw new ApiError(401, 'SESSION_REVOKED', 'Phiên đăng nhập đã hết hiệu lực');
        return { status: 'ACTIVE', session_version: 2 };
      },
    },
    dispatcher,
  });
  const staleToken = jwt.sign({ role: 'RECEPTIONIST', status: 'ACTIVE', sv: 1 }, config.jwtSecret,
    { subject: userId, issuer: config.jwtIssuer, audience: config.jwtAudience, expiresIn: '1h' });
  const freshToken = jwt.sign({ role: 'RECEPTIONIST', status: 'ACTIVE', sv: 2 }, config.jwtSecret,
    { subject: userId, issuer: config.jwtIssuer, audience: config.jwtAudience, expiresIn: '1h' });
  const revoked = await request(liveApp).get('/api/v1/operations/stays').set('Authorization', `Bearer ${staleToken}`);
  assert.equal(revoked.status, 401); assert.equal(revoked.body.error.code, 'SESSION_REVOKED');
  const ok = await request(liveApp).get('/api/v1/operations/stays').set('Authorization', `Bearer ${freshToken}`);
  assert.equal(ok.status, 200);
});

test('housekeeping staff endpoint enforces MANAGER/ADMIN RBAC and returns only sanitized active HOUSEKEEPING fields', async () => {
  const staffApp = createApp({
    pool: stayPool(),
    config,
    identityClient: {
      assertActive: async () => ({ status: 'ACTIVE' }),
      listHousekeepingStaff: async () => [
        { id: '11111111-1111-4111-8111-111111111111', full_name: 'Lan Housekeeping', role: 'HOUSEKEEPING', email: 'leak@example.com' },
        { id: '22222222-2222-4222-8222-222222222222', full_name: 'Admin Should Be Filtered', role: 'ADMIN' },
      ],
    },
    dispatcher,
  });

  assert.equal((await request(staffApp).get('/api/v1/operations/housekeeping/staff')).status, 401);
  for (const role of ['CUSTOMER', 'SUPPORT', 'RECEPTIONIST', 'HOUSEKEEPING']) {
    const denied = await request(staffApp)
      .get('/api/v1/operations/housekeeping/staff')
      .set('Authorization', `Bearer ${token(role)}`);
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error.code, 'FORBIDDEN');
  }
  for (const role of ['MANAGER', 'ADMIN']) {
    const allowed = await request(staffApp)
      .get('/api/v1/operations/housekeeping/staff')
      .set('Authorization', `Bearer ${token(role)}`);
    assert.equal(allowed.status, 200);
    assert.deepEqual(allowed.body.data, [
      { id: '11111111-1111-4111-8111-111111111111', full_name: 'Lan Housekeeping', role: 'HOUSEKEEPING' },
    ]);
    assert.equal('email' in allowed.body.data[0], false);
  }
});

