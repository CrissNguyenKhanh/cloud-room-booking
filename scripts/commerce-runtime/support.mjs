import assert from 'node:assert/strict';
import { appendFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';

export const root = resolve(import.meta.dirname, '../..');
export const temp = process.env.RUNNER_TEMP;
export const evidence = join(root, 'runtime-evidence');
export const names = ['identity-service', 'booking-service', 'notification-service'];
const env = process.env;
export const requireService = (service) => createRequire(join(root, 'services', service, 'package.json'));
export const { Pool } = requireService('booking-service')('pg');

export function requireDisposableRunner() {
  assert.equal(env.GITHUB_ACTIONS, 'true');
  assert.equal(env.GITHUB_REF, 'refs/heads/test/commerce-runtime-verification');
  assert.equal(env.RUNNER_ENVIRONMENT, 'github-hosted');
  assert.equal(env.NODE_ENV, 'test');
  assert.equal(env.PGHOST, '127.0.0.1');
  assert.equal(env.PGPORT, '55433');
  assert.equal(env.PGUSER, 'commerce_lab');
  assert.ok(env.PGPASSWORD && temp);
}

export function configFor(database) {
  requireDisposableRunner();
  assert.ok(['commerce_clean', 'commerce_upgrade', 'commerce_platform_upgrade'].includes(database));
  const target = `postgresql://${env.PGUSER}@127.0.0.1:${env.PGPORT}/${database}`;
  const url = new URL(target);
  url.password = env.PGPASSWORD;
  return { target, url: url.href };
}

export async function record(cases, status, label) {
  await mkdir(evidence, { recursive: true });
  for (const id of cases) {
    const row = { id, status, label, sha: env.GITHUB_SHA, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT };
    await appendFile(join(evidence, 'cases.ndjson'), JSON.stringify(row) + '\n');
    console.log(`${id} ${status} ${label}`);
  }
}

export async function runCase(cases, label, run) {
  try {
    await run();
    await record(cases, 'PASS', label);
  } catch (error) {
    // Errors can include connection strings, payloads or authentication data.
    const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.code) ? error.code : 'ASSERTION';
    const line = String(error?.stack ?? '').split('\n').find((entry) => entry.includes('commerce-runtime/'));
    const location = line?.match(/commerce-runtime\/[-\w.]+:\d+:\d+/)?.[0] ?? '';
    console.error(`${label}: ${code} ${location}`);
    await record(cases, 'FAIL', label);
    process.exitCode = 1;
  }
}
