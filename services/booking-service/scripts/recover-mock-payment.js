import { z } from 'zod';
import { loadConfig } from '../src/config/env.js';
import { createPool } from '../src/config/database.js';
import { BookingRepository } from '../src/repositories/booking-repository.js';
import { PaymentService } from '../src/services/payment-service.js';

async function main() {
  const id = z.uuid().safeParse(process.argv[2]);
  if (!id.success || process.argv.length !== 3) throw new Error('Provide exactly one payment UUID');
  const config = loadConfig();
  if (!config.paymentDemo) throw new Error('Payment recovery requires the configured demo lab');
  const pool = createPool(config);
  try {
    const { rows: [actual] } = await pool.query('SELECT current_database() AS name, current_user AS role');
    const { target, fixtures } = config.paymentDemo;
    if (actual.name !== target.name || actual.role !== target.role) throw new Error('Payment recovery target mismatch');
    const service = new PaymentService(new BookingRepository(pool));
    const result = await service.recoverDemoPayment(id.data, fixtures);
    console.log(JSON.stringify({ payment_id: id.data, recovered: Boolean(result) }));
  } finally {
    await pool.end();
  }
}

main().catch(() => {
  console.error('MOCK payment recovery refused or could not complete.');
  process.exitCode = 1;
});
