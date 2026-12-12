const prismaMock = {
  sale: { findMany: jest.fn() },
  saleItem: { findMany: jest.fn() },
  expense: { findMany: jest.fn() },
  damageReport: { findMany: jest.fn() },
  stockAdjustment: { findMany: jest.fn() },
  cashTransaction: { findMany: jest.fn(), aggregate: jest.fn() },
  ownerCapitalTransaction: { findMany: jest.fn() },
};
jest.mock('../../src/config/database', () => ({ __esModule: true, default: prismaMock }));

import { financialsService } from '../../src/services/financials.service';

describe('financialsService.getProfitForRange', () => {
  beforeEach(() => jest.clearAllMocks());

  it('does not subtract sale stock adjustments as losses', async () => {
    prismaMock.sale.findMany.mockResolvedValue([{ grandTotal: 4_000, discount: 0 }]);
    prismaMock.saleItem.findMany.mockResolvedValue([{ quantity: 1, costPrice: 3_000, baseUnitsPerConfig: 1 }]);
    prismaMock.expense.findMany.mockResolvedValue([]);
    prismaMock.damageReport.findMany.mockResolvedValue([]);
    prismaMock.stockAdjustment.findMany.mockResolvedValue([]);

    const result = await financialsService.getProfitForRange('shop', new Date('2026-12-01'), new Date('2026-12-31'));

    expect(result.summary.grossProfit).toBe(1_000);
    expect(result.summary.totalStockLosses).toBe(0);
    expect(result.summary.netProfit).toBe(1_000);
    expect(prismaMock.stockAdjustment.findMany.mock.calls[0][0].where.source).toBe('MANUAL');
  });

  it('subtracts manual stock losses once', async () => {
    prismaMock.sale.findMany.mockResolvedValue([{ grandTotal: 4_000, discount: 0 }]);
    prismaMock.saleItem.findMany.mockResolvedValue([{ quantity: 1, costPrice: 3_000, baseUnitsPerConfig: 1 }]);
    prismaMock.expense.findMany.mockResolvedValue([]);
    prismaMock.damageReport.findMany.mockResolvedValue([{ lossAmount: 100 }]);
    prismaMock.stockAdjustment.findMany.mockResolvedValue([]);

    const result = await financialsService.getProfitForRange('shop', new Date('2026-12-01'), new Date('2026-12-31'));

    expect(result.summary.totalStockLosses).toBe(100);
    expect(result.summary.netProfit).toBe(900);
  });
});


describe('financialsService.getCashAccounts', () => {
  beforeEach(() => jest.clearAllMocks());

  it('splits cash, M-Pesa, Mixx, bank, unknown methods and capital', async () => {
    prismaMock.cashTransaction.findMany.mockResolvedValue([
      { amount: 1_000, method: 'cash' },
      { amount: 500, method: 'mpesa' },
      { amount: 300, method: 'mixx' },
      { amount: 200, method: 'bank' },
      { amount: 50, method: 'other' },
    ]);
    prismaMock.cashTransaction.aggregate.mockResolvedValue({ _sum: { amount: 2_050 } });
    prismaMock.ownerCapitalTransaction.findMany.mockResolvedValue([
      { type: 'INJECTION', amount: 100, method: 'cash' },
      { type: 'INJECTION', amount: 100, method: 'bank' },
    ]);

    const accounts = await financialsService.getCashAccounts('shop');
    expect(accounts.drawer).toBe(1_100);
    expect(accounts.mpesa).toBe(500);
    expect(accounts.mixx).toBe(300);
    expect(accounts.bank).toBe(300);
    expect(accounts.other).toBe(50);
    expect(accounts.total).toBe(2_250);
    expect(await financialsService.getCashBalance('shop')).toBe(2_250);
  });
});
