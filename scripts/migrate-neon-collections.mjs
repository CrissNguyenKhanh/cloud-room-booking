#!/usr/bin/env node
/**
 * Safe Neon PostgreSQL migration runner for Thach V2 customer collection migration 018.
 *
 * Modes:
 *   --inspect / --dry-run (default): Read-only inspection + migration/grant plan (zero DDL).
 *   --apply                        : Applies 018_customer_room_collections.sql transactionally as owner,
 *                                    records the version in booking.schema_migrations, grants minimal DML
 *                                    privileges on the two new tables to booking_app, and verifies counts.
 *
 * Required env vars:
 *   CLOUDSTAY_OWNER_DATABASE_URL   : postgresql://neondb_owner:...@<host>/neondb?sslmode=require
 *   CONFIRM_CLOUDSTAY_DB_HOST      : Required for --apply; must match URL hostname exactly.
 *
 * Local QA override (NEVER use against production):
 *   ALLOW_LOCAL_DRY_RUN=true       : Allows localhost/127.0.0.1 without sslmode=require.
 */

import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const BOOKING_SERVICE_DIR = path.join(REPO_ROOT, 'services', 'booking-service');
const MIGRATIONS_DIR = path.join(BOOKING_SERVICE_DIR, 'db', 'migrations');

const requireFromBooking = createRequire(path.join(BOOKING_SERVICE_DIR, 'package.json'));
const pg = requireFromBooking('pg');

const FORBIDDEN_HOST_SUBSTRINGS = ['ep-blue-lake-azqlt1vk', 'miro'];
const ALLOWED_CLOUDSTAY_HOSTS = new Set([
  'ep-dawn-bonus-b4jhs6ox-pooler.c-6.us-east-2.aws.neon.tech',
  'ep-dawn-bonus-b4jhs6ox.c-6.us-east-2.aws.neon.tech',
]);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'postgres', 'host.docker.internal']);

const PREREQUISITE_MIGRATIONS = [
  '001_create_booking_schema.sql',
  '002_hotel_booking.sql',
  '003_payments.sql',
  '004_room_media.sql',
  '005_reviews.sql',
  '006_operations_foundation.sql',
  '007_operations_stay_checkout_outbox_event.sql',
  '008_operations_maintenance_requests_logs.sql',
  '009_hotel_services.sql',
  '010_service_orders.sql',
  '011_service_order_management.sql',
  '012_service_catalog_administration.sql',
  '013_memberships.sql',
  '014_loyalty_points.sql',
  '015_refunds.sql',
  '016_invoices.sql',
  '017_vouchers_promotions.sql',
];

const TARGET_MIGRATION = '018_customer_room_collections.sql';
const EXPECTED_NEW_TABLES = ['room_wishlist', 'recently_viewed_rooms'];
const EXPECTED_NEW_INDEXES = ['room_wishlist_user_created_idx', 'recently_viewed_rooms_user_viewed_idx'];
const PRESERVED_COUNT_TABLES = [
  ['booking', 'rooms'],
  ['booking', 'bookings'],
  ['booking', 'payments'],
  ['booking', 'room_media'],
  ['booking', 'reviews'],
  ['booking', 'outbox_events'],
  ['booking', 'hotel_services'],
  ['booking', 'memberships'],
  ['booking', 'promotions'],
];

const cliArgs = new Set(process.argv.slice(2));
if (cliArgs.has('--help') || cliArgs.has('-h')) {
  console.log(`Usage:
  node scripts/migrate-neon-collections.mjs --inspect
  node scripts/migrate-neon-collections.mjs --dry-run
  node scripts/migrate-neon-collections.mjs --apply

Environment:
  CLOUDSTAY_OWNER_DATABASE_URL  Owner connection URL (user=neondb_owner, db=neondb, sslmode=require)
  CONFIRM_CLOUDSTAY_DB_HOST     Exact hostname confirmation (required for --apply)
  ALLOW_LOCAL_DRY_RUN=true      Optional override for local Docker/PostgreSQL QA only
`);
  process.exit(0);
}

if (cliArgs.has('--apply') && (cliArgs.has('--inspect') || cliArgs.has('--dry-run'))) {
  console.error('Cannot combine --apply with --inspect or --dry-run.');
  process.exit(1);
}

const isApply = cliArgs.has('--apply');
const allowLocal = process.env.ALLOW_LOCAL_DRY_RUN === 'true';
const rawUrl = process.env.CLOUDSTAY_OWNER_DATABASE_URL?.trim();
if (!rawUrl) {
  console.error('CLOUDSTAY_OWNER_DATABASE_URL is required.');
  process.exit(1);
}

let parsedUrl;
try {
  parsedUrl = new URL(rawUrl);
} catch {
  console.error('Invalid CLOUDSTAY_OWNER_DATABASE_URL.');
  process.exit(1);
}

const host = parsedUrl.hostname.toLowerCase();
const dbName = decodeURIComponent(parsedUrl.pathname.slice(1));
const role = decodeURIComponent(parsedUrl.username);
const isLocal = LOCAL_HOSTS.has(host);

if (!['postgres:', 'postgresql:'].includes(parsedUrl.protocol)) {
  console.error('Invalid database protocol.');
  process.exit(1);
}
if (FORBIDDEN_HOST_SUBSTRINGS.some((forbidden) => host.includes(forbidden))) {
  console.error(`Refusing to run against forbidden host pattern: ${host}`);
  process.exit(1);
}
if (!isLocal) {
  if (!ALLOWED_CLOUDSTAY_HOSTS.has(host)) {
    console.error(`Refusing unapproved CloudStay host: ${host}`);
    process.exit(1);
  }
  if (parsedUrl.searchParams.get('sslmode') !== 'require') {
    console.error('Production Neon URL must set sslmode=require.');
    process.exit(1);
  }
  if (dbName !== 'neondb') {
    console.error(`Expected CloudStay database "neondb", got "${dbName}".`);
    process.exit(1);
  }
  if (role !== 'neondb_owner') {
    console.error(`Expected owner role "neondb_owner", got "${role}".`);
    process.exit(1);
  }
} else if (!allowLocal) {
  console.error('Local database target requires ALLOW_LOCAL_DRY_RUN=true.');
  process.exit(1);
}

if (isApply) {
  const confirmedHost = process.env.CONFIRM_CLOUDSTAY_DB_HOST?.trim().toLowerCase();
  if (!confirmedHost || confirmedHost !== host) {
    console.error(`CONFIRM_CLOUDSTAY_DB_HOST must match target hostname "${host}" for --apply.`);
    process.exit(1);
  }
}

async function readBaselineCounts(client) {
  const counts = {};
  for (const [schema, table] of PRESERVED_COUNT_TABLES) {
    const exists = await client.query('SELECT to_regclass($1) AS rel', [`${schema}.${table}`]);
    if (!exists.rows[0].rel) {
      counts[`${schema}.${table}`] = null;
      continue;
    }
    const { rows } = await client.query(`SELECT count(*)::int AS count FROM ${schema}.${table}`);
    counts[`${schema}.${table}`] = rows[0].count;
  }
  return counts;
}

const client = new pg.Client({ connectionString: rawUrl });
try {
  await client.connect();
  const { rows: [conn] } = await client.query('SELECT current_database() AS db, current_user AS role');
  const { rows: appliedRows } = await client.query('SELECT version FROM booking.schema_migrations ORDER BY version');
  const applied = new Set(appliedRows.map((r) => r.version));

  const missingPrereqs = PREREQUISITE_MIGRATIONS.filter((v) => !applied.has(v));
  if (missingPrereqs.length > 0) {
    console.error(`Missing prerequisite migrations: ${missingPrereqs.join(', ')}`);
    process.exit(1);
  }

  const { rows: [roomsOwner] } = await client.query(`
    SELECT tableowner FROM pg_tables WHERE schemaname = 'booking' AND tablename = 'rooms'
  `);
  const needsApply = !applied.has(TARGET_MIGRATION);
  const beforeCounts = await readBaselineCounts(client);

  if (!isApply) {
    const { rows: appRole } = await client.query(`SELECT 1 FROM pg_roles WHERE rolname = 'booking_app'`);
    console.log(JSON.stringify({
      mode: 'DRY_RUN',
      target: { database: conn.db, role: conn.role, host },
      roomsTableOwner: roomsOwner?.tableowner ?? null,
      bookingAppExists: appRole.length === 1,
      alreadyApplied: [...applied],
      willApplyMigrations: needsApply ? [TARGET_MIGRATION] : [],
      plannedTables: EXPECTED_NEW_TABLES.map((t) => `booking.${t}`),
      plannedGrants: appRole.length === 1
        ? EXPECTED_NEW_TABLES.map((t) => `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE booking.${t} TO booking_app`)
        : [],
      beforeCounts,
    }, null, 2));
    process.exit(0);
  }

  let appliedNow = [];
  if (needsApply) {
    const sql = await fs.readFile(path.join(MIGRATIONS_DIR, TARGET_MIGRATION), 'utf8');
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('INSERT INTO booking.schema_migrations (version) VALUES ($1)', [TARGET_MIGRATION]);
      await client.query('GRANT USAGE ON SCHEMA booking TO booking_app');
      await client.query('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE booking.room_wishlist, booking.recently_viewed_rooms TO booking_app');
      await client.query('COMMIT');
      appliedNow = [TARGET_MIGRATION];
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  } else {
    // Ensure grants are converged on rerun without altering schemas or data.
    await client.query('BEGIN');
    try {
      await client.query('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE booking.room_wishlist, booking.recently_viewed_rooms TO booking_app');
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }

  const { rows: tables } = await client.query(`
    SELECT tablename, tableowner FROM pg_tables
    WHERE schemaname = 'booking' AND tablename = ANY($1::text[]) ORDER BY tablename
  `, [EXPECTED_NEW_TABLES]);
  const { rows: indexes } = await client.query(`
    SELECT indexname FROM pg_indexes
    WHERE schemaname = 'booking' AND indexname = ANY($1::text[]) ORDER BY indexname
  `, [EXPECTED_NEW_INDEXES]);
  const afterCounts = await readBaselineCounts(client);

  console.log(JSON.stringify({
    mode: 'APPLIED',
    target: { database: conn.db, role: conn.role, host },
    appliedNow,
    verifiedTables: tables,
    verifiedIndexes: indexes.map((r) => r.indexname),
    beforeCounts,
    afterCounts,
  }, null, 2));
} finally {
  await client.end();
}
