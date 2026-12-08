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

    const [sales, expenses, saleItems] = await Promise.all([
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
    ]);

    const totalRevenue = sales.reduce((s, sale) => s + sale.grandTotal, 0);
    const totalDiscounts = sales.reduce((s, sale) => s + sale.discount, 0);
    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
    const cogs = computeCogs(saleItems);
    const profit = computeProfitSummary(totalRevenue, cogs, totalExpenses);
    const grossProfit = profit.grossProfit;
    const netProfit = profit.netProfit;

    return {
      summary: {
        totalRevenue,
        totalDiscounts,
        totalExpenses,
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

  async discountsReport(shopId: string, period: ReportPeriod = 'month', from?: string, to?: string) {
    const { fromDate, toDate } = this.getDateRange(period, from, to);
    const items = await prisma.saleItem.findMany({
      where: {
        sale: { shopId, status: 'COMPLETED', saleDate: { gte: fromDate, lte: toDate } },
      },
      select: {
        quantity: true,
        unitPrice: true,
        originalUnitPrice: true,
        discount: true,
        total: true,
        unitName: true,
        product: { select: { name: true } },
        sale: {
          select: {
            id: true,
            receiptNumber: true,
            saleDate: true,
            discount: true,
            user: { select: { name: true } },
            customer: { select: { name: true } },
          },
        },
      },
      orderBy: { sale: { saleDate: 'desc' } },
      take: 5000,
    });

    const rows = items
      .map((item) => {
        const original = item.originalUnitPrice ?? item.unitPrice;
        const priceDiscount = Math.max(0, (original - item.unitPrice) * item.quantity);
        const discountAmount = Math.round((priceDiscount + (item.discount || 0)) * 100) / 100;
        return {
          id: `${item.sale.id}:${item.product.name}:${item.unitPrice}:${item.quantity}`,
          date: item.sale.saleDate,
          receiptNumber: item.sale.receiptNumber,
          cashier: item.sale.user?.name ?? null,
          customer: item.sale.customer?.name ?? null,
          product: item.product.name,
          quantity: item.quantity,
          unitName: item.unitName,
          originalUnitPrice: original,
          finalUnitPrice: item.unitPrice,
          discountAmount,
          total: item.total,
          saleDiscount: item.sale.discount,
        };
      })
      .filter((row) => row.discountAmount > 0.005);

    const globalDiscountSales = new Map<string, {
      date: Date;
      receiptNumber: string | null;
      cashier: string | null;
      customer: string | null;
      discount: number;
    }>();
    for (const item of items) {
      if ((item.sale.discount || 0) > 0.005 && !globalDiscountSales.has(item.sale.id)) {
        globalDiscountSales.set(item.sale.id, {
          date: item.sale.saleDate,
          receiptNumber: item.sale.receiptNumber,
          cashier: item.sale.user?.name ?? null,
          customer: item.sale.customer?.name ?? null,
          discount: item.sale.discount,
        });
      }
    }
    const globalRows = Array.from(globalDiscountSales.values()).map((sale, index) => ({
      id: `sale-discount:${index}:${sale.receiptNumber ?? sale.date.toISOString()}`,
      date: sale.date,
      receiptNumber: sale.receiptNumber,
      cashier: sale.cashier,
      customer: sale.customer,
      product: 'Punguzo la mauzo yote',
      quantity: 1,
      unitName: null,
      originalUnitPrice: 0,
      finalUnitPrice: 0,
      discountAmount: sale.discount,
      total: 0,
      saleDiscount: sale.discount,
    }));

    const allRows = [...rows, ...globalRows].sort((a, b) => b.date.getTime() - a.date.getTime());
    const totalDiscount = Math.round(allRows.reduce((sum, row) => sum + row.discountAmount, 0) * 100) / 100;
    return {
      rows: allRows,
      summary: { totalDiscount, transactions: allRows.length },
    };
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
