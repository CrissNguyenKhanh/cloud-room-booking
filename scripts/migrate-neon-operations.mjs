#!/usr/bin/env node
/**
 * Safe Neon PostgreSQL migration runner for Operations migrations 006–008.
 *
 * Modes:
 *   --inspect / --dry-run (default): Read-only inspection + migration/grant plan (zero DDL).
 *   --apply                        : Applies pending 006–008 migrations transactionally as neondb_owner,
 *                                    records each version in booking.schema_migrations, grants runtime
 *                                    privileges to booking_app, and verifies constraints/indexes/counts.
 *
 * Required env vars:
 *   CLOUDSTAY_OWNER_DATABASE_URL   : postgresql://neondb_owner:...@<host>/neondb?sslmode=require
 *   CONFIRM_CLOUDSTAY_DB_HOST      : Required for --apply; must match URL hostname exactly.
 *
 * Local test override (NEVER use against production):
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

const FORBIDDEN_HOST_SUBSTRINGS = ['ep-blue-lake-azqlt1vk'];
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'postgres', 'host.docker.internal']);

const PREREQUISITE_MIGRATIONS = [
  '001_create_booking_schema.sql',
  '002_hotel_booking.sql',
  '003_payments.sql',
  '004_room_media.sql',
  '005_reviews.sql',
];

const TARGET_MIGRATIONS = [
  '006_operations_foundation.sql',
  '007_operations_stay_checkout_outbox_event.sql',
  '008_operations_maintenance_requests_logs.sql',
];

const EXPECTED_NEW_TABLES = [
  'stays',
  'room_operation_statuses',
  'housekeeping_tasks',
  'maintenance_requests',
  'stay_requests',
  'operation_logs',
];

const EXPECTED_NEW_INDEXES = [
  'stays_one_active_booking_uidx',
  'stays_one_active_room_uidx',
  'stays_status_idx',
  'housekeeping_tasks_status_due_idx',
  'housekeeping_tasks_assigned_idx',
  'maintenance_requests_room_status_idx',
  'maintenance_requests_block_dates_idx',
  'stay_requests_booking_created_idx',
  'stay_requests_status_category_room_idx',
  'operation_logs_created_idx',
  'operation_logs_entity_idx',
  'operation_logs_room_idx',
];

const PRESERVED_COUNT_TABLES = [
  ['booking', 'rooms'],
  ['booking', 'bookings'],
  ['booking', 'payments'],
  ['booking', 'room_media'],
  ['booking', 'reviews'],
  ['booking', 'outbox_events'],
  ['identity', 'users'],
  ['notification', 'notifications'],
];

const cliArgs = new Set(process.argv.slice(2));
if (cliArgs.has('--help') || cliArgs.has('-h')) {
  console.log(`Usage:
  node scripts/migrate-neon-operations.mjs --inspect
  node scripts/migrate-neon-operations.mjs --dry-run
  node scripts/migrate-neon-operations.mjs --apply

Environment:
  CLOUDSTAY_OWNER_DATABASE_URL  Owner connection URL (user=neondb_owner, db=neondb, sslmode=require)
  CONFIRM_CLOUDSTAY_DB_HOST     Exact hostname confirmation (required for --apply)
  ALLOW_LOCAL_DRY_RUN=true      Optional override for local Docker Postgres simulation only
`);
  process.exit(0);
}

if (cliArgs.has('--apply') && (cliArgs.has('--inspect') || cliArgs.has('--dry-run'))) {
  console.error('ERROR: Cannot combine --apply with --inspect or --dry-run.');
  process.exit(1);
}

const mode = cliArgs.has('--apply') ? 'apply' : 'dry-run';
const allowLocalDryRun = process.env.ALLOW_LOCAL_DRY_RUN === 'true';

function parseAndValidateOwnerUrl(rawUrl) {
  if (!rawUrl || !rawUrl.trim()) {
    throw new Error('Missing CLOUDSTAY_OWNER_DATABASE_URL environment variable.');
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('CLOUDSTAY_OWNER_DATABASE_URL is not a valid PostgreSQL URL.');
  }

  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error(`Unsupported protocol "${parsed.protocol}". Expected postgresql://`);
  }

  const hostname = parsed.hostname.toLowerCase();
  for (const blocked of FORBIDDEN_HOST_SUBSTRINGS) {
    if (hostname.includes(blocked)) {
      throw new Error(`BLOCKED: Refusing connection to forbidden Miro database host (${hostname}).`);
    }
  }

  if (!allowLocalDryRun && LOCAL_HOSTS.has(hostname)) {
    throw new Error(`BLOCKED: Refusing local host "${hostname}" without ALLOW_LOCAL_DRY_RUN=true.`);
  }

  const dbName = parsed.pathname.replace(/^\/+/, '');
  if (dbName !== 'neondb') {
    throw new Error(`Expected database name "neondb", got "${dbName || '(empty)'}".`);
  }

  const username = decodeURIComponent(parsed.username);
  if (username !== 'neondb_owner') {
    throw new Error(`Expected owner role "neondb_owner", got "${username || '(empty)'}".`);
  }

  const sslmode = parsed.searchParams.get('sslmode') || '';
  if (!allowLocalDryRun && sslmode !== 'require') {
    throw new Error('Production Neon owner URL must include sslmode=require.');
  }

  const expectedHost = process.env.CONFIRM_CLOUDSTAY_DB_HOST?.trim().toLowerCase();
  if (mode === 'apply') {
    if (!expectedHost) {
      throw new Error(
        'Safety guard: set CONFIRM_CLOUDSTAY_DB_HOST to the exact hostname shown by --dry-run before running --apply.',
      );
    }
    if (expectedHost !== hostname) {
      throw new Error(
        `Safety guard mismatch: CONFIRM_CLOUDSTAY_DB_HOST="${expectedHost}" != target hostname "${hostname}".`,
      );
    }
  }

  return {
    rawUrl: parsed.toString(),
    hostname,
    port: parsed.port || '5432',
    dbName,
    username,
    sslmode: sslmode || '(none)',
  };
}

function createOwnerPool(info) {
  return new pg.Pool({
    connectionString: info.rawUrl,
    max: 4,
    connectionTimeoutMillis: 15000,
    ssl: info.rawUrl.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined,
  });
}

async function queryScalar(pool, sql, params = []) {
  const res = await pool.query(sql, params);
  return res.rows[0] ?? null;
}

async function tableExists(pool, schema, table) {
  const row = await queryScalar(
    pool,
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = $1 AND table_name = $2
     ) AS exists`,
    [schema, table],
  );
  return Boolean(row?.exists);
}

async function safeCount(pool, schema, table) {
  if (!(await tableExists(pool, schema, table))) return null;
  const row = await queryScalar(pool, `SELECT count(*)::int AS cnt FROM ${schema}.${table}`);
  return row?.cnt ?? 0;
}

async function listAppliedBookingMigrations(pool) {
  if (!(await tableExists(pool, 'booking', 'schema_migrations'))) return null;
  const res = await pool.query(
    `SELECT version, applied_at FROM booking.schema_migrations ORDER BY version ASC`,
  );
  return res.rows;
}

async function listBookingTables(pool) {
  const res = await pool.query(
    `SELECT tablename, tableowner
     FROM pg_tables
     WHERE schemaname = 'booking'
     ORDER BY tablename ASC`,
  );
  return res.rows;
}

async function getOutboxEventTypeConstraint(pool) {
  if (!(await tableExists(pool, 'booking', 'outbox_events'))) return [];
  const res = await pool.query(
    `SELECT c.conname, pg_get_constraintdef(c.oid) AS definition
     FROM pg_constraint c
     JOIN pg_class t ON c.conrelid = t.oid
     JOIN pg_namespace n ON t.relnamespace = n.oid
     WHERE n.nspname = 'booking'
       AND t.relname = 'outbox_events'
       AND c.contype = 'c'
     ORDER BY c.conname`,
  );
  return res.rows;
}

async function inspectBookingAppPrivileges(pool) {
  const roleRow = await queryScalar(
    pool,
    `SELECT rolname, rolcanlogin FROM pg_roles WHERE rolname = 'booking_app'`,
  );
  if (!roleRow) {
    return { roleExists: false, database: null, schema: null, tables: [] };
  }

  const dbPriv = await queryScalar(
    pool,
    `SELECT has_database_privilege('booking_app', current_database(), 'CONNECT') AS connect,
            has_database_privilege('booking_app', current_database(), 'CREATE') AS create`,
  );

  const schemaExistsRow = await queryScalar(
    pool,
    `SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'booking') AS exists`,
  );
  const schemaPriv = schemaExistsRow?.exists
    ? await queryScalar(
        pool,
        `SELECT has_schema_privilege('booking_app', 'booking', 'USAGE') AS usage,
                has_schema_privilege('booking_app', 'booking', 'CREATE') AS create`,
      )
    : null;

  const tables = await listBookingTables(pool);
  const tableGrants = [];
  for (const { tablename } of tables) {
    const fq = `booking.${tablename}`;
    const priv = await queryScalar(
      pool,
      `SELECT has_table_privilege('booking_app', $1, 'SELECT') AS s,
              has_table_privilege('booking_app', $1, 'INSERT') AS i,
              has_table_privilege('booking_app', $1, 'UPDATE') AS u,
              has_table_privilege('booking_app', $1, 'DELETE') AS d`,
      [fq],
    );
    tableGrants.push({ table: fq, ...priv });
  }

  return {
    roleExists: true,
    database: dbPriv,
    schema: schemaPriv,
    tables: tableGrants,
  };
}

async function collectSnapshot(pool) {
  const meta = await queryScalar(
    pool,
    `SELECT current_database() AS db,
            current_user AS user_name,
            version() AS pg_version`,
  );

  const migrations = await listAppliedBookingMigrations(pool);
  const appliedSet = new Set((migrations || []).map((row) => row.version));

  const counts = {};
  for (const [schema, table] of PRESERVED_COUNT_TABLES) {
    counts[`${schema}.${table}`] = await safeCount(pool, schema, table);
  }

  const indexesRes = await pool.query(
    `SELECT tablename, indexname
     FROM pg_indexes
     WHERE schemaname = 'booking'
       AND indexname = ANY($1::text[])
     ORDER BY indexname`,
    [EXPECTED_NEW_INDEXES],
  );

  return {
    meta,
    bookingMigrations: migrations,
    missingPrerequisites: PREREQUISITE_MIGRATIONS.filter((v) => !appliedSet.has(v)),
    pendingOperationsMigrations: TARGET_MIGRATIONS.filter((v) => !appliedSet.has(v)),
    alreadyAppliedOperationsMigrations: TARGET_MIGRATIONS.filter((v) => appliedSet.has(v)),
    bookingTables: await listBookingTables(pool),
    outboxCheckConstraints: await getOutboxEventTypeConstraint(pool),
    operationsIndexesPresent: indexesRes.rows,
    bookingAppPrivileges: await inspectBookingAppPrivileges(pool),
    counts,
  };
}

async function loadTargetMigrationFiles() {
  const files = [];
  for (const filename of TARGET_MIGRATIONS) {
    const fullPath = path.join(MIGRATIONS_DIR, filename);
    const sql = await fs.readFile(fullPath, 'utf8');
    if (!sql.trim()) {
      throw new Error(`Migration file is empty: ${fullPath}`);
    }
    files.push({ version: filename, fullPath, sql });
  }
  return files;
}

async function applyTargetMigrations(pool, migrationFiles) {
  const applied = [];
  const skipped = [];

  for (const file of migrationFiles) {
    const existing = await pool.query(
      `SELECT 1 FROM booking.schema_migrations WHERE version = $1`,
      [file.version],
    );
    if (existing.rowCount > 0) {
      skipped.push(file.version);
      console.log(JSON.stringify({ event: 'migration_skipped_already_applied', version: file.version }));
      continue;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(file.sql);
      await client.query(
        `INSERT INTO booking.schema_migrations (version) VALUES ($1)`,
        [file.version],
      );
      await client.query('COMMIT');
      applied.push(file.version);
      console.log(JSON.stringify({ event: 'migration_applied', version: file.version }));
    } catch (error) {
      await client.query('ROLLBACK');
      console.error(JSON.stringify({ event: 'migration_rolled_back', version: file.version, error: error.message }));
      throw error;
    } finally {
      client.release();
    }
  }

  return { applied, skipped };
}

async function grantBookingAppPrivileges(pool) {
  console.log('\n>>> Granting booking schema & DML privileges to booking_app inside a transaction...');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const roleCheck = await client.query(
      `SELECT rolname FROM pg_roles WHERE rolname = 'booking_app'`,
    );
    if (roleCheck.rowCount === 0) {
      throw new Error('Expected runtime role "booking_app" does not exist in pg_roles.');
    }

    const dbPriv = await client.query(
      `SELECT has_database_privilege('booking_app', current_database(), 'CONNECT') AS connect,
              has_database_privilege('booking_app', current_database(), 'CREATE') AS create`,
    );
    if (!dbPriv.rows[0]?.connect || !dbPriv.rows[0]?.create) {
      await client.query(`GRANT CONNECT, CREATE ON DATABASE neondb TO booking_app`);
    }

    await client.query(`GRANT USAGE, CREATE ON SCHEMA booking TO booking_app`);
    await client.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA booking TO booking_app`,
    );
    await client.query(
      `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA booking TO booking_app`,
    );
    await client.query('COMMIT');
    console.log(JSON.stringify({ event: 'booking_app_grants_applied' }));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

function assertPreApplySafety(before) {
  if (!Array.isArray(before.bookingMigrations)) {
    throw new Error('Safety abort: booking.schema_migrations table does not exist (empty or wrong DB).');
  }
  const versions = new Set(before.bookingMigrations.map((row) => row.version));
  for (const required of ['001_create_booking_schema.sql', '002_hotel_booking.sql', '003_payments.sql', '004_room_media.sql']) {
    if (!versions.has(required)) {
      throw new Error(`Safety abort: booking.schema_migrations is missing prerequisite "${required}".`);
    }
  }
  if (!versions.has('005_reviews.sql') && !versions.has('003_reviews.sql')) {
    throw new Error('Safety abort: booking.schema_migrations is missing reviews baseline ("005_reviews.sql" or "003_reviews.sql").');
  }
  if ((before.counts['booking.rooms'] ?? 0) < 1) {
    throw new Error('Safety abort: booking.rooms has 0 rows (refusing to migrate an unseeded/wrong database).');
  }
  if (!before.bookingAppPrivileges.roleExists) {
    throw new Error('Safety abort: runtime role "booking_app" does not exist.');
  }
}

function assertPostApplyIntegrity(before, after) {
  const afterVersions = new Set((after.bookingMigrations || []).map((row) => row.version));
  for (const version of TARGET_MIGRATIONS) {
    if (!afterVersions.has(version)) {
      throw new Error(`Post-check failed: missing migration "${version}" in booking.schema_migrations.`);
    }
  }

  const afterTableSet = new Set(after.bookingTables.map((row) => row.tablename));
  for (const table of EXPECTED_NEW_TABLES) {
    if (!afterTableSet.has(table)) {
      throw new Error(`Post-check failed: missing table booking.${table}.`);
    }
  }

  const outboxConstraint = after.outboxCheckConstraints.find(
    (row) => row.conname === 'outbox_events_event_type_check',
  );
  if (!outboxConstraint || !outboxConstraint.definition.includes('STAY_CHECKED_OUT')) {
    throw new Error(
      `Post-check failed: outbox_events_event_type_check does not include STAY_CHECKED_OUT (${JSON.stringify(after.outboxCheckConstraints)}).`,
    );
  }

  const indexSet = new Set(after.operationsIndexesPresent.map((row) => row.indexname));
  const missingIndexes = EXPECTED_NEW_INDEXES.filter((idx) => !indexSet.has(idx));
  if (missingIndexes.length > 0) {
    throw new Error(`Post-check failed: missing operations indexes: ${missingIndexes.join(', ')}`);
  }

  if (!after.bookingAppPrivileges.schema?.usage || !after.bookingAppPrivileges.schema?.create) {
    throw new Error(`Post-check failed: booking_app missing schema privileges: ${JSON.stringify(after.bookingAppPrivileges.schema)}`);
  }

  const missingDml = after.bookingAppPrivileges.tables.filter(
    (grant) => !(grant.s && grant.i && grant.u && grant.d),
  );
  if (missingDml.length > 0) {
    throw new Error(`Post-check failed: booking_app missing DML privileges: ${JSON.stringify(missingDml)}`);
  }

  for (const [schema, table] of PRESERVED_COUNT_TABLES) {
    const key = `${schema}.${table}`;
    if (before.counts[key] !== after.counts[key]) {
      throw new Error(`Post-check failed: row count mismatch on ${key} (before=${before.counts[key]}, after=${after.counts[key]}).`);
    }
  }
}

const info = parseAndValidateOwnerUrl(process.env.CLOUDSTAY_OWNER_DATABASE_URL);
console.log(
  `[target] host=${info.hostname} port=${info.port} db=${info.dbName} user=${info.username} sslmode=${info.sslmode} mode=${mode}`,
);

const migrationFiles = await loadTargetMigrationFiles();
const pool = createOwnerPool(info);

try {
  const before = await collectSnapshot(pool);
  console.log('\n=== BEFORE SNAPSHOT ===');
  console.log(JSON.stringify(before, null, 2));

  if (mode !== 'apply') {
    const plan = {
      mode: 'dry-run',
      willApplyMigrations: before.pendingOperationsMigrations,
      willSkipAlreadyApplied: before.alreadyAppliedOperationsMigrations,
      missingPrerequisitesWarning: before.missingPrerequisites,
      willExecuteGrantsForBookingApp: [
        'GRANT CONNECT, CREATE ON DATABASE neondb TO booking_app (if missing)',
        'GRANT USAGE, CREATE ON SCHEMA booking TO booking_app',
        'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA booking TO booking_app',
        'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA booking TO booking_app',
      ],
      nextStepToApply: `CONFIRM_CLOUDSTAY_DB_HOST=${info.hostname} node scripts/migrate-neon-operations.mjs --apply`,
    };
    console.log('\n=== DRY-RUN PLAN (NO DDL EXECUTED) ===');
    console.log(JSON.stringify(plan, null, 2));
    process.exit(0);
  }

  assertPreApplySafety(before);

  const migrationResult = await applyTargetMigrations(pool, migrationFiles);
  await grantBookingAppPrivileges(pool);

  const after = await collectSnapshot(pool);
  console.log('\n=== AFTER SNAPSHOT ===');
  console.log(JSON.stringify(after, null, 2));

  assertPostApplyIntegrity(before, after);

  console.log(
    `\nSUCCESS: Operations migrations 006–008 verified (applied=${migrationResult.applied.length}, skipped=${migrationResult.skipped.length}), booking_app grants verified across ${after.bookingAppPrivileges.tables.length} tables, and 0 baseline rows lost.`,
  );
} finally {
  await pool.end();
}
