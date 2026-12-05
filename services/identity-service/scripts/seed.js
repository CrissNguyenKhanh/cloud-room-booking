import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { loadConfig } from '../src/config/env.js';
import { createPool } from '../src/config/database.js';

const LOCAL_DB_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'postgres', 'host.docker.internal']);

export function isLocalDatabaseUrl(databaseUrl) {
  try {
    const parsed = new URL(databaseUrl);
    return LOCAL_DB_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

const DEMO_ACCOUNTS = [
  { role: 'ADMIN', defaultEmail: 'admin@cloudstay.local', emailEnv: 'SEED_DEMO_ADMIN_EMAIL', passwordEnv: 'SEED_DEMO_ADMIN_PASSWORD', fullName: 'Platform Super Admin' },
  { role: 'MANAGER', defaultEmail: 'manager@cloudstay.local', emailEnv: 'SEED_DEMO_MANAGER_EMAIL', passwordEnv: 'SEED_DEMO_MANAGER_PASSWORD', fullName: 'Hotel General Manager' },
  { role: 'RECEPTIONIST', defaultEmail: 'receptionist@cloudstay.local', emailEnv: 'SEED_DEMO_RECEPTIONIST_EMAIL', passwordEnv: 'SEED_DEMO_RECEPTIONIST_PASSWORD', fullName: 'Front Desk Receptionist' },
  { role: 'HOUSEKEEPING', defaultEmail: 'housekeeping@cloudstay.local', emailEnv: 'SEED_DEMO_HOUSEKEEPING_EMAIL', passwordEnv: 'SEED_DEMO_HOUSEKEEPING_PASSWORD', fullName: 'Housekeeping Staff' },
  { role: 'SUPPORT', defaultEmail: 'support@cloudstay.local', emailEnv: 'SEED_DEMO_SUPPORT_EMAIL', passwordEnv: 'SEED_DEMO_SUPPORT_PASSWORD', fullName: 'Customer Support Specialist' },
  { role: 'CUSTOMER', defaultEmail: 'customer1@cloudstay.local', emailEnv: 'SEED_DEMO_CUSTOMER1_EMAIL', passwordEnv: 'SEED_DEMO_CUSTOMER1_PASSWORD', fullName: 'Demo Customer One' },
  { role: 'CUSTOMER', defaultEmail: 'customer2@cloudstay.local', emailEnv: 'SEED_DEMO_CUSTOMER2_EMAIL', passwordEnv: 'SEED_DEMO_CUSTOMER2_PASSWORD', fullName: 'Demo Customer Two' },
];

export async function runSeed({ pool, config, env = process.env, logger = console } = {}) {
  const email = env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = env.SEED_ADMIN_PASSWORD;

  if (!email || !password) {
    logger.log(JSON.stringify({
      service: config.serviceName,
      event: 'admin_seed_skipped',
      reason: 'SEED_ADMIN_EMAIL or SEED_ADMIN_PASSWORD is empty',
    }));
  } else {
    z.email().parse(email);
    z.string().min(12).max(72).parse(password);
    const passwordHash = await bcrypt.hash(password, 12);
    const forceReset = env.SEED_ADMIN_FORCE_RESET === 'true' && config.nodeEnv !== 'production';
    const sql = forceReset
      ? `INSERT INTO identity.users (email, password_hash, full_name, role)
         VALUES ($1, $2, 'System Administrator', 'ADMIN')
         ON CONFLICT (email) DO UPDATE
           SET password_hash = EXCLUDED.password_hash,
               role = 'ADMIN',
               session_version = identity.users.session_version + 1,
               updated_at = now()`
      : `INSERT INTO identity.users (email, password_hash, full_name, role)
         VALUES ($1, $2, 'System Administrator', 'ADMIN')
         ON CONFLICT (email) DO NOTHING`;

    const result = await pool.query(sql, [email, passwordHash]);
    logger.log(JSON.stringify({
      service: config.serviceName,
      event: result.rowCount > 0 ? 'admin_seeded' : 'admin_already_exists',
      email,
    }));
  }

  if (env.SEED_DEMO_ACCOUNTS !== 'true') {
    return { demoSeeded: 0, demoSkipped: DEMO_ACCOUNTS.length };
  }

  if (config.nodeEnv === 'production') {
    throw new Error('Refusing to seed demo accounts when NODE_ENV=production');
  }

  const allowNonLocalTestDb = env.SEED_ALLOW_NONLOCAL_TEST_DB === 'true';
  if (!isLocalDatabaseUrl(config.databaseUrl) && !allowNonLocalTestDb) {
    throw new Error('Refusing to seed demo accounts on a non-local database URL');
  }

  let demoSeeded = 0;
  let demoSkipped = 0;

  for (const account of DEMO_ACCOUNTS) {
    const accountEmail = (env[account.emailEnv] || account.defaultEmail).trim().toLowerCase();
    const accountPassword = env[account.passwordEnv];
    if (!accountPassword) {
      demoSkipped += 1;
      logger.log(JSON.stringify({
        service: config.serviceName,
        event: 'demo_account_skipped',
        role: account.role,
        reason: `${account.passwordEnv} is not set`,
      }));
      continue;
    }

    z.email().parse(accountEmail);
    z.string().min(8).max(72).parse(accountPassword);
    const hash = await bcrypt.hash(accountPassword, 12);
    const result = await pool.query(
      `INSERT INTO identity.users (email, password_hash, full_name, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO NOTHING`,
      [accountEmail, hash, account.fullName, account.role],
    );
    if (result.rowCount > 0) demoSeeded += 1;
    logger.log(JSON.stringify({
      service: config.serviceName,
      event: result.rowCount > 0 ? 'demo_account_seeded' : 'demo_account_already_exists',
      role: account.role,
      email: accountEmail,
    }));
  }

  return { demoSeeded, demoSkipped };
}

const isCliEntrypoint = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCliEntrypoint) {
  const config = loadConfig();
  const pool = createPool(config);
  try {
    await runSeed({ pool, config });
  } finally {
    await pool.end();
  }
}
