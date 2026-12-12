const prismaMock = {
  shift: { findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
  cashTransaction: { aggregate: jest.fn() },
  shop: { findUnique: jest.fn() },
  user: { findUnique: jest.fn() },
  notification: { create: jest.fn() },
  auditLog: { create: jest.fn() },
  $transaction: jest.fn(),
};
jest.mock('../../src/config/database', () => ({ __esModule: true, default: prismaMock }));

import { ShiftController } from '../../src/controllers/shift.controller';

function resMock() {
  return { status: jest.fn().mockReturnThis(), json: jest.fn() };
}

describe('ShiftController expected cash', () => {
  const controller = new ShiftController();
  beforeEach(() => jest.clearAllMocks());

  it('counts only this shift cash and returns 27,300 expected', async () => {
    prismaMock.shift.findFirst.mockResolvedValue({ id: 'sh1', shopId: 's1', userId: 'u1', openingCashBalance: 10_000, startedAt: new Date() });
    prismaMock.cashTransaction.aggregate.mockResolvedValue({ _sum: { amount: 17_300 } });
    prismaMock.shop.findUnique.mockResolvedValue({ id: 's1', ownerId: 'o1', currency: 'TZS' });
    prismaMock.user.findUnique.mockResolvedValue({ name: 'Dauson' });
    prismaMock.$transaction.mockImplementation(async (fn: any) => fn({ shift: { update: jest.fn().mockResolvedValue({ id: 'sh1', expectedCash: 27_300 }) }, notification: { create: jest.fn() } }));
    const res = resMock();
    await controller.closeShift({ body: { countedCash: 27_300 }, user: { userId: 'u1', shopId: 's1' }, params: {} } as any, res as any, jest.fn());
    const agg = prismaMock.cashTransaction.aggregate.mock.calls[0][0].where;
    expect(agg.shiftId).toBe('sh1');
    expect(agg.method).toBe('cash');
    expect(res.json.mock.calls[0][0].data.discrepancy).toBe(0);
  });

  it('rejects a decision from another shop owner', async () => {
    prismaMock.shift.findUnique.mockResolvedValue({ id: 'sh1', shopId: 's1', shop: { ownerId: 'other' }, discrepancyDecision: null });
    const res = resMock();
    await controller.decideDiscrepancy({ body: { decision: 'ACCEPTED' }, user: { userId: 'u1' }, params: { id: 'sh1' } } as any, res as any, jest.fn());
    expect(res.status).toHaveBeenCalledWith(404);
  });
});
