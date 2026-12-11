import prisma from '../config/database';
import { resolveReportRange, ReportPeriod } from '../utils/report-period';
import { computeCogs, computeProfitSummary } from '../utils/profit';

export class ReportService {
  async salesReport(shopId: string, period: ReportPeriod = 'month', from?: string, to?: string) {
    const { fromDate, toDate } = this.getDateRange(period, from, to);

    const sales = await prisma.sale.findMany({
      where: {
        shopId,
        status: 'COMPLETED',
        saleDate: { gte: fromDate, lte: toDate },
      },
      include: {
        items: { include: { product: { select: { name: true } } } },
        user: { select: { name: true } },
        customer: { select: { name: true } },
      },
      orderBy: { saleDate: 'desc' },
    });

    const summary = {
      totalSales: sales.reduce((s, sale) => s + sale.grandTotal, 0),
      totalItems: sales.reduce((s, sale) => s + sale.items.reduce((i, item) => i + item.quantity * (item.baseUnitsPerConfig || 1), 0), 0),
      averageTicket: sales.length > 0
        ? sales.reduce((s, sale) => s + sale.grandTotal, 0) / sales.length
        : 0,
      totalTransactions: sales.length,
    };

    return { summary, data: sales };
  }

  async inventoryValuation(shopId: string) {
    const products = await prisma.product.findMany({
      where: { shopId, isActive: true },
      select: { name: true, sku: true, costPrice: true, sellingPrice: true, stockQuantity: true },
      orderBy: { name: 'asc' },
    });

    const totalValue = products.reduce((s, p) => s + p.costPrice * p.stockQuantity, 0);
    const totalRetailValue = products.reduce((s, p) => s + p.sellingPrice * p.stockQuantity, 0);
    const totalItems = products.reduce((s, p) => s + p.stockQuantity, 0);

    return {
      summary: { totalValue, totalRetailValue, totalItems, totalProducts: products.length },
      data: products,
    };
  }

  async profitReport(shopId: string, period: ReportPeriod = 'month', from?: string, to?: string) {
    const { fromDate, toDate } = this.getDateRange(period, from, to);

    const [sales, expenses, saleItems, damageReports] = await Promise.all([
      prisma.sale.findMany({
        where: { shopId, status: 'COMPLETED', saleDate: { gte: fromDate, lte: toDate } },
        select: { grandTotal: true, discount: true, saleDate: true },
      }),
      prisma.expense.findMany({
        where: { shopId, deletedAt: null, expenseDate: { gte: fromDate, lte: toDate } },
        select: { amount: true, category: true },
      }),
      prisma.saleItem.findMany({
        where: { sale: { shopId, status: 'COMPLETED', saleDate: { gte: fromDate, lte: toDate } } },
        select: { quantity: true, costPrice: true, baseUnitsPerConfig: true },
      }),
      prisma.damageReport.findMany({
        where: { shopId, status: 'APPROVED', decidedAt: { gte: fromDate, lte: toDate } },
        select: { lossAmount: true },
      }),
    ]);

    const totalRevenue = sales.reduce((s, sale) => s + sale.grandTotal, 0);
    const totalDiscounts = sales.reduce((s, sale) => s + sale.discount, 0);
    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
    const cogs = computeCogs(saleItems);
    const totalStockLosses = damageReports.reduce((sum, report) => sum + (report.lossAmount || 0), 0);
    const profit = computeProfitSummary(totalRevenue, cogs, totalExpenses, totalStockLosses);
    const grossProfit = profit.grossProfit;
    const netProfit = profit.netProfit;

    return {
      summary: {
        totalRevenue,
        totalDiscounts,
        totalExpenses,
        totalStockLosses,
        cogs,
        grossProfit,
        netProfit,
        estimatedProfit: netProfit,
      },
      expensesByCategory: this.groupByCategory(expenses),
    };
  }

  async expensesReport(shopId: string, period: ReportPeriod = 'month', from?: string, to?: string) {
    const { fromDate, toDate } = this.getDateRange(period, from, to);

    const expenses = await prisma.expense.findMany({
      where: { shopId, deletedAt: null, expenseDate: { gte: fromDate, lte: toDate } },
      include: { user: { select: { name: true } } },
      orderBy: { expenseDate: 'desc' },
    });

    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);

    return {
      summary: { totalExpenses, totalTransactions: expenses.length },
      byCategory: this.groupByCategory(expenses.map((e) => ({ amount: e.amount, category: e.category }))),
      data: expenses,
    };
  }

  async creditReport(shopId: string, period?: ReportPeriod, from?: string, to?: string) {
    // Without a period the report keeps its original "current balance" meaning.
    if (!period) {
      const customers = await prisma.customer.findMany({
        where: { shopId, isArchived: false, outstandingBalance: { gt: 0 } },
        orderBy: { outstandingBalance: 'desc' },
      });
      const totalOutstanding = customers.reduce((s, c) => s + c.outstandingBalance, 0);
      return {
        summary: { asOf: null, totalOutstanding, customersWithDebt: customers.length },
        data: customers,
      };
    }

    const { to: asOf } = resolveReportRange(period, from, to);
    const customers = await prisma.customer.findMany({
      where: { shopId, isArchived: false },
      select: { id: true, name: true, phone: true, outstandingBalance: true },
    });
    const entries = await prisma.creditLedgerEntry.findMany({
      where: { customer: { shopId, isArchived: false }, createdAt: { lte: asOf } },
      orderBy: { createdAt: 'desc' },
      select: { customerId: true, balanceAfter: true },
    });
    const latest = new Map<string, number>();
    for (const entry of entries) {
      if (!latest.has(entry.customerId)) latest.set(entry.customerId, entry.balanceAfter);
    }
    const data = customers
      .map((c) => ({ ...c, outstandingBalance: latest.get(c.id) ?? 0 }))
      .filter((c) => c.outstandingBalance > 0)
      .sort((a, b) => b.outstandingBalance - a.outstandingBalance);
    const totalOutstanding = data.reduce((s, c) => s + c.outstandingBalance, 0);

    return {
      summary: { asOf: asOf.toISOString(), totalOutstanding, customersWithDebt: data.length },
      data,
    };
  }

  async loansReport(shopId: string) {
    const loans = await prisma.loan.findMany({
      where: { shopId },
      include: { repayments: true },
      orderBy: { createdAt: 'desc' },
    });

    const totalBorrowed = loans.reduce((s, l) => s + l.amount, 0);
    const totalOutstanding = loans.reduce((s, l) => s + l.remainingBalance, 0);
    const totalRepaid = totalBorrowed - totalOutstanding;

    return {
      summary: { totalBorrowed, totalOutstanding, totalRepaid, totalLoans: loans.length },
      data: loans,
    };
  }

  async cashFlowReport(shopId: string, period: ReportPeriod = 'month', from?: string, to?: string) {
    const { fromDate, toDate } = this.getDateRange(period, from, to);

    const [sales, expenses, creditPayments] = await Promise.all([
      prisma.sale.findMany({
        where: { shopId, status: 'COMPLETED', saleDate: { gte: fromDate, lte: toDate } },
        select: { grandTotal: true, paymentDetails: true, saleDate: true },
      }),
      prisma.expense.findMany({
        where: { shopId, deletedAt: null, expenseDate: { gte: fromDate, lte: toDate } },
        select: { amount: true, expenseDate: true },
      }),
      prisma.creditPayment.findMany({
        where: {
          customer: { shopId },
          paymentDate: { gte: fromDate, lte: toDate },
        },
        select: { amount: true, paymentDate: true },
      }),
    ]);

    const totalInflow = sales.reduce((s, sale) => s + sale.grandTotal, 0) +
      creditPayments.reduce((s, p) => s + p.amount, 0);
    const totalOutflow = expenses.reduce((s, e) => s + e.amount, 0);

    return {
      summary: {
        totalInflow,
        totalOutflow,
        netCashFlow: totalInflow - totalOutflow,
        creditCollections: creditPayments.reduce((s, p) => s + p.amount, 0),
      },
    };
  }

  async employeeReport(shopId: string, period: ReportPeriod = 'month', from?: string, to?: string) {
    const { fromDate, toDate } = this.getDateRange(period, from, to);

    const employees = await prisma.employee.findMany({
      where: { shopId, isActive: true },
      include: { user: { select: { name: true } } },
    });

    const employeeStats = await Promise.all(
      employees.map(async (emp) => {
        const sales = await prisma.sale.findMany({
          where: { shopId, userId: emp.userId, status: 'COMPLETED', saleDate: { gte: fromDate, lte: toDate } },
          select: { grandTotal: true },
        });

        return {
          employeeId: emp.id,
          name: emp.user.name,
          role: emp.role,
          totalSales: sales.reduce((s, sale) => s + sale.grandTotal, 0),
          totalTransactions: sales.length,
        };
      })
    );

    return { data: employeeStats };
  }

  async paymentMethodsReport(shopId: string, period: ReportPeriod = 'month', from?: string, to?: string) {
    const { fromDate, toDate } = this.getDateRange(period, from, to);

    const sales = await prisma.sale.findMany({
      where: { shopId, status: 'COMPLETED', saleDate: { gte: fromDate, lte: toDate } },
      select: { paymentDetails: true },
    });

    const breakdown: Record<string, number> = {};
    for (const sale of sales) {
      const payments = (sale.paymentDetails as Array<{ method: string; amount: number }>) || [];
      for (const payment of payments) {
        breakdown[payment.method] = (breakdown[payment.method] || 0) + payment.amount;
      }
    }

    return { data: breakdown };
  }

  async stockLossesReport(shopId: string, period: ReportPeriod = 'month', from?: string, to?: string) {
    const { fromDate, toDate } = this.getDateRange(period, from, to);
    const rows = await prisma.damageReport.findMany({
      where: { shopId, status: 'APPROVED', createdAt: { gte: fromDate, lte: toDate } },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
    const totalLoss = Math.round(rows.reduce((sum, r) => sum + (r.lossAmount || 0), 0) * 100) / 100;
    return { rows, summary: { totalLoss, count: rows.length } };
  }

  private getDateRange(period: ReportPeriod, from?: string, to?: string) {
    const { from: fromDate, to: toDate } = resolveReportRange(period, from, to);
    return { fromDate, toDate };
  }

  private groupByCategory(items: Array<{ amount: number; category: string }>) {
    const grouped: Record<string, number> = {};
    for (const item of items) {
      grouped[item.category] = (grouped[item.category] || 0) + item.amount;
    }
    return Object.entries(grouped).map(([category, total]) => ({ category, total }));
  }
}

export const reportService = new ReportService();
