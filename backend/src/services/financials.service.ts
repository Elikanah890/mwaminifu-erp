import prisma from '../config/database';
import { computeCogs, computeProfitSummary } from '../utils/profit';

/**
 * Single source of truth for balance-sheet figures used by the dashboard,
 * Finance Overview, Cash Flow and Valuation. Keeping these queries here stops
 * the same balance from being calculated (and disagreeing) on different pages.
 */
export class FinancialsService {
  /** Base-unit stock change recorded after `asOf`, per product. */
  private async stockDeltaAfter(shopId: string, asOf: Date) {
    const rows = await prisma.stockMovement.groupBy({
      by: ['productId'],
      where: { shopId, createdAt: { gt: asOf } },
      _sum: { quantity: true },
    });
    return new Map<string, number>(rows.map((r) => [r.productId, r._sum.quantity || 0]));
  }

  /** Credit receivable reconstructed from the credit ledger up to `asOf`. */
  private async creditReceivableAsOf(shopId: string, asOf: Date) {
    const entries = await prisma.creditLedgerEntry.findMany({
      where: { customer: { shopId, isArchived: false }, createdAt: { lte: asOf } },
      orderBy: { createdAt: 'desc' },
      select: { customerId: true, balanceAfter: true },
    });
    const latest = new Map<string, number>();
    for (const entry of entries) {
      if (!latest.has(entry.customerId)) latest.set(entry.customerId, entry.balanceAfter);
    }
    return [...latest.values()].reduce((sum, value) => sum + Math.max(0, value), 0);
  }

  /**
   * Cash balance = cash ledger + owner capital injections − owner drawings.
   * Capital movements are not posted to the cash ledger, so they are added here
   * to keep every page (dashboard, finance, cash flow, valuation) identical.
   */
  async getCashBalance(shopId: string, asOf?: Date): Promise<number> {
    const dateFilter = asOf ? { createdAt: { lte: asOf } } : {};
    const [cash, capital] = await Promise.all([
      prisma.cashTransaction.aggregate({
        where: { shopId, ...dateFilter },
        _sum: { amount: true },
      }),
      prisma.ownerCapitalTransaction.findMany({
        where: { shopId, ...dateFilter },
        select: { type: true, amount: true },
      }),
    ]);
    const capitalNet = capital.reduce(
      (sum, tx) => sum + (tx.type === 'OPENING_STOCK' ? 0 : tx.type === 'DRAWING' ? -tx.amount : tx.amount),
      0
    );
    return (cash._sum.amount || 0) + capitalNet;
  }

  /** Cash balances by money account: drawer, mobile money, Mixx, bank. */
  async getCashAccounts(shopId: string, asOf?: Date) {
    const dateFilter = asOf ? { createdAt: { lte: asOf } } : {};
    const [cash, capital] = await Promise.all([
      prisma.cashTransaction.findMany({
        where: { shopId, ...dateFilter },
        select: { amount: true, method: true },
      }),
      prisma.ownerCapitalTransaction.findMany({
        where: { shopId, ...dateFilter },
        select: { type: true, amount: true, method: true },
      }),
    ]);
    const buckets = { drawer: 0, mpesa: 0, mixx: 0, bank: 0, other: 0 };
    const bucket = (method?: string | null) => {
      const value = (method || 'cash').toLowerCase();
      if (value === 'cash') return 'drawer';
      if (value === 'mobile') return 'mpesa';
      if (value === 'mixx' || value === 'tigo') return 'mixx';
      if (value === 'bank' || value === 'card') return 'bank';
      if (['mpesa', 'airtel', 'halopesa'].includes(value)) return 'mpesa';
      return 'other';
    };
    for (const tx of cash) {
      buckets[bucket(tx.method)] += tx.amount;
    }
    for (const tx of capital) {
      if (tx.type === 'OPENING_STOCK') continue;
      const amount = tx.type === 'DRAWING' ? -Math.abs(tx.amount) : Math.abs(tx.amount);
      buckets[bucket(tx.method)] += amount;
    }
    return {
      ...buckets,
      total: buckets.drawer + buckets.mpesa + buckets.mixx + buckets.bank + buckets.other,
    };
  }

  /** Outstanding supplier payables (cancelled purchases excluded). */
  async getSupplierPayables(shopId: string): Promise<number> {
    const purchases = await prisma.purchase.findMany({
      where: {
        shopId,
        deletedAt: null,
        paymentStatus: { in: ['UNPAID', 'PARTIAL'] },
        status: { not: 'CANCELLED' },
      },
      select: { total: true, amountPaid: true, returnedValue: true },
    });
    return purchases.reduce(
      (sum, p) => sum + Math.max(0, p.total - p.amountPaid - (p.returnedValue || 0)),
      0
    );
  }

  /**
   * One profit calculation for every page.
   * Revenue − COGS = gross profit; − approved expenses − stock losses = net profit.
   */
  async getProfitForRange(shopId: string, fromDate: Date, toDate: Date) {
    const [sales, saleItems, expenses, damages, adjustments] = await Promise.all([
      prisma.sale.findMany({
        where: { shopId, status: 'COMPLETED', saleDate: { gte: fromDate, lte: toDate } },
        select: { grandTotal: true, discount: true },
      }),
      prisma.saleItem.findMany({
        where: { sale: { shopId, status: 'COMPLETED', saleDate: { gte: fromDate, lte: toDate } } },
        select: { quantity: true, costPrice: true, baseUnitsPerConfig: true },
      }),
      prisma.expense.findMany({
        where: { shopId, deletedAt: null, approvalStatus: 'APPROVED', expenseDate: { gte: fromDate, lte: toDate } },
        select: { amount: true, category: true },
      }),
      prisma.damageReport.findMany({
        where: { shopId, status: 'APPROVED', decidedAt: { gte: fromDate, lte: toDate } },
        select: { lossAmount: true },
      }),
      prisma.stockAdjustment.findMany({
        where: { shopId, createdAt: { gte: fromDate, lte: toDate }, quantityChange: { lt: 0 }, source: 'MANUAL' },
        select: { quantityChange: true, product: { select: { costPrice: true } } },
      }),
    ]);

    const totalRevenue = sales.reduce((sum, sale) => sum + sale.grandTotal, 0);
    const totalDiscounts = sales.reduce((sum, sale) => sum + sale.discount, 0);
    const totalExpenses = expenses.reduce((sum, expense) => sum + expense.amount, 0);
    const cogs = computeCogs(saleItems);
    const damageLosses = damages.reduce((sum, report) => sum + (report.lossAmount || 0), 0);
    const adjustmentLosses = adjustments.reduce(
      (sum, adjustment) => sum + Math.abs(adjustment.quantityChange) * (adjustment.product?.costPrice || 0),
      0
    );
    const totalStockLosses = Math.round((damageLosses + adjustmentLosses) * 100) / 100;
    const profit = computeProfitSummary(totalRevenue, cogs, totalExpenses, totalStockLosses);

    return {
      summary: {
        totalRevenue,
        totalDiscounts,
        totalExpenses,
        totalStockLosses,
        damageLosses,
        adjustmentLosses,
        cogs: profit.cogs,
        grossProfit: profit.grossProfit,
        netProfit: profit.netProfit,
        grossMargin: profit.grossMargin,
        netMargin: profit.netMargin,
        estimatedProfit: profit.netProfit,
      },
      expensesByCategory: Object.entries(
        expenses.reduce((acc, expense) => {
          acc[expense.category] = (acc[expense.category] || 0) + expense.amount;
          return acc;
        }, {} as Record<string, number>)
      ).map(([category, total]) => ({ category, total })),
    };
  }

  async getValuation(shopId: string, asOf?: Date) {
    const products = await prisma.product.findMany({
      where: { shopId, isActive: true },
      select: { id: true, costPrice: true, stockQuantity: true },
    });
    const delta = asOf ? await this.stockDeltaAfter(shopId, asOf) : null;
    const stockValue = products.reduce(
      (sum, p) => sum + p.costPrice * Math.max(0, p.stockQuantity - (delta?.get(p.id) || 0)),
      0
    );

    const [cashBalance, creditReceivable, loansOutstanding, supplierPayables, businessAssets] = await Promise.all([
      this.getCashBalance(shopId, asOf),
      asOf
        ? this.creditReceivableAsOf(shopId, asOf)
        : prisma.customer
            .aggregate({ where: { shopId, isArchived: false }, _sum: { outstandingBalance: true } })
            .then((r) => r._sum.outstandingBalance || 0),
      asOf
        ? prisma.loan
            .findMany({
              where: { shopId, deletedAt: null, createdAt: { lte: asOf } },
              select: {
                amount: true,
                repayments: { where: { repaymentDate: { lte: asOf } }, select: { amount: true } },
              },
            })
            .then((loans) =>
              loans.reduce(
                (sum, loan) =>
                  sum + Math.max(0, loan.amount - loan.repayments.reduce((s, r) => s + r.amount, 0)),
                0
              )
            )
        : prisma.loan
            .aggregate({ where: { shopId, status: 'ACTIVE' }, _sum: { remainingBalance: true } })
            .then((r) => r._sum.remainingBalance || 0),
      this.getSupplierPayables(shopId),
      prisma.businessAsset
        .aggregate({ where: { shopId, ...(asOf ? { acquiredAt: { lte: asOf } } : {}) }, _sum: { amount: true } })
        .then((r) => r._sum.amount || 0),
    ]);

    const totalAssets = stockValue + Math.max(0, cashBalance) + creditReceivable + businessAssets;
    const totalLiabilities = loansOutstanding + supplierPayables;
    const net = totalAssets - totalLiabilities;

    return {
      summary: {
        asOf: asOf ? asOf.toISOString() : null,
        stockValue,
        cashBalance,
        creditReceivable,
        loansOutstanding,
        supplierPayables,
        businessAssets,
        totalAssets,
        totalLiabilities,
        net,
      },
      assets: [
        { name: 'stock', label: 'Stock Value', amount: stockValue },
        { name: 'cash', label: 'Cash Balance', amount: Math.max(0, cashBalance) },
        { name: 'credit', label: 'Credit Receivable', amount: creditReceivable },
        { name: 'businessAssets', label: 'Business assets', amount: businessAssets },
      ],
      liabilities: [
        { name: 'loans', label: 'Loans Outstanding', amount: loansOutstanding },
        { name: 'payables', label: 'Supplier Payables', amount: supplierPayables },
      ],
    };
  }
}

export const financialsService = new FinancialsService();
