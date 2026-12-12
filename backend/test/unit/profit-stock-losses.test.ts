import { computeProfitSummary } from '../../src/utils/profit';

describe('profit with stock losses', () => {
  it('subtracts stock losses before net profit', () => {
    const summary = computeProfitSummary(749_500, 0, 78_500, 7_100);
    expect(summary.grossProfit).toBe(749_500);
    expect(summary.netProfit).toBe(663_900);
  });
});
