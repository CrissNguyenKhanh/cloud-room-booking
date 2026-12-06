import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { z } from 'zod';
import { createPool } from '../src/config/database.js';
import { BookingRepository } from '../src/repositories/booking-repository.js';
import { ServiceOrderManagementRepository } from '../src/modules/commerce/service-order-management-repository.js';
import { ServiceOrderManagementService } from '../src/modules/commerce/service-order-management-service.js';

function target(value, expected = false) {
  const url = new URL(value);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol) && url.hostname && url.username && url.pathname.length > 1);
  assert.ok(!url.hash && [...url.searchParams.keys()].every((key) => ['sslmode', 'channel_binding'].includes(key)));
  if (expected) assert.ok(!url.password && !url.search);
  return { host: url.hostname.toLowerCase(), port: url.port || '5432',
    role: decodeURIComponent(url.username), name: decodeURIComponent(url.pathname.slice(1)) };
}

test('isolated PG checkout: two clients cannot append two events for one order version',
  { skip: process.env.SERVICE_ORDER_MANAGEMENT_PG_ENABLED !== 'true' }, async () => {
    const env = process.env;
    assert.equal(env.NODE_ENV, 'test');
    const lab = target(env.SERVICE_ORDER_MANAGEMENT_TEST_TARGET, true);
    assert.deepEqual(target(env.BOOKING_DATABASE_URL), lab);
    const id = z.uuid().parse(env.SERVICE_ORDER_MANAGEMENT_TEST_ORDER_ID).toLowerCase();
    const actor = z.uuid().parse(env.SERVICE_ORDER_MANAGEMENT_TEST_ACTOR_ID).toLowerCase();
    const pool = createPool({ databaseUrl: env.BOOKING_DATABASE_URL, databaseConnectionTimeoutMs: 10000 });
    try {
      const { rows: [connection] } = await pool.query('SELECT current_database() AS name, session_user AS role');
      assert.equal(connection.name, lab.name);
      assert.equal(connection.role, lab.role);
      const repo = new ServiceOrderManagementRepository(pool);
      const app = new ServiceOrderManagementService(repo, new BookingRepository(pool));
      const initial = await app.detail(id);
      assert.equal(initial.version, 0, 'Use a fresh dedicated order fixture');
      assert.ok(initial.allowed_transitions.includes('CONFIRMED'));
      const intent = { status: 'CONFIRMED', expected_version: 0 };
      const keys = [randomUUID(), randomUUID()];
      const outcomes = await Promise.allSettled(keys.map((key) => app.transition(id, actor, key, intent)));
      const winner = outcomes.findIndex((item) => item.status === 'fulfilled');
      assert.equal(outcomes.filter((item) => item.status === 'fulfilled').length, 1);
      assert.equal(outcomes.find((item) => item.status === 'rejected').reason.code, 'SERVICE_ORDER_VERSION_CONFLICT');
      const replay = await app.transition(id, actor, keys[winner], intent);
      assert.equal(replay.replayed, true);
      const final = await app.detail(id);
      assert.equal(final.version, 1);
      assert.equal(final.history.length, 1);
      assert.equal(final.unit_price, initial.unit_price);
    } finally {
      await pool.end();
    }
  });
