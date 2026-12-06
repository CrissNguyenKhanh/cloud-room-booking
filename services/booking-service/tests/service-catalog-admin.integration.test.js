import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { z } from 'zod';
import { createPool } from '../src/config/database.js';
import { BookingRepository } from '../src/repositories/booking-repository.js';
import { ServiceOrderRepository } from '../src/modules/commerce/service-order-repository.js';
import { ServiceOrderService } from '../src/modules/commerce/service-order-service.js';
import { ServiceCatalogAdminRepository } from '../src/modules/commerce/service-catalog-admin-repository.js';

function target(input, witness = false) {
  const url = new URL(input);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol) && url.hostname && url.username && url.pathname.length > 1);
  assert.ok(!url.hash && [...url.searchParams.keys()].every((key) => ['sslmode', 'channel_binding'].includes(key)));
  if (witness) assert.ok(!url.password && !url.search);
  return [url.hostname.toLowerCase(), url.port || '5432', decodeURIComponent(url.username), decodeURIComponent(url.pathname.slice(1))];
}

test('isolated PostgreSQL serializes catalog versions and live ordering on the same row',
  { skip: process.env.SERVICE_CATALOG_ADMIN_PG_ENABLED !== 'true' }, async () => {
    const env = process.env;
    assert.equal(env.NODE_ENV, 'test');
    const expected = target(env.SERVICE_CATALOG_ADMIN_TEST_TARGET, true);
    assert.deepEqual(target(env.BOOKING_DATABASE_URL), expected);
    const bookingId = z.uuid().parse(env.SERVICE_CATALOG_ADMIN_TEST_BOOKING_ID);
    const actor = z.uuid().parse(env.SERVICE_CATALOG_ADMIN_TEST_ACTOR_ID);
    const pool = createPool({ databaseUrl: env.BOOKING_DATABASE_URL, databaseConnectionTimeoutMs: 10000 });
    try {
      const { rows: [connection] } = await pool.query('SELECT current_database() AS name, session_user AS role');
      assert.equal(connection.role, expected[2]);
      assert.equal(connection.name, expected[3]);
      const { rows: [fixture] } = await pool.query(`
        SELECT user_id FROM booking.bookings WHERE id = $1 AND status = 'CONFIRMED'
          AND check_out_date > (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
      `, [bookingId]);
      assert.ok(fixture, 'Use an authorized disposable CONFIRMED booking');
      const admins = new ServiceCatalogAdminRepository(pool);
      const row = await admins.create({ name: 'Catalog verification ' + randomUUID(), description: 'Disposable fixture',
        price_amount: 0, availability_status: 'AVAILABLE' }, actor);
      const writes = await Promise.all([100, 200].map((price_amount) =>
        admins.update(row.id, { expected_version: 0, price_amount }, actor)));
      const winner = writes.find(Boolean);
      assert.equal(writes.filter(Boolean).length, 1);
      const intent = { booking_id: bookingId, service_id: row.id, quantity: 2 };
      const sync = Promise.withResolvers();
      const held = Promise.withResolvers();
      const repos = new ServiceOrderRepository(pool);
      const booking = new BookingRepository(pool);
      const delayedOrder = new ServiceOrderService(repos, {
        transaction: (work) => booking.transaction(async (db) => {
          const order = await work(db);
          held.resolve(order);
          await sync.promise;
          return order;
        })
      });
      const oldPromise = delayedOrder.create(fixture.user_id, randomUUID(), intent);
      const old = await Promise.race([held.promise, oldPromise]);
      const patch = admins.update(row.id, { expected_version: 1, price_amount: 300 }, actor);
      sync.resolve();
      await oldPromise;
      const changed = await patch;
      assert.equal(Number(changed.version), 2);
      assert.equal(old.order.unit_price, winner.price_amount);
      const service = new ServiceOrderService(repos, booking);
      const fresh = await service.create(fixture.user_id, randomUUID(), intent);
      assert.equal(fresh.order.total_amount, 600);

      const writer = await pool.connect();
      try {
        await writer.query('BEGIN');
        await new ServiceCatalogAdminRepository(writer).update(row.id, {
          expected_version: 2, availability_status: 'UNAVAILABLE'
        }, actor);
        const checking = service.create(fixture.user_id, randomUUID(), intent);
        const refusal = assert.rejects(checking, { code: 'SERVICE_UNAVAILABLE' });
        await writer.query('COMMIT');
        await refusal;
      } finally {
        await writer.query('ROLLBACK');
        writer.release();
      }
      assert.equal((await service.getOwn(fixture.user_id, old.order.id)).unit_price, winner.price_amount);
    } finally {
      await pool.end();
    }
  });
