/**
 * One-off backfill: attach payment methods to existing cash transactions and
 * create the missing non-cash movements for historical sales, supplier
 * payments, credit collections and loan repayments.
 *
 * Safe to re-run: every insert computes the missing amount against what is
 * already recorded.
 *
 *   cd backend && npx tsx scripts/backfill-cash-methods.ts
 */
import 'dotenv/config';
import prisma from '../src/config/database';

const round2 = (n: number) => Math.round(n * 100) / 100;

async function main() {
  let updated = 0;
  let created = 0;

  // 1) Existing rows that were always cash-only.
  for (const type of ['SALE', 'PURCHASE', 'REFUND', 'ADJUSTMENT', 'LOAN_DISBURSEMENT']) {
    const result = await prisma.cashTransaction.updateMany({
      where: { type, method: null },
      data: { method: 'cash' },
    });
    updated += result.count;
  }

  const expenses = await prisma.expense.findMany({ select: { id: true, paymentMethod: true } });
  for (const expense of expenses) {
    const result = await prisma.cashTransaction.updateMany({
      where: { type: 'EXPENSE', reference: expense.id, method: null },
      data: { method: (expense.paymentMethod || 'cash').toLowerCase() },
    });
    updated += result.count;
  }

  const creditPayments = await prisma.creditPayment.findMany({
    select: {
      id: true,
      amount: true,
      method: true,
      paymentDate: true,
      createdAt: true,
      customer: { select: { shopId: true, name: true } },
    },
  });
  for (const payment of creditPayments) {
    const result = await prisma.cashTransaction.updateMany({
      where: { type: 'CREDIT_COLLECTION', reference: payment.id, method: null },
      data: { method: (payment.method || 'cash').toLowerCase() },
    });
    updated += result.count;
  }

  const loanRepayments = await prisma.loanRepayment.findMany({
    select: {
      id: true,
      amount: true,
      method: true,
      repaymentDate: true,
      loan: { select: { shopId: true } },
    },
  });
  for (const repayment of loanRepayments) {
    const result = await prisma.cashTransaction.updateMany({
      where: { type: 'LOAN_REPAYMENT', reference: repayment.id, method: null },
      data: { method: (repayment.method || 'cash').toLowerCase() },
    });
    updated += result.count;
  }

  // 2) Missing non-cash sale payments.
  const sales = await prisma.sale.findMany({
    where: { status: 'COMPLETED' },
    select: { id: true, shopId: true, userId: true, receiptNumber: true, saleDate: true, paymentDetails: true },
  });
  for (const sale of sales) {
    const receipt = sale.receiptNumber;
    if (!receipt) continue;
    const payments = Array.isArray(sale.paymentDetails)
      ? (sale.paymentDetails as Array<{ method?: string; amount?: number }>)
      : [];
    const byMethod = new Map<string, number>();
    for (const payment of payments) {
      const method = (payment.method || '').toLowerCase();
      const amount = Number(payment.amount) || 0;
      if (!method || method === 'credit' || amount <= 0) continue;
      byMethod.set(method, round2((byMethod.get(method) || 0) + amount));
    }
    for (const [method, amount] of byMethod) {
      const recorded = await prisma.cashTransaction.aggregate({
        where: { type: 'SALE', reference: receipt, method },
        _sum: { amount: true },
      });
      const missing = round2(amount - (recorded._sum.amount || 0));
      if (missing > 0.5) {
        await prisma.cashTransaction.create({
          data: {
            shopId: sale.shopId,
            type: 'SALE',
            method,
            amount: missing,
            reference: receipt,
            userId: sale.userId,
            note: `${method} sale ${receipt}`,
            createdAt: sale.saleDate,
          },
        });
        created += 1;
      }
    }
  }

  // 3) Missing supplier payments (non-cash amounts recorded only in amountPaid).
  const purchases = await prisma.purchase.findMany({
    where: { amountPaid: { gt: 0 }, deletedAt: null },
    select: {
      id: true,
      shopId: true,
      invoiceNo: true,
      amountPaid: true,
      createdBy: true,
      receivedAt: true,
      updatedAt: true,
      date: true,
    },
  });
  for (const purchase of purchases) {
    const refs = [purchase.invoiceNo, purchase.id].filter(Boolean) as string[];
    const recorded = await prisma.cashTransaction.aggregate({
      where: { type: 'PURCHASE', reference: { in: refs }, amount: { lt: 0 } },
      _sum: { amount: true },
    });
    const paidRecorded = Math.abs(recorded._sum.amount || 0);
    const missing = round2(purchase.amountPaid - paidRecorded);
    if (missing > 0.5) {
      await prisma.cashTransaction.create({
        data: {
          shopId: purchase.shopId,
          type: 'PURCHASE',
          method: null,
          amount: -missing,
          reference: purchase.invoiceNo || purchase.id,
          userId: purchase.createdBy || null,
          note: `Payment for purchase ${purchase.invoiceNo || purchase.id}`,
          createdAt: purchase.receivedAt || purchase.updatedAt || purchase.date,
        },
      });
      created += 1;
    }
  }

  // 4) Missing credit collections.
  for (const payment of creditPayments) {
    const recorded = await prisma.cashTransaction.aggregate({
      where: { type: 'CREDIT_COLLECTION', reference: payment.id },
      _sum: { amount: true },
    });
    const missing = round2(payment.amount - (recorded._sum.amount || 0));
    if (missing > 0.5) {
      await prisma.cashTransaction.create({
        data: {
          shopId: payment.customer.shopId,
          type: 'CREDIT_COLLECTION',
          method: (payment.method || 'cash').toLowerCase(),
          amount: missing,
          reference: payment.id,
          userId: null,
          note: `Credit repayment from ${payment.customer.name}`,
          createdAt: payment.paymentDate || payment.createdAt,
        },
      });
      created += 1;
    }
  }

  // 5) Missing loan repayments.
  for (const repayment of loanRepayments) {
    const recorded = await prisma.cashTransaction.aggregate({
      where: { type: 'LOAN_REPAYMENT', reference: repayment.id },
      _sum: { amount: true },
    });
    const paidRecorded = Math.abs(recorded._sum.amount || 0);
    const missing = round2(repayment.amount - paidRecorded);
    if (missing > 0.5) {
      await prisma.cashTransaction.create({
        data: {
          shopId: repayment.loan.shopId,
          type: 'LOAN_REPAYMENT',
          method: (repayment.method || 'cash').toLowerCase(),
          amount: -missing,
          reference: repayment.id,
          userId: null,
          note: 'Loan repayment',
          createdAt: repayment.repaymentDate,
        },
      });
      created += 1;
    }
  }

  console.log(`Backfill complete: ${updated} existing rows labelled, ${created} missing movements created.`);
}

main()
  .catch((error) => {
    console.error('Backfill failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
