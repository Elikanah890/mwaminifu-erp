import { maxLineDiscount } from '../../src/utils/discount';

describe('product discount caps', () => {
  it('computes a percentage of the line total', () => {
    expect(maxLineDiscount(2_000, 3, 10)).toBe(600);
    expect(maxLineDiscount(2_000, 3, 0)).toBe(0);
    expect(maxLineDiscount(2_000, 3, 100)).toBe(6_000);
  });

  it('clamps percentages to 0–100', () => {
    expect(maxLineDiscount(1_000, 1, -5)).toBe(0);
    expect(maxLineDiscount(1_000, 1, 150)).toBe(1_000);
  });
});
