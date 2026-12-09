import test from 'node:test';
import assert from 'node:assert/strict';
import { ALLOWED_HOSTS, validateTarget, TARGETS } from '../../../scripts/migrate-neon-commerce.mjs';

const url = host => `postgresql://neondb_owner:synthetic@${host}/neondb?sslmode=require`;
test('Commerce migration runner accepts only the two exact CloudStay hostnames', () => {
  for (const host of ALLOWED_HOSTS) assert.equal(validateTarget(url(host)).host, host);
  for (const host of ['ep-blue-lake-azqlt1vk.c-6.us-east-2.aws.neon.tech', 'miro-db.neon.tech',
    ALLOWED_HOSTS[0]+'.evil.test', 'ep-dawn-bonus-b4jhs6ox.evil.test', '127.0.0.1:55435']) {
    assert.throws(() => validateTarget(url(host)));
  }
});
test('Commerce migration runner rejects alternate role, database, port, overrides and missing confirmation', () => {
  const base = url(ALLOWED_HOSTS[0]);
  for (const raw of [base.replace('neondb_owner', 'booking_app'), base.replace('/neondb?', '/other?'),
    base.replace('/neondb?', ':5433/neondb?'), base.replace('sslmode=require', 'sslmode=disable'),
    base+'&host=evil.test', base+'&options=-csearch_path=evil', base+'&sslmode=disable',
    base+'&channel_binding=require&channel_binding=disable', base+'#secret', 'invalid']) {
    assert.throws(() => validateTarget(raw));
  }
  assert.throws(() => validateTarget(base, { apply: true }));
  assert.throws(() => validateTarget(base, { apply: true, confirmHost: ALLOWED_HOSTS[1] }));
  assert.equal(validateTarget(base, { apply: true, confirmHost: ALLOWED_HOSTS[0] }).database, 'neondb');
  assert.equal(TARGETS.length, 9);
});
test('Local-only migration tests are confined to a dedicated loopback port and disposable database names', () => {
  assert.equal(validateTarget('postgresql://neondb_owner:synthetic@127.0.0.1:55435/cloudstay_hien_upgrade', { localTest: true }).isLocal, true);
  for (const raw of ['postgresql://neondb_owner:x@127.0.0.1:5434/neondb',
    'postgresql://neondb_owner:x@127.0.0.1:55435/production', url(ALLOWED_HOSTS[0])+ '&options=x']) {
    assert.throws(() => validateTarget(raw, { localTest: true }));
  }
});
