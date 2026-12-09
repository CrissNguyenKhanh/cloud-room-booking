import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { loadConfig } from '../src/config/env.js';
import { createPool } from '../src/config/database.js';
import { BookingRepository } from '../src/repositories/booking-repository.js';
import { MockPaymentProvider } from '../src/services/payment-provider.js';
import { PaymentService } from '../src/services/payment-service.js';

test('PostgreSQL serializes prepare and fences completion after recovery', {
  skip: process.env.H02_PAYMENT_PG_ENABLED !== 'true' && 'Requires an authorized disposable PostgreSQL lab'
}, async () => {
  const config = loadConfig();
  const bookingId = process.env.H02_PAYMENT_PG_BOOKING_ID?.toLowerCase();
  assert.ok(config.paymentDemo?.fixtures.has(bookingId), 'Use a fresh, configured disposable booking fixture');
  const pool = createPool(config);
  try {
    const { target } = config.paymentDemo;
    const { rows: [identity] } = await pool.query('SELECT current_database() AS name, current_user AS role');
    assert.equal(identity.name, target.name);
    assert.equal(identity.role, target.role);
    const { rows: [booking] } = await pool.query(
      'SELECT user_id FROM booking.bookings WHERE id = $1', [bookingId]
    );
    assert.ok(booking, 'Create the fixture before running this test');
    const repository = new BookingRepository(pool);
    assert.equal(await repository.hasPaymentAttempts(pool, bookingId), false, 'Fixture must have no attempts');
    const service = new PaymentService(repository, new MockPaymentProvider(config.paymentDemo));
    const sharedKey = randomUUID();
    const keys = [sharedKey, sharedKey, randomUUID()];
    const attempts = await Promise.all(keys.map((key) => service.prepare(booking.user_id, bookingId, key)));
    const created = attempts.filter((attempt) => attempt.created);
    assert.equal(created.length, 1);
    const key = keys[attempts.indexOf(created[0])];
    const id = created[0].payment.id;
    assert.ok(attempts.every((attempt) => attempt.payment.id === id));
    // Advance only the isolated attempt owned by this test.
    await pool.query(`UPDATE booking.payments SET created_at = clock_timestamp() - interval '31 seconds'
      WHERE id = $1 AND booking_id = $2 AND status = 'PENDING'`, [id, bookingId]);
    const resumed = new PaymentService(repository, new MockPaymentProvider(config.paymentDemo));
    assert.equal((await resumed.getLatest(booking.user_id, bookingId)).status, 'PENDING');
    const [replayed, late] = await Promise.all([
      resumed.create(booking.user_id, bookingId, key),
      service.finalize(bookingId, id, { success: true, transactionId: 'late-completion' })
    ]);
    assert.equal(replayed.replayed, true);
    assert.equal(replayed.payment.id, id);
    assert.equal(replayed.payment.status, 'FAILED');
    assert.equal(late.status, 'FAILED');
    const { rows: [count] } = await pool.query(
      'SELECT count(*)::int AS rows FROM booking.payments WHERE booking_id = $1', [bookingId]
    );
    assert.equal(count.rows, 1);

    const retryKey = randomUUID();
    const retry = await resumed.prepare(booking.user_id, bookingId, retryKey);
    assert.equal(retry.created, true);
    const winner = await resumed.finalize(bookingId, retry.payment.id, {
      success: true, transactionId: 'finalized-before-recovery'
    });
    assert.equal(winner.status, 'SUCCEEDED');
    assert.equal(await service.recoverDemoPayment(retry.payment.id, config.paymentDemo.fixtures), null);
    const finalReplay = await service.create(booking.user_id, bookingId, retryKey);
    assert.equal(finalReplay.replayed, true);
    assert.equal(finalReplay.payment.status, 'SUCCEEDED');
  } finally {
    await pool.end();
  }
});
