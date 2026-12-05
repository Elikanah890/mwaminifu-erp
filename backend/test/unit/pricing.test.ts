import { sellingUnitCost, isBelowCost } from '../../src/utils/pricing';

describe('pricing guards', () => {
  it('computes cost per selling unit for packs', () => {
    expect(sellingUnitCost(1_000, 12)).toBe(12_000);
    expect(sellingUnitCost(1_000, 1)).toBe(1_000);
    expect(sellingUnitCost(null)).toBe(0);
  });

  it('flags a price below cost', () => {
    expect(isBelowCost(9_000, 10_000)).toBe(true);
    expect(isBelowCost(10_000, 10_000)).toBe(false);
    expect(isBelowCost(11_000, 10_000)).toBe(false);
  });

  it('never blocks products without a cost price', () => {
    expect(isBelowCost(0, 0)).toBe(false);
  });
});
