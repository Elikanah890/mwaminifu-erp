import {
  returnableLines,
  normalizeReturnRequest,
  validateReturnRequest,
  computeReturnValue,
  computeSupplierBalance,
} from '../../src/utils/supplier-return';

const items = [
  {
    productId: 'p1',
    quantity: 10,
    unitCost: 1_000,
    baseUnits: 1,
    receivedQuantity: 10,
    returnedQuantity: 2,
  },
  {
    productId: 'p2',
    quantity: 4,
    unitCost: 25_000,
    baseUnits: 12,
    receivedQuantity: 4,
    returnedQuantity: 0,
  },
];

describe('returnableLines', () => {
  it('computes remaining quantity and base units', () => {
    const lines = returnableLines(items);
    expect(lines[0].remainingQuantity).toBe(8);
    expect(lines[1].remainingQuantity).toBe(4);
    expect(lines[1].remainingBaseUnits).toBe(48);
  });

  it('never reports a negative remaining quantity', () => {
    const lines = returnableLines([
      { productId: 'x', quantity: 2, unitCost: 1, receivedQuantity: 2, returnedQuantity: 5 },
    ]);
    expect(lines[0].remainingQuantity).toBe(0);
  });
});

describe('normalizeReturnRequest', () => {
  it('merges duplicate lines', () => {
    expect(
      normalizeReturnRequest([
        { productId: 'p1', quantity: 2 },
        { productId: 'p1', quantity: 3 },
      ])
    ).toEqual([{ productId: 'p1', quantity: 5 }]);
  });
});

describe('validateReturnRequest', () => {
  it('rejects an empty request', () => {
    expect(validateReturnRequest(items, [])).toMatch(/select at least one/i);
  });

  it('rejects a product that was not purchased', () => {
    expect(validateReturnRequest(items, [{ productId: 'zz', quantity: 1 }])).toMatch(/not part/i);
  });

  it('rejects non-positive quantities', () => {
    expect(validateReturnRequest(items, [{ productId: 'p1', quantity: 0 }])).toMatch(/greater than zero/i);
  });

  it('rejects returning more than the remaining received quantity', () => {
    // p1 received 10, already returned 2 -> 8 remaining.
    expect(validateReturnRequest(items, [{ productId: 'p1', quantity: 9 }])).toMatch(/exceeds/i);
  });

  it('rejects split duplicate lines that exceed the remainder together', () => {
    expect(
      validateReturnRequest(items, [
        { productId: 'p1', quantity: 5 },
        { productId: 'p1', quantity: 5 },
      ])
    ).toMatch(/exceeds/i);
  });

  it('accepts a valid partial return', () => {
    expect(validateReturnRequest(items, [{ productId: 'p1', quantity: 8 }])).toBeNull();
  });
});

describe('computeReturnValue', () => {
  it('values returned goods at their purchase unit cost', () => {
    expect(
      computeReturnValue(items, [
        { productId: 'p1', quantity: 2 },
        { productId: 'p2', quantity: 1 },
      ])
    ).toBe(2 * 1_000 + 1 * 25_000);
  });
});

describe('computeSupplierBalance', () => {
  it('reduces the payable for an unpaid purchase (partial return)', () => {
    const r = computeSupplierBalance(1_000_000, 0, 300_000);
    expect(r.remainingPayable).toBe(700_000);
    expect(r.creditAmount).toBe(0);
  });

  it('reduces the payable for a partially paid purchase', () => {
    const r = computeSupplierBalance(1_000_000, 200_000, 300_000);
    expect(r.remainingPayable).toBe(500_000);
    expect(r.creditAmount).toBe(0);
  });

  it('records a supplier credit for a fully paid purchase', () => {
    const r = computeSupplierBalance(1_000_000, 1_000_000, 300_000);
    expect(r.remainingPayable).toBe(0);
    expect(r.creditAmount).toBe(300_000);
  });

  it('settles the payable on a full return', () => {
    const r = computeSupplierBalance(1_000_000, 0, 1_000_000);
    expect(r.remainingPayable).toBe(0);
    expect(r.creditAmount).toBe(0);
  });

  it('caps credit when payments plus returns exceed the total', () => {
    const r = computeSupplierBalance(1_000_000, 900_000, 300_000);
    expect(r.remainingPayable).toBe(0);
    expect(r.creditAmount).toBe(200_000);
  });
});
