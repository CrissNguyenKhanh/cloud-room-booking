import { z } from 'zod';

const fixtureSchema = z.record(z.uuid(), z.enum(['SUCCESS', 'FAILURE', 'FAIL_ONCE']));

function databaseTarget(url) {
  const target = new URL(url);
  const tlsOptions = new Set(['sslmode', 'channel_binding']);
  if (target.hash || [...target.searchParams.keys()].some((key) => !tlsOptions.has(key))) {
    throw new Error('Unsupported payment demo database options');
  }
  const name = decodeURIComponent(target.pathname.slice(1));
  const role = decodeURIComponent(target.username);
  if (!['postgres:', 'postgresql:'].includes(target.protocol) || !target.hostname || !name || !role) {
    throw new Error('Invalid payment demo database target');
  }
  return { host: target.hostname.toLowerCase(), port: target.port || '5432', name, role };
}

export function loadPaymentDemo(env) {
  const enabled = env.PAYMENT_MOCK_DEMO_ENABLED ?? 'false';
  if (enabled === 'false') return null;
  if (enabled !== 'true' || !['test', 'development'].includes(env.NODE_ENV)) {
    throw new Error('Payment demo must be explicitly enabled outside production');
  }

  try {
    const expectedUrl = new URL(env.PAYMENT_MOCK_LAB_TARGET);
    if (expectedUrl.password || expectedUrl.search || expectedUrl.hash) throw new Error();
    const target = databaseTarget(expectedUrl);
    const actual = databaseTarget(env.BOOKING_DATABASE_URL);
    if (Object.keys(target).some((key) => target[key] !== actual[key])) throw new Error();

    const values = fixtureSchema.parse(JSON.parse(env.PAYMENT_MOCK_FIXTURES));
    const entries = Object.entries(values);
    const fixtures = new Map(entries.map(([id, mode]) => [id.toLowerCase(), mode]));
    if (fixtures.size === 0 || fixtures.size !== entries.length) throw new Error();
    return { target, fixtures };
  } catch {
    throw new Error('Invalid payment demo lab target or booking fixtures');
  }
}
