import { resolveReportRange, eatDateKey, businessDateStart, businessDateEnd } from '../../src/utils/report-period';
import { computeCogs, computeProfitSummary } from '../../src/utils/profit';

// 1 Dec 2026, 08:00 in Dar es Salaam (UTC+3) = 05:00 UTC.
const NOW = new Date('2026-12-01T05:00:00.000Z');

const iso = (d: Date) => d.toISOString();

describe('resolveReportRange (business timezone UTC+3)', () => {
  it('today covers the EAT calendar day, not the UTC day', () => {
    const { from, to } = resolveReportRange('today', undefined, undefined, NOW);
    expect(iso(from)).toBe('2026-11-30T21:00:00.000Z'); // 1 Dec 00:00 EAT
    expect(iso(to)).toBe('2026-12-01T20:59:59.999Z'); // 1 Dec 23:59:59.999 EAT
  });

  it('yesterday is the previous EAT calendar day', () => {
    const { from, to } = resolveReportRange('yesterday', undefined, undefined, NOW);
    expect(iso(from)).toBe('2026-11-29T21:00:00.000Z'); // 30 Nov 00:00 EAT
    expect(iso(to)).toBe('2026-11-30T20:59:59.999Z');
  });

  it('this week is Monday–Sunday in EAT', () => {
    const { from, to } = resolveReportRange('week', undefined, undefined, NOW);
    // 1 Dec 2026 is a Tuesday; week starts Monday 30 Nov.
    expect(iso(from)).toBe('2026-11-29T21:00:00.000Z');
    expect(iso(to)).toBe('2026-12-06T20:59:59.999Z');
  });

  it('last week is the previous Monday–Sunday week', () => {
    const { from, to } = resolveReportRange('lastWeek', undefined, undefined, NOW);
    expect(iso(from)).toBe('2026-11-22T21:00:00.000Z'); // Mon 23 Nov 00:00 EAT
    expect(iso(to)).toBe('2026-11-29T20:59:59.999Z'); // Sun 29 Nov end of day
  });

  it('last 7 days is a rolling window that includes today', () => {
    const { from, to } = resolveReportRange('last7', undefined, undefined, NOW);
    expect(iso(from)).toBe('2026-11-24T21:00:00.000Z'); // 25 Nov 00:00 EAT
    expect(iso(to)).toBe('2026-12-01T20:59:59.999Z');
  });

  it('last 30 days is a rolling window that includes today', () => {
    const { from, to } = resolveReportRange('last30', undefined, undefined, NOW);
    expect(iso(from)).toBe('2026-11-01T21:00:00.000Z'); // 2 Nov 00:00 EAT
    expect(iso(to)).toBe('2026-12-01T20:59:59.999Z');
  });

  it('this month uses real calendar month boundaries (December)', () => {
    const { from, to } = resolveReportRange('month', undefined, undefined, NOW);
    expect(iso(from)).toBe('2026-11-30T21:00:00.000Z');
    expect(iso(to)).toBe('2026-12-31T20:59:59.999Z');
  });

  it('last month returns the complete previous calendar month (November)', () => {
    const { from, to } = resolveReportRange('lastMonth', undefined, undefined, NOW);
    expect(iso(from)).toBe('2026-10-31T21:00:00.000Z'); // 1 Nov 00:00 EAT
    expect(iso(to)).toBe('2026-11-30T20:59:59.999Z'); // 30 Nov end of day EAT
  });

  it('this year and last year use calendar years', () => {
    const thisYear = resolveReportRange('year', undefined, undefined, NOW);
    expect(iso(thisYear.from)).toBe('2025-12-31T21:00:00.000Z');
    expect(iso(thisYear.to)).toBe('2026-12-31T20:59:59.999Z');

    const lastYear = resolveReportRange('lastYear', undefined, undefined, NOW);
    expect(iso(lastYear.from)).toBe('2024-12-31T21:00:00.000Z');
    expect(iso(lastYear.to)).toBe('2025-12-31T20:59:59.999Z');
  });

  it('custom range uses EAT day boundaries and swaps reversed input', () => {
    const forward = resolveReportRange('custom', '2026-11-01', '2026-11-30', NOW);
    expect(iso(forward.from)).toBe('2026-10-31T21:00:00.000Z');
    expect(iso(forward.to)).toBe('2026-11-30T20:59:59.999Z');

    const reversed = resolveReportRange('custom', '2026-11-30', '2026-11-01', NOW);
    expect(iso(reversed.from)).toBe('2026-10-31T21:00:00.000Z');
    expect(iso(reversed.to)).toBe('2026-11-30T20:59:59.999Z');
  });

  it('includes a sale made just after local midnight on the 1st (regression)', () => {
    const { from, to } = resolveReportRange('month', undefined, undefined, NOW);
    // 1 Dec 2026 00:30 EAT = 30 Nov 2026 21:30 UTC — inside December, outside UTC November.
    const earlySale = new Date('2026-11-30T21:30:00.000Z');
    expect(earlySale.getTime()).toBeGreaterThanOrEqual(from.getTime());
    expect(earlySale.getTime()).toBeLessThanOrEqual(to.getTime());
  });

  it('does not include the last UTC day of the previous month', () => {
    const { from } = resolveReportRange('month', undefined, undefined, NOW);
    const novemberSale = new Date('2026-11-30T12:00:00.000Z'); // 30 Nov 15:00 EAT
    expect(novemberSale.getTime()).toBeLessThan(from.getTime());
  });

  it('parses business-date filters as inclusive EAT days', () => {
    expect(iso(businessDateStart('2026-11-30')!)).toBe('2026-11-29T21:00:00.000Z');
    expect(iso(businessDateEnd('2026-11-30')!)).toBe('2026-11-30T20:59:59.999Z');
    expect(businessDateStart('not-a-date')).toBeNull();
  });

  it('formats date keys in the business timezone', () => {
    expect(eatDateKey(new Date('2026-11-30T21:30:00.000Z'))).toBe('2026-12-01');
  });
});

describe('profit maths', () => {
  it('computes COGS from base units', () => {
    const cogs = computeCogs([
      { quantity: 2, costPrice: 1000, baseUnitsPerConfig: 1 },
      { quantity: 3, costPrice: 500, baseUnitsPerConfig: 2 },
    ]);
    expect(cogs).toBe(2 * 1000 + 3 * 500 * 2);
  });

  it('derives gross and net profit (client example)', () => {
    const summary = computeProfitSummary(5_000_000, 3_000_000, 500_000);
    expect(summary.grossProfit).toBe(2_000_000);
    expect(summary.netProfit).toBe(1_500_000);
    expect(summary.grossMargin).toBeCloseTo(40, 5);
    expect(summary.netMargin).toBeCloseTo(30, 5);
  });

  it('handles zero revenue without dividing by zero', () => {
    const summary = computeProfitSummary(0, 0, 0);
    expect(summary.grossProfit).toBe(0);
    expect(summary.netProfit).toBe(0);
    expect(summary.grossMargin).toBe(0);
  });
});
