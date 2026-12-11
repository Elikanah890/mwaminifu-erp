import prisma from '../config/database';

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
