import { randomUUID } from 'node:crypto';

export class MockPaymentProvider {
  constructor(demo) {
    this.name = 'MOCK';
    this.demo = demo;
  }

  scenarioFor(bookingId) {
    return this.demo?.fixtures.get(bookingId?.toLowerCase()) ?? 'SUCCESS';
  }

  async charge({ bookingId, scenario } = {}) {
    const configured = this.scenarioFor(bookingId);
    if (configured === 'FAILURE' || (configured === 'FAIL_ONCE' && scenario === 'FAILURE')) {
      return { success: false, failureReason: 'Mock payment declined' };
    }
    return {
      success: true,
      transactionId: `MOCK-${randomUUID()}`
    };
  }
}
