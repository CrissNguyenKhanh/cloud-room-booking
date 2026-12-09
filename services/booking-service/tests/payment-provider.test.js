import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPaymentDemo } from '../src/config/payment-demo.js';
import { MockPaymentProvider } from '../src/services/payment-provider.js';

const first = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const lab = {
  NODE_ENV: 'test',
  BOOKING_DATABASE_URL: 'postgresql://booking_test:example@localhost/h02_test',
  PAYMENT_MOCK_DEMO_ENABLED: 'true',
  PAYMENT_MOCK_LAB_TARGET: 'postgresql://booking_test@localhost:5432/h02_test',
  PAYMENT_MOCK_FIXTURES: JSON.stringify({ [first]: 'FAIL_ONCE' })
};

test('requires explicit enablement and an exact non-production lab target', () => {
  assert.equal(loadPaymentDemo({}), null);
  assert.throws(() => loadPaymentDemo({ ...lab, NODE_ENV: 'production' }), /payment demo/i);
  assert.throws(() => loadPaymentDemo({ ...lab, PAYMENT_MOCK_LAB_TARGET: '' }), /payment demo/i);
  assert.throws(() => loadPaymentDemo({
    ...lab, BOOKING_DATABASE_URL: 'postgresql://booking_test@localhost/unrelated'
  }), /payment demo/i);
  assert.throws(() => loadPaymentDemo({
    ...lab, BOOKING_DATABASE_URL: lab.BOOKING_DATABASE_URL + '?host=unapproved.example'
  }), /payment demo/i);
  assert.throws(() => loadPaymentDemo({ ...lab, PAYMENT_MOCK_FIXTURES: '{"bad":"FAILURE"}' }), /payment demo/i);
  assert.equal(loadPaymentDemo(lab).fixtures.get(first), 'FAIL_ONCE');
});

test('only listed bookings have a demo mode and the MOCK provider defaults to success', async () => {
  const provider = new MockPaymentProvider(loadPaymentDemo(lab));
  assert.equal(provider.scenarioFor(first), 'FAIL_ONCE');
  assert.equal(provider.scenarioFor(other), 'SUCCESS');
  assert.equal((await provider.charge({})).success, true);
  assert.equal((await new MockPaymentProvider().charge({ bookingId: first, scenario: 'FAILURE' })).success, true);
  assert.equal((await provider.charge({ bookingId: other, scenario: 'FAILURE' })).success, true);
  assert.deepEqual(await provider.charge({ bookingId: first, scenario: 'FAILURE' }), {
    success: false, failureReason: 'Mock payment declined'
  });
});
