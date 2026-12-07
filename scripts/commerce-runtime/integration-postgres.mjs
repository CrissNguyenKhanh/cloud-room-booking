import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { configFor, Pool, runCase } from './support.mjs';

const names = ['identity-service', 'booking-service', 'notification-service'];
const schemas = ['identity', 'booking', 'notification'];

export async function verifyIntegratedMigration({
  pool, old, cleanEnv, upgradeEnv, migrate, migrateThrough, ledger, migrations, seedRoom, seedBooking,
}) {
  await runCase(['014/TC-01'], 'candidate clean, Commerce upgrade, Platform upgrade, rerun and retained rows', async () => {
    for (const [i, service] of names.entries()) {
      assert.deepEqual(await ledger(pool, schemas[i]), await migrations(service));
      assert.equal((await migrate(service, cleanEnv)).trim(), '');
    }

    await migrateThrough(names[0], 1, upgradeEnv);
    await migrateThrough(names[2], 2, upgradeEnv);
    const user = randomUUID();
    await old.query(`INSERT INTO identity.users(id,email,password_hash,full_name,role)
      VALUES($1,'migration-legacy@example.test','synthetic-hash','Legacy migration','USER')`, [user]);
    const snapshot = (db) => db.query(`SELECT
      (SELECT md5(string_agg(to_jsonb(b)::text, ',' ORDER BY id)) FROM booking.bookings b) AS bookings,
      (SELECT md5(string_agg(to_jsonb(p)::text, ',' ORDER BY id)) FROM booking.payments p) AS payments,
      (SELECT md5(string_agg(to_jsonb(i)::text, ',' ORDER BY id)) FROM booking.invoices i) AS invoices`)
      .then(({ rows }) => rows[0]);
    const before = await snapshot(old);
    assert.deepEqual(await ledger(old, 'booking'), (await migrations(names[1])).slice(0, 14));
    for (const [i, service] of names.entries()) {
      const output = await migrate(service, upgradeEnv);
      assert.equal(output.trim().split(/\r?\n/).length, 1);
      assert.equal((await migrate(service, upgradeEnv)).trim(), '');
      assert.deepEqual(await ledger(old, schemas[i]), await migrations(service));
    }
    assert.deepEqual(await snapshot(old), before);
    assert.deepEqual((await old.query('SELECT role,session_version FROM identity.users WHERE id=$1', [user])).rows,
      [{ role: 'CUSTOMER', session_version: 1 }]);

    await pool.query('CREATE DATABASE commerce_platform_upgrade');
    const url = configFor('commerce_platform_upgrade').url;
    const env = { ...cleanEnv, IDENTITY_DATABASE_URL: url, BOOKING_DATABASE_URL: url, NOTIFICATION_DATABASE_URL: url };
    const platform = new Pool({ connectionString: url, connectionTimeoutMillis: 10000 });
    try {
      await migrate(names[0], env);
      await migrateThrough(names[1], 5, env);
      await migrate(names[2], env);
      const room = randomUUID(), booking = randomUUID();
      await seedRoom(platform, room);
      await seedBooking(platform, booking, room, user, 12);
      const rowsBefore = (await platform.query('SELECT * FROM booking.bookings WHERE id=$1', [booking])).rows[0];
      for (const [i, service] of names.entries()) {
        await migrate(service, env);
        assert.equal((await migrate(service, env)).trim(), '');
        assert.deepEqual(await ledger(platform, schemas[i]), await migrations(service));
      }
      const { promotion_id, voucher_id, pricing_snapshot, ...saved } =
        (await platform.query('SELECT * FROM booking.bookings WHERE id=$1', [booking])).rows[0];
      assert.deepEqual(saved, rowsBefore);
      assert.deepEqual([promotion_id, voucher_id, pricing_snapshot], [null, null, null]);
      assert.equal((await platform.query("SELECT extversion FROM pg_extension WHERE extname='btree_gist'")).rowCount, 1);
      assert.equal((await platform.query(`SELECT to_regclass('booking.stays_one_active_booking_uidx') AS ix`)).rows[0].ix,
        'booking.stays_one_active_booking_uidx');
    } finally {
      await platform.end();
    }
  });
}

export async function verifyIntegratedStayBoundary({ pool, app, request, token, staff, seedRoom, seedBooking, fixtureCatalog }) {
  await runCase(['014/TC-02'], 'candidate real stay table prevents refund and checked-out service debt stays read-only', async () => {
    const owner = randomUUID(), room = randomUUID(), booking = randomUUID(), payment = randomUUID();
    await seedRoom(pool, room);
    await seedBooking(pool, booking, room, owner, 11);
    await pool.query(`INSERT INTO booking.payments(id,booking_id,user_id,provider,amount,status,idempotency_key,provider_transaction_id,paid_at)
      VALUES($1::uuid,$2,$3,'MOCK',100000,'SUCCEEDED',$1::uuid::text,$1::uuid::text,clock_timestamp())`,
    [payment, booking, owner]);
    const auth = (req) => req.set('Authorization', 'Bearer ' + token(staff, 'MANAGER'));
    const refund = () => auth(request(app).post('/api/v1/refunds/staff/payments/' + payment))
      .set('Idempotency-Key', randomUUID()).send({ reason: 'Synthetic stay boundary test' });
    const tx = await pool.connect();
    try {
      await tx.query('BEGIN');
      await tx.query('SELECT id FROM booking.bookings WHERE id=$1 FOR UPDATE', [booking]);
      await tx.query(`INSERT INTO booking.stays(booking_id,room_id,status,checked_in_by)
        VALUES($1,$2,'CHECKED_IN',$3)`, [booking, room, staff]);
      const pending = refund().then((reply) => reply);
      const waitUntil = Date.now() + 3000;
      let waiting = false;
      while (Date.now() < waitUntil && !waiting) {
        waiting = (await pool.query(`SELECT EXISTS (SELECT 1 FROM pg_stat_activity
          WHERE datname=current_database() AND wait_event_type='Lock'
            AND query LIKE 'SELECT * FROM booking.bookings WHERE id = $1 FOR UPDATE%') AS waiting`)).rows[0].waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await tx.query('COMMIT');
      assert.equal((await pending).status, 409);
      assert.ok(waiting);
    } finally {
      try { await tx.query('ROLLBACK'); } finally { tx.release(); }
    }
    await pool.query(`UPDATE booking.stays SET status='CHECKED_OUT',checked_out_at=clock_timestamp(),checked_out_by=$2
      WHERE booking_id=$1`, [booking, staff]);
    await pool.query(`INSERT INTO booking.service_orders(booking_id,service_id,user_id,service_name,quantity,unit_price,
      currency,status,version,idempotency_key,status_changed_at)
      VALUES($1,$2,$3,'CI checkout debt',1,35000,'VND','COMPLETED',3,gen_random_uuid()::text,clock_timestamp())`,
    [booking, fixtureCatalog, owner]);
    const billing = (await auth(request(app).get('/api/v1/payments/staff/bookings/' + booking + '/summary'))
      .expect(200)).body.data;
    assert.equal(billing.services.charged_amount, 35000);
    assert.equal(billing.services.paid_amount, 0);
    assert.equal(billing.totals.paid_amount, 100000);
    assert.equal(billing.totals.due_amount, 35000);
    await refund().expect(409);
    assert.deepEqual((await pool.query(`SELECT b.status,
      (SELECT count(*)::int FROM booking.refunds r WHERE r.payment_id=$2) AS refunds
      FROM booking.bookings b WHERE id=$1`, [booking, payment])).rows,
    [{ status:'CONFIRMED', refunds:0 }]);
  });
}
