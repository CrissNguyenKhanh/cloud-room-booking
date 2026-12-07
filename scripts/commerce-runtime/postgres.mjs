import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { cp, copyFile, mkdir, mkdtemp, readdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { configFor, evidence, names, Pool, requireDisposableRunner, requireService, root, runCase, temp } from './support.mjs';
import { createApp } from '../../services/booking-service/src/app.js';
import '../../services/booking-service/src/config/database.js';
import { BookingRepository } from '../../services/booking-service/src/repositories/booking-repository.js';
import { ServiceOrderRepository } from '../../services/booking-service/src/modules/commerce/service-order-repository.js';
import { ServiceOrderService } from '../../services/booking-service/src/modules/commerce/service-order-service.js';
import { ServiceOrderManagementRepository } from '../../services/booking-service/src/modules/commerce/service-order-management-repository.js';
import { ServiceOrderManagementService } from '../../services/booking-service/src/modules/commerce/service-order-management-service.js';
import { seedCatalogFixtures, assertCatalogFixtureConfig } from '../../services/booking-service/scripts/seed-service-catalog-fixtures.js';
import { verifyIntegratedMigration, verifyIntegratedStayBoundary } from './integration-postgres.mjs';
import { verifyRevenuePostgres } from './revenue-postgres.mjs';
import { verifyPromotions, verifyPromotionUpgrade } from './promotion-postgres.mjs';
import { verifyInvoices, verifyInvoiceUpgrade } from './invoice-postgres.mjs';
import { verifyRefunds, verifyRefundUpgrade } from './refund-postgres.mjs';
import { verifyTiers } from './tier-postgres.mjs';
import { verifyLoyalty } from './loyalty-postgres.mjs';
import { verifyMembership } from './membership-postgres.mjs';
import { verifyBilling } from './billing-postgres.mjs';
import { supplemental } from './supplemental.mjs';

requireDisposableRunner();
const integrated = process.env.COMMERCE_TRACK === 'candidate';
const exec = promisify(execFile);
const bookingRoot = join(root, 'services', 'booking-service');
const schemas = ['identity', 'booking', 'notification'];
const request = requireService('booking-service')('supertest');
const jwt = requireService('booking-service')('jsonwebtoken');
const bcrypt = requireService('identity-service')('bcryptjs');
const clean = configFor('commerce_clean');
const upgrade = configFor('commerce_upgrade');
const secret = () => randomBytes(32).toString('hex');
const credentials = { jwt: secret(), internal: secret(), password: secret() };
for (const value of Object.values(credentials)) console.log('::add-mask::' + value);
const environments = (url) => ({
  ...process.env, IDENTITY_DATABASE_URL: url, BOOKING_DATABASE_URL: url, NOTIFICATION_DATABASE_URL: url,
  FRONTEND_ORIGIN: 'http://127.0.0.1:5173', IDENTITY_SERVICE_URL: 'http://127.0.0.1:3001',
  NOTIFICATION_SERVICE_URL: 'http://127.0.0.1:3003', JWT_SECRET: credentials.jwt,
  JWT_ISSUER: 'commerce-runtime', JWT_AUDIENCE: 'commerce-runtime', INTERNAL_SERVICE_KEY: credentials.internal
});
const cleanEnv = environments(clean.url);
const upgradeEnv = environments(upgrade.url);
const pool = new Pool({ connectionString: clean.url, connectionTimeoutMillis: 10000, statement_timeout: 15000 });
const old = new Pool({ connectionString: upgrade.url, connectionTimeoutMillis: 10000, statement_timeout: 15000 });
const failures = [];

async function step(label, work) {
  try {
    await work();
    console.log('Executed: ' + label);
  } catch (error) {
    const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.code) ? error.code : 'ASSERTION';
    console.error(label + ': ' + code);
    failures.push(label);
    process.exitCode = 1;
  }
}

async function nodeFile(path, env, { harness = false } = {}) {
  const { stdout } = await exec(process.execPath, harness ? ['--test', '--test-reporter=tap', path] : [path], {
    cwd: root, env, timeout: 90000
  }).catch(async (error) => {
    // A failed stdout may include verbose assertions. Persist only test names and counts.
    if (harness) await saveTap(path, error.stdout ?? '');
    throw error;
  });
  if (harness) {
    await saveTap(path, stdout);
    assert.match(stdout, /^# pass 1$/m);
    assert.match(stdout, /^# skipped 0$/m);
  }
  return stdout;
}

async function saveTap(path, stdout) {
  const safe = stdout.split(/\r?\n/).filter((line) => /^(?:not )?ok \d|^# (?:tests|pass|fail|skipped|cancelled) \d+/.test(line)).join('\n');
  await writeFile(join(evidence, path.split('/').at(-1).replace(/\.js$/, '.log')), safe + '\n');
}

async function migrations(service) {
  const dir = join(root, 'services', service, 'db', 'migrations');
  return (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort();
}

async function ledger(client, schema) {
  return (await client.query(`SELECT version FROM ${schema}.schema_migrations ORDER BY version`)).rows.map(({ version }) => version);
}

async function migrate(service, env) {
  return nodeFile(`services/${service}/scripts/migrate.js`, env);
}

function migrateBookingThrough(version = 9) {
  return migrateThrough('booking-service', version, upgradeEnv);
}

async function migrateThrough(service, version, env) {
  const serviceRoot = join(root, 'services', service);
  const staged = await mkdtemp(join(temp, 'commerce-migration-prefix-'));
  await mkdir(join(staged, 'scripts'));
  await mkdir(join(staged, 'src'));
  await mkdir(join(staged, 'db/migrations'), { recursive:true });
  await copyFile(join(serviceRoot, 'package.json'), join(staged, 'package.json'));
  await copyFile(join(serviceRoot, 'scripts/migrate.js'), join(staged, 'scripts/migrate.js'));
  await cp(join(serviceRoot, 'src/config'), join(staged, 'src/config'), { recursive:true });
  await symlink(join(serviceRoot, 'node_modules'), join(staged, 'node_modules'), 'dir');
  for (const file of (await migrations(service)).slice(0,version)) {
    await copyFile(join(serviceRoot, 'db/migrations', file), join(staged, 'db/migrations', file));
  }
  return nodeFile(join(staged, 'scripts/migrate.js'), env);
}

async function migratePrefix(client, through) {
  await client.query('CREATE SCHEMA IF NOT EXISTS booking');
  await client.query('CREATE TABLE IF NOT EXISTS booking.schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const pending = (await migrations('booking-service')).slice(0, through);
  for (const file of pending) {
    if ((await ledger(client, 'booking')).includes(file)) continue;
    const connection = await client.connect();
    try {
      await connection.query('BEGIN');
      await connection.query(await readFile(join(bookingRoot, 'db', 'migrations', file), 'utf8'));
      await connection.query('INSERT INTO booking.schema_migrations(version) VALUES ($1)', [file]);
      await connection.query('COMMIT');
    } catch (error) {
      await connection.query('ROLLBACK');
      throw error;
    } finally { connection.release(); }
  }
  assert.deepEqual(await ledger(client, 'booking'), pending);
}

const fixtureCatalog = '6e1ffcda-aa3a-47b4-8611-c794b340dc32';
const customer = randomUUID();
const staff = randomUUID();
const other = randomUUID();
const tierCustomer = randomUUID();
const refundCustomer = randomUUID();
const invoiceCustomer = randomUUID();
const invoiceRoom = randomUUID();
const promotionCustomer = randomUUID();
const promotionRoom = randomUUID();
const roomId = randomUUID();
const bookings = Object.fromEntries([
  'pgPayment', 'pgOrder', 'pgManagement', 'pgAdmin', 'success', 'failure', 'retry',
  'lostSuccess', 'lostFailure', 'browserOrder', 'browserNew', 'unitSuccess', 'race', 'failOnce',
  'cancelled', 'zero', 'testInvalid', 'unitOther', 'unitPaidThenCancelled', 'labCliPending',
  'billingFree', 'billingCancelled', 'billingPaid', 'billingPending', 'billingConcurrent',
  'loyaltySuccess', 'loyaltyFailure', 'loyaltyInactive', 'loyaltyResumed',
  'tierSilver','tierGold','tierPlatinum','tierFailure','refundFull'
].map((name) => [name, randomUUID()]));

async function seedRoom(client, id) {
  await client.query(`
    INSERT INTO booking.rooms(id,name,capacity,room_number,room_type,price_per_night)
    VALUES ($1,$2,2,$2,'standard',100000)
  `, [id, 'CI-' + id.slice(0,8)]);
}

async function seedBooking(client, id, room, user, offset, status = 'CONFIRMED', amount = 100000) {
  await client.query(`
    INSERT INTO booking.bookings(id,room_id,user_id,booking_code,status,check_in_date,check_out_date,
      guests,nights,price_per_night,total_price,idempotency_key,request_hash)
    VALUES ($1::uuid,$2,$3,$4,$5,current_date+$6::int,current_date+$6::int+1,1,1,$7::int,$7::int,$1::uuid::text,'ci-fixture')
  `, [id, room, user, 'CI-' + id.slice(0,12), status, offset, amount]);
}

async function seedOrder(client, id, booking, serviceId, name, price, quantity = 1) {
  await client.query(`
    INSERT INTO booking.service_orders(id,booking_id,service_id,user_id,service_name,quantity,unit_price,currency,idempotency_key)
    VALUES ($1::uuid,$2,$3,$4,$5,$7,$6,'VND',$1::uuid::text)
  `, [id, booking, serviceId, customer, name, price, quantity]);
}

async function seedCatalog(client, env, target) {
  const connection = await client.connect();
  try {
    await seedCatalogFixtures(connection, assertCatalogFixtureConfig({
      ...env, H12_CATALOG_FIXTURE_ENABLED: 'true', H12_CATALOG_LAB_TARGET: target
    }));
  } finally { connection.release(); }
}

const modes = { [bookings.pgPayment]: 'FAIL_ONCE', [bookings.failure]: 'FAILURE',
  [bookings.retry]: 'FAIL_ONCE', [bookings.lostFailure]: 'FAIL_ONCE', [bookings.failOnce]: 'FAIL_ONCE',
  [bookings.unitPaidThenCancelled]: 'FAILURE', [bookings.labCliPending]: 'FAIL_ONCE',
  [bookings.billingPaid]: 'FAIL_ONCE', [bookings.loyaltyFailure]: 'FAILURE', [bookings.tierFailure]: 'FAILURE' };
const demo = { ...cleanEnv, PAYMENT_MOCK_DEMO_ENABLED: 'true', PAYMENT_MOCK_LAB_TARGET: clean.target,
  PAYMENT_MOCK_FIXTURES: JSON.stringify(modes) };
const harness = (file, options) => nodeFile(`services/booking-service/tests/${file}.integration.test.js`, { ...demo, ...options }, { harness: true });
const paymentQuery = async (client, id) => (await client.query(
  'SELECT id, status, amount::int, idempotency_key, paid_at FROM booking.payments WHERE booking_id=$1 ORDER BY created_at, id', [id])).rows;

try {
  const { rows: [identity] } = await pool.query('SELECT current_database() AS db, session_user AS role');
  assert.deepEqual(identity, { db: 'commerce_clean', role: 'commerce_lab' });
  await pool.query('CREATE DATABASE commerce_upgrade');
  await runCase(['H02/TC-29'], 'clean migration ledgers and safe rerun', async () => {
    for (let i = 0; i < names.length; i += 1) {
      await migrate(names[i], cleanEnv);
      const schema = schemas[i];
      assert.deepEqual(await ledger(pool, schema), await migrations(names[i]));
      assert.equal((await migrate(names[i], cleanEnv)).trim(), '');
    }
    const { rows } = await pool.query("SELECT extname FROM pg_extension WHERE extname='btree_gist'");
    assert.equal(rows.length, 1);
    const app = createApp({ pool, config: { serviceName: 'booking-service', nodeEnv: 'test' } });
    await request(app).get('/ready').expect(200);
    await seedRoom(pool, roomId);
    const loyaltyAmounts = { loyaltySuccess:25999, loyaltyFailure:100000, loyaltyInactive:30000, loyaltyResumed:40000 };
    const tierAmounts = { tierSilver:1000000, tierGold:2000000, tierPlatinum:3000000, tierFailure:7000000 };
    for (const [index, [name, id]] of Object.entries(bookings).entries()) {
      const owner = name === 'refundFull' ? refundCustomer : Object.hasOwn(tierAmounts,name) ? tierCustomer : Object.hasOwn(loyaltyAmounts,name) ? other : customer;
      await seedBooking(pool, id, roomId, owner, 10 + 3 * index, name === 'cancelled' ? 'CANCELLED' : 'CONFIRMED',
        name === 'refundFull' ? 1000000 : name === 'zero' ? 0 : (tierAmounts[name] ?? loyaltyAmounts[name] ?? 100000));
    }
    const { loadConfig } = await import('../../services/booking-service/src/config/env.js');
    const real = createApp({ pool, config: loadConfig(demo) });
    const token = jwt.sign({ role: 'USER', status: 'ACTIVE' }, credentials.jwt, {
      subject: customer, issuer: demo.JWT_ISSUER, audience: demo.JWT_AUDIENCE, expiresIn: '2m'
    });
    await request(real).post(`/api/v1/bookings/${bookings.unitSuccess}/payments`)
      .set('Authorization', 'Bearer ' + token).set('Idempotency-Key', 'ci-clean-success').send({ provider: 'MOCK' }).expect(201);
    const rowsPaid = await paymentQuery(pool, bookings.unitSuccess);
    assert.equal(rowsPaid.length, 1);
    assert.equal(rowsPaid[0].status, 'SUCCEEDED');
    assert.equal(rowsPaid[0].amount, 100000);
  });

  await runCase(['H12/TC-16'], 'clean catalog endpoint before any fixture', async () => {
    const app = createApp({ pool, config: { serviceName: 'booking-service', nodeEnv: 'test' } });
    assert.match((await ledger(pool, 'booking'))[5], /^006_/);
    await request(app).get('/api/v1/services').expect(200, { data: [] });
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM booking.hotel_services')).rows[0].n, 0);
  });
  await runCase(['H12/TC-22'], 'H12 real PostgreSQL harness: same-name ordering and fixture rerun', () =>
    harness('service-catalog', { H12_CATALOG_PG_ENABLED: 'true', H12_CATALOG_EXPECT_EMPTY: 'true',
      H12_CATALOG_FIXTURE_ENABLED: 'true', H12_CATALOG_LAB_TARGET: clean.target }));

  const oldRoom = randomUUID(), oldBooking = randomUUID(), oldOrder = randomUUID(), priorService = randomUUID();
  let baselinePayment, baselineOrder;
  await runCase(['H02/TC-30'], 'upgrade 001–003 to 005 preserves fixture and ledger', async () => {
    for (const file of (await migrations('booking-service')).slice(0,3)) {
      const { stdout } = await exec('git',['show',`e49f53a:services/booking-service/db/migrations/${file}`],{cwd:root});
      assert.equal(await readFile(join(bookingRoot,'db','migrations',file),'utf8'),stdout);
    }
    await migratePrefix(old, 3);
    await seedRoom(old, oldRoom);
    await seedBooking(old, oldBooking, oldRoom, customer, 9);
    await old.query(`INSERT INTO booking.payments(booking_id,user_id,provider,amount,currency,status,idempotency_key,paid_at,provider_transaction_id)
      VALUES ($1,$2,'MOCK',100000,'VND','SUCCEEDED','ci-upgrade-key',now(),'MOCK-UPGRADE')`, [oldBooking, customer]);
    baselinePayment = await paymentQuery(old, oldBooking);
    await migratePrefix(old, 5);
    assert.deepEqual(await paymentQuery(old, oldBooking), baselinePayment);
    await migratePrefix(old, 5);
  });
  await runCase(['H12/TC-17'], 'upgrade 005 to 006 and preserve existing fixture', async () => {
    assert.equal((await ledger(old, 'booking')).length, 5);
    await migratePrefix(old, 6);
    assert.deepEqual(await paymentQuery(old, oldBooking), baselinePayment);
    assert.equal((await old.query('SELECT total_price::int AS total FROM booking.bookings WHERE id=$1', [oldBooking])).rows[0].total, 100000);
    await migratePrefix(old, 6);
  });
  await runCase(['003/TC-16'], 'upgrade 006 to 007 and verify references and quantity constraints', async () => {
    assert.match((await ledger(pool, 'booking'))[6], /^007_/);
    await migratePrefix(old, 7);
    await migratePrefix(old, 7);
    await old.query("INSERT INTO booking.hotel_services(id,name,description,price,currency,status) VALUES ($1,'008 fixture','Synthetic',90000,'VND','AVAILABLE')", [priorService]);
    await assert.rejects(seedOrder(old, randomUUID(), randomUUID(), priorService, 'Missing booking', 90000), { code: '23503' });
    await assert.rejects(old.query(`INSERT INTO booking.service_orders(booking_id,service_id,user_id,service_name,quantity,unit_price,currency,idempotency_key)
      VALUES ($1,$2,$3,'Invalid',11,90000,'VND','invalid-quantity')`, [oldBooking, priorService, customer]), { code: '23514' });
    await seedOrder(old, oldOrder, oldBooking, priorService, '008 fixture', 90000);
    baselineOrder = (await old.query('SELECT id,service_name,quantity,unit_price,total_amount FROM booking.service_orders WHERE id=$1', [oldOrder])).rows[0];
    assert.deepEqual(await paymentQuery(old, oldBooking), baselinePayment);
  });
  await runCase(['004/TC-13'], 'upgrade 007 to 008 and verify allowed audit plus constraints', async () => {
    assert.match((await ledger(pool, 'booking'))[7], /^008_/);
    await migratePrefix(old, 8);
    await migratePrefix(old, 8);
    const management = new ServiceOrderManagementService(new ServiceOrderManagementRepository(old), new BookingRepository(old));
    const row = await management.detail(oldOrder);
    assert.equal(row.version, 0);
    assert.equal(row.status, 'PLACED');
    await assert.rejects(old.query(`INSERT INTO booking.service_order_transitions
      (order_id,from_status,to_status,from_version,actor_user_id,reason,changed_at,idempotency_key)
      VALUES ($1,'PLACED','COMPLETED',0,$2,NULL,now(),'invalid-transition')`, [oldOrder, staff]), { code: '23514' });
    const changed = await management.transition(oldOrder, staff, 'ci-008-accept', { status: 'CONFIRMED', expected_version: 0 });
    assert.equal(changed.event.actor_user_id, staff);
    assert.equal((await management.detail(oldOrder)).history.length, 1);
  });
  await runCase(['005/TC-09'], 'upgrade 008 to 009 through production runner, rerun and verify snapshots', async () => {
    assert.match((await ledger(pool, 'booking'))[8], /^009_/);
    assert.equal((await ledger(old, 'booking')).length, 8);
    assert.match(await migrateBookingThrough(), /009_service_catalog_administration\.sql/);
    assert.equal((await migrateBookingThrough()).trim(), '');
    const { rows: [service] } = await old.query(
      'SELECT version::int AS version, updated_at, updated_by FROM booking.hotel_services WHERE id=$1', [priorService]);
    assert.deepEqual(service, { version: 0, updated_at: null, updated_by: null });
    assert.deepEqual((await old.query('SELECT id,service_name,quantity,unit_price,total_amount FROM booking.service_orders WHERE id=$1', [oldOrder])).rows[0], baselineOrder);
    assert.deepEqual(await paymentQuery(old, oldBooking), baselinePayment);
    assert.deepEqual(await ledger(old, 'booking'), (await migrations('booking-service')).slice(0,9));
  });

  await runCase(['007/TC-06'], '010 clean and 009 upgrade verify ledger, safe rerun, constraints and preserved Commerce data', async () => {
    const booking = await migrations('booking-service');
    assert.deepEqual(await ledger(pool, 'booking'), booking);
    assert.deepEqual(await ledger(old, 'booking'), booking.slice(0,9));
    assert.equal((await old.query("SELECT to_regclass('booking.memberships') AS relation")).rows[0].relation,null);
    const upgraded = (await migrateBookingThrough(10)).trim().split(/\r?\n/).map(JSON.parse);
    assert.deepEqual(upgraded.map((item) => item.version),['010_memberships.sql']);
    assert.deepEqual(await ledger(old, 'booking'),booking.slice(0,10));
    assert.equal((await migrateBookingThrough(10)).trim(),'');
    assert.equal((await migrate('booking-service', cleanEnv)).trim(),'');
    const { rows: [member] } = await old.query(
      'INSERT INTO booking.memberships(user_id) VALUES($1) RETURNING id,membership_code,status,version,joined_at,updated_at',[customer]);
    assert.equal(member.membership_code,'CS-' + member.id.replaceAll('-','').toUpperCase());
    assert.equal(member.status,'ACTIVE');
    assert.equal(member.version,0);
    assert.deepEqual(member.joined_at,member.updated_at);
    await assert.rejects(old.query('INSERT INTO booking.memberships(user_id) VALUES($1)',[customer]),{code:'23505'});
    await assert.rejects(old.query("UPDATE booking.memberships SET status='INVALID' WHERE id=$1",[member.id]),{code:'23514'});
    await assert.rejects(old.query('UPDATE booking.memberships SET version=-1 WHERE id=$1',[member.id]),{code:'23514'});
    const constraints = await old.query(`SELECT pg_get_constraintdef(oid) AS def
      FROM pg_constraint WHERE conrelid='booking.memberships'::regclass`);
    for (const field of ['user_id','membership_code']) {
      assert.ok(constraints.rows.some(({def}) => def === `UNIQUE (${field})`));
    }
    assert.equal(constraints.rows.some(({def}) => def.startsWith('FOREIGN KEY')),false);
    assert.deepEqual(await paymentQuery(old, oldBooking),baselinePayment);
    assert.deepEqual((await old.query('SELECT id,service_name,quantity,unit_price,total_amount FROM booking.service_orders WHERE id=$1',
      [oldOrder])).rows[0],baselineOrder);
    assert.deepEqual((await old.query('SELECT id,membership_code,status,version,joined_at,updated_at FROM booking.memberships WHERE id=$1',
      [member.id])).rows[0],member);
  });

  await runCase(['008/TC-08'], '011 clean and 010 upgrade preserve Commerce data, keep empty ledger and safely rerun', async () => {
    const entries = await migrations('booking-service');
    assert.deepEqual(await ledger(pool,'booking'),entries);
    assert.deepEqual(await ledger(old,'booking'),entries.slice(0,10));
    const snapshot = () => old.query(`SELECT
      (SELECT jsonb_agg(to_jsonb(b) ORDER BY id) FROM booking.bookings b) AS bookings,
      (SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM booking.payments p) AS payments,
      (SELECT jsonb_agg(to_jsonb(o) ORDER BY id) FROM booking.service_orders o) AS orders,
      (SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM booking.memberships m) AS members`).then(({rows}) => rows[0]);
    await old.query("UPDATE booking.memberships SET version=5, status='ACTIVE' WHERE user_id=$1",[customer]);
    const before = await snapshot();
    assert.equal(before.members[0].version,5);
    assert.match(before.members[0].membership_code,/^CS-[0-9A-F]{32}$/);
    assert.equal(before.payments[0].status,'SUCCEEDED');
    const upgraded = (await migrateBookingThrough(11)).trim().split(/\r?\n/).map(JSON.parse);
    assert.deepEqual(upgraded.map(({version}) => version),['011_loyalty_points.sql']);
    assert.deepEqual(await ledger(old,'booking'),entries.slice(0,11));
    for (const db of [pool,old]) {
      assert.equal((await db.query('SELECT count(*)::int AS n FROM booking.loyalty_point_transactions')).rows[0].n,0);
    }
    assert.equal((await migrateBookingThrough(11)).trim(),'');
    assert.equal((await migrate('booking-service',cleanEnv)).trim(),'');
    assert.deepEqual(await snapshot(),before);
  });

  await verifyRefundUpgrade({
    old, pool, customer, seedRoom, seedBooking, ledger, migrations,
    migrateBoth: async () => [
      await migrateBookingThrough(12),
      await migrate('booking-service',cleanEnv),
      await migrateBookingThrough(12),
    ],
  });

  await seedRoom(pool,invoiceRoom);
  await pool.query('UPDATE booking.rooms SET price_per_night=1000000 WHERE id=$1',[invoiceRoom]);
  await seedRoom(pool,promotionRoom);
  await pool.query('UPDATE booking.rooms SET price_per_night=1000000 WHERE id=$1',[promotionRoom]);
  const accountHash = await bcrypt.hash(credentials.password, 4);
  const customerRole = integrated ? 'CUSTOMER' : 'USER';
  await pool.query(`INSERT INTO identity.users(id,email,password_hash,full_name,role)
    VALUES ($1,'customer@example.test',$4,'Commerce Customer',$9),
    ($2,'staff@example.test',$4,'Commerce Staff','ADMIN'),
    ($3,'other@example.test',$4,'Commerce Other',$9),
    ($5,'tier@example.test',$4,'Tier Customer',$9),
    ($6,'refund@example.test',$4,'Refund Customer',$9),
    ($7,'invoice@example.test',$4,'Invoice Customer',$9),
    ($8,'promotion@example.test',$4,'Promotion Customer',$9)`, [customer, staff, other, accountHash,tierCustomer,refundCustomer,invoiceCustomer,promotionCustomer,customerRole]);
  await seedCatalog(pool, cleanEnv, clean.target);
  const managed = randomUUID();
  await seedOrder(pool, managed, bookings.pgManagement, fixtureCatalog, 'Management fixture', 120000);
  await writeFile(join(temp, 'commerce-browser-fixture.json'),
    JSON.stringify({ credentials, bookings, modes, customer, staff, other, tierCustomer, refundCustomer, invoiceCustomer, invoiceRoom, promotionCustomer, promotionRoom, fixtureCatalog, cleanEnv: {
      IDENTITY_DATABASE_URL: clean.url, BOOKING_DATABASE_URL: clean.url, NOTIFICATION_DATABASE_URL: clean.url,
      PAYMENT_MOCK_LAB_TARGET: clean.target
    } }), { mode: 0o600 });
  await step('H02 payment-recovery integration harness', () => harness('payment-recovery', {
    H02_PAYMENT_PG_ENABLED: 'true', H02_PAYMENT_PG_BOOKING_ID: bookings.pgPayment }));
  await runCase(['003/TC-17'], '003 PostgreSQL order idempotency harness', () => harness('service-orders', {
    SERVICE_ORDER_PG_ENABLED: 'true', SERVICE_ORDER_TEST_TARGET: clean.target, SERVICE_ORDER_TEST_BOOKING_ID: bookings.pgOrder,
    SERVICE_ORDER_TEST_SERVICE_ID: fixtureCatalog }));
  await step('004 PostgreSQL management concurrency harness', () => harness('service-order-management', {
    SERVICE_ORDER_MANAGEMENT_PG_ENABLED: 'true', SERVICE_ORDER_MANAGEMENT_TEST_TARGET: clean.target,
    SERVICE_ORDER_MANAGEMENT_TEST_ORDER_ID: managed, SERVICE_ORDER_MANAGEMENT_TEST_ACTOR_ID: staff }));
  await runCase(['005/TC-10'], '005 PostgreSQL optimistic-update and lock harness', () => harness('service-catalog-admin', {
    SERVICE_CATALOG_ADMIN_PG_ENABLED: 'true', SERVICE_CATALOG_ADMIN_TEST_TARGET: clean.target,
    SERVICE_CATALOG_ADMIN_TEST_BOOKING_ID: bookings.pgAdmin, SERVICE_CATALOG_ADMIN_TEST_ACTOR_ID: staff }));

  const { loadConfig } = await import('../../services/booking-service/src/config/env.js');
  const real = createApp({ pool, config: loadConfig(demo) });
  const token = (sub, role = 'USER', expiresIn = '2m') => jwt.sign({ role, status: 'ACTIVE' }, credentials.jwt, {
    subject: sub, issuer: demo.JWT_ISSUER, audience: demo.JWT_AUDIENCE, expiresIn
  });
  const post = (id, key, auth = token(customer), body = { provider: 'MOCK' }) =>
    request(real).post(`/api/v1/bookings/${id}/payments`).set('Authorization', 'Bearer ' + auth)
      .set('Idempotency-Key', key).send(body);
  const get = (id, auth) => request(real).get(`/api/v1/bookings/${id}/payment`).set('Authorization', 'Bearer ' + auth);
  await step('prepare cancelled booking with a genuine failed payment', async () => {
    const failed = await post(bookings.unitPaidThenCancelled,'ci-cancelled-original').expect(201);
    assert.equal(failed.body.data.status,'FAILED');
    await request(real).post(`/api/v1/bookings/${bookings.unitPaidThenCancelled}/cancel`)
      .set('Authorization','Bearer ' + token(customer)).send({ reason:'CI synthetic cancellation' }).expect(200);
  });
  await runCase(['H02/TC-02','H02/TC-20'], 'payment success, GET and additional key preserve one paid row', async () => {
    const paid = await post(bookings.testInvalid, 'ci-pay-success').expect(201);
    const read = await get(bookings.testInvalid, token(customer)).expect(200);
    assert.equal(paid.body.data.status, 'SUCCEEDED');
    assert.equal(paid.body.data.id, read.body.data.id);
    assert.equal(paid.body.data.amount, 100000);
    const again = await post(bookings.testInvalid, 'ci-paid-other-key').expect(200);
    assert.equal(again.body.data.id, read.body.data.id);
    assert.equal(again.headers['idempotency-replayed'], undefined);
    const rows = await paymentQuery(pool, bookings.testInvalid);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].idempotency_key, 'ci-pay-success');
    assert.ok(rows[0].paid_at);
  });
  await runCase(['H02/TC-17'], 'missing, expired and foreign JWT preserve payment table', async () => {
    await request(real).get(`/api/v1/bookings/${bookings.unitOther}/payment`).expect(401);
    await request(real).post(`/api/v1/bookings/${bookings.unitOther}/payments`).send({ provider: 'MOCK' }).expect(401);
    await get(bookings.unitOther, token(customer, 'USER', -1)).expect(401);
    await post(bookings.unitOther, 'ci-expired-key', token(customer,'USER',-1)).expect(401);
    for (const response of [
      await get(bookings.unitOther, token(other)).expect(404),
      await post(bookings.unitOther, 'ci-nonowner-key', token(other)).expect(404)
    ]) assert.equal(response.body.error.code, 'BOOKING_NOT_FOUND');
    assert.deepEqual(await paymentQuery(pool, bookings.unitOther), []);
  });
  await runCase(['H02/TC-21'], 'payment client validation and zero amount cannot persist', async () => {
    for (const argument of [{ amount: 1 }, { currency: 'USD' }, { scenario: 'FAILURE' }, { provider: 'UNKNOWN' }]) {
      await post(bookings.unitOther, 'ci-invalid-amount', token(customer), argument).expect(400);
    }
    await post('invalid-uuid', 'ci-valid-key').expect(400);
    await post(bookings.unitOther, 'bad').expect(400);
    const denied = await post(bookings.zero, 'ci-zero-amount').expect(409);
    assert.equal(denied.body.error.code, 'BOOKING_NOT_PAYABLE');
    assert.deepEqual(await paymentQuery(pool, bookings.unitOther), []);
    assert.deepEqual(await paymentQuery(pool, bookings.zero), []);
  });
  await runCase(['H12/TC-10'], 'catalog read-only public namespace retains rows', async () => {
    const catalogState = () => pool.query(`SELECT id,xmin::text AS row_version,to_jsonb(s) AS row
      FROM booking.hotel_services s ORDER BY id`).then(({rows}) => rows);
    const original = await catalogState();
    const before = await request(real).get('/api/v1/services').expect(200);
    assert.ok(before.body.data.length >= 2);
    for (const method of ['post','put','patch','delete']) {
      await request(real)[method]('/api/v1/services').set('Authorization','Bearer ' + token(staff,'ADMIN'))
        .send({ name: 'Mutation probe fixture' }).expect(404);
    }
    const after = await request(real).get('/api/v1/services').expect(200);
    assert.deepEqual(after.body, before.body);
    assert.deepEqual(await catalogState(),original);
    for (const item of after.body.data) assert.deepEqual(Object.keys(item).sort(),
      ['availability_status','currency','description','id','image_url','name','price_amount']);
  });
  await step('H12-CR-01 ordering authorization and eligibility against PostgreSQL', async () => {
    const counts = () => pool.query(`SELECT
      (SELECT count(*)::int FROM booking.service_orders) AS orders,
      (SELECT count(*)::int FROM booking.payments) AS payments`).then(({rows}) => rows[0]);
    const before = await counts();
    const createOrder = (booking, auth) => {
      const operation = request(real).post('/api/v1/services/orders').set('Idempotency-Key','ci-catalog-scope-guard');
      if (auth) operation.set('Authorization','Bearer ' + auth);
      return operation.send({booking_id:booking,service_id:fixtureCatalog,quantity:1});
    };
    await createOrder(bookings.browserOrder).expect(401);
    await createOrder(bookings.browserOrder,token(staff,'RECEPTIONIST')).expect(403);
    assert.equal((await createOrder(bookings.browserOrder,token(other)).expect(404)).body.error.code,'BOOKING_NOT_FOUND');
    assert.equal((await createOrder(bookings.cancelled,token(customer)).expect(409)).body.error.code,'BOOKING_NOT_ELIGIBLE');
    assert.deepEqual(await counts(),before);
  });
  await supplemental({ pool, clean, demo, app: real, request, token, customer, staff, other, roomId, bookings,
    seeds: { seedRoom, seedBooking, seedOrder }, paymentQuery, post, get, config: loadConfig(demo), fixtureCatalog });
  await verifyBilling({ pool, app: real, request, token, customer, staff, other, bookings, fixtureCatalog, seedOrder, post });
  await verifyMembership({ pool, request, token, config:loadConfig(demo), staff });
  await verifyLoyalty({ pool, app:real, request, token, staff, seedRoom, seedBooking, fixtureCatalog });
  await verifyTiers({pool,app:real,request,token,staff,seedRoom,seedBooking,seedOrder,fixtureCatalog});
  await verifyRefunds({pool,app:real,request,token,staff,other,seedRoom,seedBooking,fixtureCatalog});
  await verifyInvoices({pool,app:real,request,token,staff,other,seedRoom,seedBooking});
  await verifyInvoiceUpgrade({
    old, pool, oldApp:createApp({pool:old,config:loadConfig(demo)}), request, token, staff, customer, ledger, migrations,
    migrateBoth: async () => [
      await migrateBookingThrough(13),
      await migrate('booking-service',cleanEnv),
      await migrateBookingThrough(13),
    ],
  });
  // PG harness authenticates with signed synthetic JWTs. Browser uses the real Identity service.
  const identityClient={assertActive:async()=>{}};
  const promotionApp=createApp({pool,config:loadConfig(demo),identityClient});
  const oldPromotionApp=createApp({pool:old,config:loadConfig(demo),identityClient});
  await verifyPromotions({pool,app:promotionApp,request,token,staff,customer:randomUUID(),seedRoom,seedBooking});
  await verifyPromotionUpgrade({
    old,pool,oldApp:oldPromotionApp,request,token,customer,ledger,migrations,
    migrateBoth:async()=>[
      await migrateBookingThrough(14),
      await migrate('booking-service',cleanEnv),
      await migrateBookingThrough(14),
    ],
  });
  await verifyRevenuePostgres({ pool, app: real, config: loadConfig(demo), request, token, staff, seedRoom, fixtureCatalog });
  if (integrated) {
    await verifyIntegratedMigration({ pool, old, cleanEnv, upgradeEnv, migrate, migrateThrough, ledger, migrations, seedRoom, seedBooking });
    await verifyIntegratedStayBoundary({ pool, app: real, request, token, staff, seedRoom, seedBooking, fixtureCatalog });
  }
} finally {
  await Promise.all([pool.end(), old.end()]);
}
if (failures.length) console.error('Harness failures: ' + failures.join(', '));
