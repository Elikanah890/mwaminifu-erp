import { maxLineDiscount } from '../../src/utils/discount';

describe('product discount caps', () => {
  it('computes a percentage of the line total', () => {
    expect(maxLineDiscount(2_000, 3, 'PERCENT', 10)).toBe(600);
    expect(maxLineDiscount(2_000, 3, 'PERCENT', 0)).toBe(0);
    expect(maxLineDiscount(2_000, 3, 'PERCENT', 100)).toBe(6_000);
  });

  it('applies an amount cap per unit', () => {
    expect(maxLineDiscount(7_500, 1, 'AMOUNT', 375)).toBe(375);
    expect(maxLineDiscount(7_500, 2, 'AMOUNT', 375)).toBe(750);
  });

  it('clamps percentages and ignores zero limits', () => {
    expect(maxLineDiscount(1_000, 1, 'PERCENT', 150)).toBe(1_000);
    expect(maxLineDiscount(1_000, 1, 'AMOUNT', 0)).toBe(0);
  });
});
