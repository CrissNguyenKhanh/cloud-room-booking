import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { z } from 'zod';
import { createPool } from '../src/config/database.js';
import { BookingRepository } from '../src/repositories/booking-repository.js';
import { ServiceOrderRepository } from '../src/modules/commerce/service-order-repository.js';
import { ServiceOrderService } from '../src/modules/commerce/service-order-service.js';

function databaseTarget(value, witness = false) {
  const url = new URL(value);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol) && url.hostname && url.username && url.pathname.length > 1);
  const options = new Set(['sslmode', 'channel_binding']);
  assert.ok(!url.hash && [...url.searchParams.keys()].every((name) => options.has(name)));
  if (witness) assert.ok(!url.password && !url.search);
  return { host: url.hostname.toLowerCase(), port: url.port || '5432',
    role: decodeURIComponent(url.username), name: decodeURIComponent(url.pathname.slice(1)) };
}

const enabled = process.env.SERVICE_ORDER_PG_ENABLED === 'true';

test('isolated PostgreSQL concurrent replay retains one order and the booked snapshot', { skip: !enabled }, async () => {
  const env = process.env;
  assert.equal(env.NODE_ENV, 'test');
  const target = databaseTarget(env.SERVICE_ORDER_TEST_TARGET, true);
  assert.deepEqual(databaseTarget(env.BOOKING_DATABASE_URL), target);
  const booking_id = z.uuid().parse(env.SERVICE_ORDER_TEST_BOOKING_ID).toLowerCase();
  const service_id = z.uuid().parse(env.SERVICE_ORDER_TEST_SERVICE_ID).toLowerCase();
  const pool = createPool({ databaseUrl: env.BOOKING_DATABASE_URL, databaseConnectionTimeoutMs: 10000 });
  try {
    const { rows: [actual] } = await pool.query('SELECT current_database() AS name, session_user AS role');
    assert.equal(actual.name, target.name);
    assert.equal(actual.role, target.role);
    const { rows: [booking] } = await pool.query('SELECT user_id, total_price FROM booking.bookings WHERE id = $1', [booking_id]);
    const { rows: [service] } = await pool.query('SELECT price, name FROM booking.hotel_services WHERE id = $1', [service_id]);
    assert.ok(booking && service, 'Pre-create two authorized disposable fixtures before enabling the test');
    const orders = new ServiceOrderService(new ServiceOrderRepository(pool), new BookingRepository(pool));
    const key = randomUUID();
    const intent = { booking_id, service_id, quantity: 2 };
    const results = await Promise.all([orders.create(booking.user_id, key, intent), orders.create(booking.user_id, key, intent)]);
    assert.deepEqual(results.map(({ replayed }) => replayed).sort(), [false, true]);
    assert.equal(results[0].order.id, results[1].order.id);
    assert.equal(results[0].order.unit_price, service.price);
    assert.equal(results[0].order.total_amount, service.price * intent.quantity);
    assert.equal(results[0].order.service_name, service.name);
    await assert.rejects(orders.create(booking.user_id, key, { ...intent, quantity: 3 }), { code: 'IDEMPOTENCY_KEY_REUSED' });
    const { rows: [stored] } = await pool.query(
      'SELECT count(*)::int AS count FROM booking.service_orders WHERE user_id = $1 AND idempotency_key = $2',
      [booking.user_id, key]
    );
    assert.equal(stored.count, 1);
    const { rows: [after] } = await pool.query('SELECT total_price FROM booking.bookings WHERE id = $1', [booking_id]);
    assert.equal(after.total_price, booking.total_price);
  } finally {
    await pool.end();
  }
});
