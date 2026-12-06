import assert from 'node:assert/strict';
import { configFor, requireDisposableRunner } from './support.mjs';
import { createPool } from '../../services/booking-service/src/config/database.js';
import { loadConfig } from '../../services/booking-service/src/config/env.js';
import { BookingRepository } from '../../services/booking-service/src/repositories/booking-repository.js';
import { MockPaymentProvider } from '../../services/booking-service/src/services/payment-provider.js';
import { PaymentService } from '../../services/booking-service/src/services/payment-service.js';

requireDisposableRunner();
assert.equal(process.env.BOOKING_DATABASE_URL, configFor('commerce_clean').url);
const [action, customer, booking, key] = process.argv.slice(2);
assert.ok(process.send && ['prepare','read','create'].includes(action));
const config = loadConfig();
const pool = createPool(config);
try {
  const service = new PaymentService(new BookingRepository(pool),new MockPaymentProvider(config.paymentDemo));
  const result = action === 'read' ? { payment:await service.getLatest(customer,booking) }
    : await service[action](customer,booking,key);
  process.send({ id:result.payment.id, status:result.payment.status, replayed:result.replayed });
  if (action === 'prepare') await new Promise((resolve) => process.once('disconnect',resolve));
} finally {
  await pool.end();
  if (process.connected) process.disconnect();
}
