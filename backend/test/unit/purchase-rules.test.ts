import {
  cancellationBlockReason,
  isPurchaseCancellable,
  purchaseOutstandingBalance,
  activePurchaseWhere,
} from '../../src/utils/purchase-rules';

describe('purchase cancellation rules', () => {
  it('allows cancelling an unreceived, unpaid purchase', () => {
    expect(cancellationBlockReason({ status: 'ORDERED', paymentStatus: 'UNPAID', amountPaid: 0 })).toBeNull();
    expect(isPurchaseCancellable({ status: 'ORDERED', paymentStatus: 'UNPAID', amountPaid: 0 })).toBe(true);
  });

  it('allows cancelling a draft purchase', () => {
    expect(isPurchaseCancellable({ status: 'DRAFT', paymentStatus: 'UNPAID', amountPaid: 0 })).toBe(true);
  });

  it('blocks a partially received purchase', () => {
    expect(cancellationBlockReason({ status: 'PARTIALLY_RECEIVED', paymentStatus: 'UNPAID', amountPaid: 0 }))
      .toMatch(/received/i);
  });

  it('blocks a fully received purchase', () => {
    expect(cancellationBlockReason({ status: 'RECEIVED', paymentStatus: 'UNPAID', amountPaid: 0 }))
      .toMatch(/received/i);
  });

  it('blocks a partially paid purchase', () => {
    expect(cancellationBlockReason({ status: 'ORDERED', paymentStatus: 'PARTIAL', amountPaid: 100 }))
      .toMatch(/payment/i);
  });

  it('blocks a fully paid purchase', () => {
    expect(cancellationBlockReason({ status: 'ORDERED', paymentStatus: 'PAID', amountPaid: 500 }))
      .toMatch(/payment/i);
  });

  it('blocks an already cancelled purchase (no repeated cancellation)', () => {
    expect(cancellationBlockReason({ status: 'CANCELLED', paymentStatus: 'UNPAID', amountPaid: 0 }))
      .toMatch(/already cancelled/i);
  });

  it('treats any recorded payment amount as paid, even with a stale status', () => {
    expect(cancellationBlockReason({ status: 'ORDERED', paymentStatus: 'UNPAID', amountPaid: 1 }))
      .toMatch(/payment/i);
  });
});

describe('purchase outstanding balance', () => {
  it('is zero for cancelled purchases', () => {
    expect(purchaseOutstandingBalance({ status: 'CANCELLED', total: 1_876_600, amountPaid: 0 })).toBe(0);
  });

  it('is zero for cancelled purchases even if a payment was recorded historically', () => {
    expect(purchaseOutstandingBalance({ status: 'CANCELLED', total: 1_876_600, amountPaid: 500_000 })).toBe(0);
  });

  it('is total minus paid for active purchases', () => {
    expect(purchaseOutstandingBalance({ status: 'ORDERED', total: 1_876_600, amountPaid: 600_000 })).toBe(1_276_600);
  });

  it('subtracts returned value from the outstanding balance', () => {
    expect(
      purchaseOutstandingBalance({ status: 'RECEIVED', total: 1_000_000, amountPaid: 200_000, returnedValue: 300_000 })
    ).toBe(500_000);
  });

  it('is zero when returns and payments cover the total', () => {
    expect(
      purchaseOutstandingBalance({ status: 'RECEIVED', total: 1_000_000, amountPaid: 900_000, returnedValue: 200_000 })
    ).toBe(0);
  });

  it('never returns a negative balance', () => {
    expect(purchaseOutstandingBalance({ status: 'ORDERED', total: 100, amountPaid: 200 })).toBe(0);
  });
});

describe('active purchase filter', () => {
  it('excludes cancelled purchases', () => {
    expect(activePurchaseWhere).toEqual({ status: { not: 'CANCELLED' } });
  });
});
