#!/usr/bin/env node
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const require = createRequire(join(root, 'services/booking-service/package.json'));
export const ALLOWED_HOSTS = Object.freeze([
  'ep-dawn-bonus-b4jhs6ox-pooler.c-6.us-east-2.aws.neon.tech',
  'ep-dawn-bonus-b4jhs6ox.c-6.us-east-2.aws.neon.tech',
]);
export const TARGETS = Object.freeze([
  '009_hotel_services.sql', '010_service_orders.sql', '011_service_order_management.sql',
  '012_service_catalog_administration.sql', '013_memberships.sql', '014_loyalty_points.sql',
  '015_refunds.sql', '016_invoices.sql', '017_vouchers_promotions.sql',
]);
export const PREREQUISITES = Object.freeze([
  '001_create_booking_schema.sql', '002_hotel_booking.sql', '003_payments.sql',
  '004_room_media.sql', '005_reviews.sql', '006_operations_foundation.sql',
  '007_operations_stay_checkout_outbox_event.sql', '008_operations_maintenance_requests_logs.sql',
]);
const grants = Object.freeze({
  hotel_services: 'SELECT, INSERT, UPDATE', service_orders: 'SELECT, INSERT, UPDATE',
  service_order_transitions: 'SELECT, INSERT', memberships: 'SELECT, INSERT, UPDATE',
  loyalty_point_transactions: 'SELECT, INSERT', refunds: 'SELECT, INSERT', invoices: 'SELECT, INSERT',
  promotions: 'SELECT, INSERT, UPDATE', vouchers: 'SELECT, INSERT, UPDATE',
});
const preserved = ['rooms', 'bookings', 'payments', 'room_media', 'reviews', 'outbox_events',
  'stays', 'housekeeping_tasks', 'maintenance_requests', 'stay_requests', 'operation_logs'];
export class MigrationGuardError extends Error {}
const guard = (condition, message) => { if (!condition) throw new MigrationGuardError(message); };

export function validateTarget(raw, { apply = false, confirmHost, localTest = false } = {}) {
  let url;
  try { url = new URL(raw); } catch { throw new MigrationGuardError('Invalid owner database URL.'); }
  guard(['postgres:', 'postgresql:'].includes(url.protocol), 'Expected PostgreSQL protocol.');
  const host = url.hostname.toLowerCase();
  guard(!host.includes('ep-blue-lake-azqlt1vk') && !host.startsWith('miro-'), 'Miro target is forbidden.');
  const isLocal = localTest && host === '127.0.0.1' && url.port === '55435';
  guard(isLocal || ALLOWED_HOSTS.includes(host), 'Host is outside the exact CloudStay allowlist.');
  guard(decodeURIComponent(url.username) === 'neondb_owner', 'Expected neondb_owner.');
  const database = decodeURIComponent(url.pathname.slice(1));
  guard(database === 'neondb' || (isLocal && /^cloudstay_hien_[a-z_]+$/.test(database)), 'Expected neondb.');
  const parameterNames = [...url.searchParams.keys()];
  guard(parameterNames.length === new Set(parameterNames).size, 'Duplicate connection parameters are forbidden.');
  guard(!url.hash && [...url.searchParams.keys()].every(k => ['sslmode', 'channel_binding'].includes(k)),
    'Connection overrides are forbidden.');
  guard(isLocal || ((!url.port || url.port === '5432') && url.searchParams.get('sslmode') === 'require'),
    'Production requires port 5432 and sslmode=require.');
  guard(!apply || confirmHost === host, 'Apply requires exact CONFIRM_CLOUDSTAY_DB_HOST.');
  return { url: url.href, host, database, isLocal };
}

export async function loadMigrations(directory = join(root, 'services/booking-service/db/migrations')) {
  const names = (await readdir(directory)).filter(n => n.endsWith('.sql')).sort();
  guard(TARGETS.every(n => names.includes(n)), 'Missing Commerce migration file.');
  return Promise.all(TARGETS.map(async name => ({ name, sql: await readFile(join(directory, name), 'utf8') })));
}

async function counts(client) {
  const result = {};
  for (const name of preserved) result[name] = (await client.query(`SELECT count(*)::text AS n FROM booking.${name}`)).rows[0].n;
  return result;
}

async function verify(client, migrations) {
  const sql = migrations.map(m => m.sql).join('\n');
  for (const [, name] of sql.matchAll(/CREATE (?:UNIQUE )?(?:TABLE|INDEX|SEQUENCE) (?:booking\.)?([a-z_][a-z0-9_]*)/g)) {
    const row = (await client.query('SELECT to_regclass($1) IS NOT NULL AS ok', ['booking.' + name])).rows[0];
    guard(row.ok, `Missing relation ${name}.`);
  }
  for (const [, name] of sql.matchAll(/CREATE (?:CONSTRAINT )?TRIGGER ([a-z_][a-z0-9_]*)/g)) {
    const row = (await client.query(`SELECT EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='booking' AND t.tgname=$1 AND t.tgenabled <> 'D') AS ok`, [name])).rows[0];
    guard(row.ok, `Missing or disabled trigger ${name}.`);
  }
  for (const [, name] of sql.matchAll(/CREATE (?:OR REPLACE )?FUNCTION booking\.([a-z_][a-z0-9_]*)\(/g)) {
    const row = (await client.query(`SELECT EXISTS (SELECT 1 FROM pg_proc p
      JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='booking' AND p.proname=$1
      AND has_function_privilege('booking_app',p.oid,'EXECUTE')) AS ok`, [name])).rows[0];
    guard(row.ok, `Missing function or runtime EXECUTE ${name}.`);
  }
  for (const [, name] of sql.matchAll(/CONSTRAINT ([a-z_][a-z0-9_]*)\s+(?:CHECK|UNIQUE|FOREIGN KEY|PRIMARY KEY)\b/g)) {
    const row = (await client.query(`SELECT EXISTS (SELECT 1 FROM pg_constraint c
      JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='booking' AND c.conname=$1
      AND c.convalidated) AS ok`, [name])).rows[0];
    guard(row.ok, `Missing or unvalidated constraint ${name}.`);
  }
  const invalid = (await client.query(`SELECT count(*)::int AS n FROM pg_constraint c
    JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='booking' AND NOT c.convalidated`)).rows[0];
  guard(invalid.n === 0, 'Unvalidated Booking constraints.');
  for (const [name, privileges] of Object.entries(grants)) {
    for (const permission of privileges.split(', ')) {
      guard((await client.query('SELECT has_table_privilege($1, $2, $3) AS ok',
        ['booking_app', 'booking.'+name, permission])).rows[0].ok, `Runtime missing ${name} ${permission}.`);
    }
  }
  guard((await client.query("SELECT has_sequence_privilege('booking_app', 'booking.invoice_number_seq', 'USAGE') AS ok")).rows[0].ok,
    'Runtime missing invoice sequence privilege.');
}

export async function migrateCommerce(client, { apply = false, database = 'neondb', migrations, beforeCommit } = {}) {
  migrations ??= await loadMigrations();
  guard(migrations.length === TARGETS.length && migrations.every((m, i) => m.name === TARGETS[i]), 'Unexpected migration plan.');
  let transaction = false;
  try {
    await client.query(apply ? 'BEGIN' : 'BEGIN READ ONLY'); transaction = true;
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '60s'");
    if (apply) await client.query("SELECT pg_advisory_xact_lock(hashtext('cloudstay-commerce-009-017'))");
    const identity = (await client.query('SELECT current_database() AS database, session_user AS owner, current_user AS current')).rows[0];
    guard(identity.database === database && identity.owner === 'neondb_owner' && identity.current === 'neondb_owner', 'Unexpected database or owner identity.');
    const role = (await client.query("SELECT rolsuper, rolcreaterole, rolcreatedb, rolreplication FROM pg_roles WHERE rolname='booking_app'")).rows[0];
    guard(role && !role.rolsuper, 'Missing or superuser booking_app role.');

    const elevated = role.rolcreaterole || role.rolcreatedb || role.rolreplication;

    if (elevated) {
      const membership = await client.query(`
        SELECT EXISTS (
          SELECT 1 FROM pg_auth_members m
          JOIN pg_roles r ON r.oid = m.roleid
          JOIN pg_roles u ON u.oid = m.member
          JOIN pg_roles g ON g.oid = m.grantor
          WHERE u.rolname = 'booking_app'
            AND r.rolname = 'neon_superuser'
            AND g.rolname = 'cloud_admin'
        ) AS ok
      `);

      guard(
        database === 'neondb' &&
        membership.rows[0].ok &&
        process.env.ALLOW_EXISTING_NEON_RUNTIME_ROLE === 'true',
        'Elevated Neon runtime role requires explicit approval.'
      );

      console.warn('[WARNING] Existing elevated Neon booking_app role accepted temporarily.');
    }
    const ledger = (await client.query('SELECT version FROM booking.schema_migrations ORDER BY version')).rows.map(r => r.version);
    guard(!ledger.some(name => /^(?:009|01[0-7])_/.test(name) && !TARGETS.includes(name)),
      'Unexpected Commerce migration name in reserved versions 009–017.');
    guard(PREREQUISITES.every(n => ledger.includes(n) || (n === '005_reviews.sql' && ledger.includes('003_reviews.sql'))),
      'Booking prerequisites 001–008 are incomplete.');
    // Preserve legacy rows verbatim; never rename/delete migration history.
    const existingTargets = ledger.filter(n => TARGETS.includes(n));
    guard(existingTargets.every((n, i) => n === TARGETS[i]), 'Non-prefix Commerce ledger requires investigation.');
    const pending = migrations.filter(m => !ledger.includes(m.name));
    const before = await counts(client);
    if (!apply) {
      await client.query('ROLLBACK'); transaction = false;
      return { mode: 'dry-run', pending: pending.map(m => m.name), applied: [], baselineCounts: before,
        releaseStrategy: 'maintenance-window; no production writes authorized by this script alone' };
    }
    for (const m of pending) {
      console.log("[MIGRATING]", m.name); await client.query(m.sql);
      await client.query('INSERT INTO booking.schema_migrations(version) VALUES ($1)', [m.name]);
    }
    await client.query('GRANT USAGE ON SCHEMA booking TO booking_app');
    for (const [name, permissions] of Object.entries(grants)) await client.query(`GRANT ${permissions} ON booking.${name} TO booking_app`);
    await client.query('GRANT USAGE, SELECT ON SEQUENCE booking.invoice_number_seq TO booking_app');
    const functions = (await client.query(`SELECT p.oid::regprocedure::text AS signature FROM pg_proc p
      JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='booking'`)).rows;
    // Trigger functions are invoker functions; runtime needs their table/sequence privileges.
    for (const { signature } of functions) {
      guard(/^booking\.[a-z_][a-z0-9_]*\([a-z0-9_ ,]*\)$/.test(signature), 'Unexpected function signature.');
      await client.query(`GRANT EXECUTE ON FUNCTION ${signature} TO booking_app`);
    }
    await verify(client, migrations);
    const after = await counts(client);
    guard(JSON.stringify(before) === JSON.stringify(after), 'Baseline row counts changed during migration.');
    if (beforeCommit) await beforeCommit(client); // Local fault injection / test hook, never configured by CLI.
    await client.query('COMMIT'); transaction = false;
    return { mode: 'apply', applied: pending.map(m => m.name), skipped: existingTargets, baselineCounts: after };
  } catch (error) {
    if (transaction) await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

async function main() {
  const args = process.argv.slice(2);
  guard(args.length <= 1 && args.every(a => ['--dry-run', '--apply', '--help'].includes(a)), 'Use --dry-run or --apply.');
  if (args.includes('--help')) {
    console.log('Usage: node scripts/migrate-neon-commerce.mjs [--dry-run|--apply]\nOwner URL: CLOUDSTAY_OWNER_DATABASE_URL\nApply: CONFIRM_CLOUDSTAY_DB_HOST must match an allowlisted host.\nDirect endpoint must be verified in Neon Console before use.');
    return;
  }
  const apply = args.includes('--apply');
  const target = validateTarget(process.env.CLOUDSTAY_OWNER_DATABASE_URL,
    { apply, confirmHost: process.env.CONFIRM_CLOUDSTAY_DB_HOST });
  const { Client } = require('pg');
  const client = new Client({ connectionString: target.url, connectionTimeoutMillis: 10000 });
  try { await client.connect(); console.log(JSON.stringify(await migrateCommerce(client, { apply, database: target.database }))); }
  finally { await client.end(); }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => {
    console.error(error instanceof MigrationGuardError ? error.message : `Commerce migration failed (${String(error.code ?? 'DATABASE_ERROR').replace(/[^A-Z0-9_]/g, '')}). Transaction rolled back; inspect locally.`);
    console.error('SQL message:', error.message);
    console.error('SQL detail:', error.detail);
    console.error('SQL hint:', error.hint);
    console.error('SQL table:', error.table);
    console.error('SQL where:', error.where);
    process.exitCode = 1;
  });
}
