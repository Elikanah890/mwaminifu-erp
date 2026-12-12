import prisma from '../config/database';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { auditService } from './audit.service';
import { financialsService } from './financials.service';

const CASH_TYPES = [
  'OPENING', 'SALE', 'PURCHASE', 'EXPENSE', 'WITHDRAWAL', 'DEPOSIT',
  'REFUND', 'ADJUSTMENT', 'LOAN_DISBURSEMENT', 'LOAN_REPAYMENT', 'CREDIT_COLLECTION',
];

export class CashService {
  async listTransactions(shopId: string, filters: { page?: number; limit?: number; type?: string; from?: string; to?: string }) {
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(500, Math.max(1, Number(filters.limit) || 100));
    const skip = (page - 1) * limit;

    const where: Prisma.CashTransactionWhereInput = { shopId };
    if (filters.type) where.type = filters.type;
    if (filters.from || filters.to) {
      const createdAt: Prisma.DateTimeFilter = {};
      if (filters.from) createdAt.gte = new Date(filters.from);
      if (filters.to) createdAt.lte = new Date(filters.to);
      where.createdAt = createdAt;
    }

    const [transactions, total] = await Promise.all([
      prisma.cashTransaction.findMany({
        where,
        include: { user: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.cashTransaction.count({ where }),
    ]);

    const enriched = await this.enrichTransactions(shopId, transactions);

    const ownerTransactions = await prisma.ownerCapitalTransaction.findMany({
      where: { shopId },
      include: { user: { select: { name: true } } },
    });
    const fromDate = filters.from ? new Date(filters.from) : null;
    const toDate = filters.to ? new Date(filters.to) : null;
    const ownerEntries = ownerTransactions
      .filter((t) => !fromDate || t.transactionDate >= fromDate)
      .filter((t) => !toDate || t.transactionDate <= toDate)
      .filter((t) => t.type !== 'OPENING_STOCK')
      .filter((t) => !filters.type || filters.type === `OWNER_${t.type}`)
      .map((t) => ({
        id: `owner:${t.id}`,
        shopId,
        type: `OWNER_${t.type}`,
        amount: t.type === 'DRAWING' ? -Math.abs(t.amount) : Math.abs(t.amount),
        reference: null,
        note: t.note,
        user: t.user,
        createdAt: t.transactionDate ?? t.createdAt,
        context: {
          kind: 'OWNER',
          ownerType: t.type,
          method: t.method ?? null,
          note: t.note ?? null,
        },
      }));

    const merged = ([...enriched, ...ownerEntries] as Array<{ createdAt: Date | string }>)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit);

    return { transactions: merged, total: total + ownerEntries.length, page, limit };
  }

  /**
   * Attaches structured context to each transaction so the UI can render a
   * localized description with products / supplier / customer / lender.
   */
  private async enrichTransactions(shopId: string, transactions: Array<Record<string, any>>) {
    const saleRefs = new Set<string>();
    const purchaseRefs = new Set<string>();
    const loanRefs = new Set<string>();
    const creditRefs = new Set<string>();

    const isSaleReverse = (t: Record<string, any>) =>
      t.type === 'REFUND' || /^(VOID|REFUND)/i.test(String(t.note || ''));

    for (const t of transactions) {
      const ref = t.reference ? String(t.reference) : '';
      if (!ref) continue;
      if (t.type === 'SALE' || isSaleReverse(t)) saleRefs.add(ref);
      else if (t.type === 'PURCHASE') purchaseRefs.add(ref);
      else if (t.type === 'LOAN_DISBURSEMENT' || t.type === 'LOAN_REPAYMENT') loanRefs.add(ref);
      else if (t.type === 'CREDIT_COLLECTION') creditRefs.add(ref);
    }

    const [sales, purchases, loans, loanRepayments, creditPayments] = await Promise.all([
      saleRefs.size
        ? prisma.sale.findMany({
            where: { shopId, receiptNumber: { in: [...saleRefs] } },
            include: {
              items: { include: { product: { select: { name: true } } } },
              customer: { select: { name: true } },
            },
          })
        : [],
      purchaseRefs.size
        ? prisma.purchase.findMany({
            where: { shopId, OR: [{ invoiceNo: { in: [...purchaseRefs] } }, { id: { in: [...purchaseRefs] } }] },
            include: { supplier: { select: { name: true } } },
          })
        : [],
      loanRefs.size
        ? prisma.loan.findMany({ where: { shopId, id: { in: [...loanRefs] } }, select: { id: true, lender: true } })
        : [],
      loanRefs.size
        ? prisma.loanRepayment.findMany({
            where: { id: { in: [...loanRefs] }, loan: { shopId } },
            select: { id: true, loan: { select: { lender: true } } },
          })
        : [],
      creditRefs.size
        ? prisma.creditPayment.findMany({
            where: { id: { in: [...creditRefs] }, customer: { shopId } },
            select: { id: true, customer: { select: { name: true } } },
          })
        : [],
    ]);

    const purchaseProductIds = new Set<string>();
    for (const purchase of purchases) {
      const items = Array.isArray(purchase.items) ? (purchase.items as Array<{ productId?: string }>) : [];
      for (const item of items) if (item.productId) purchaseProductIds.add(item.productId);
    }
    const products = purchaseProductIds.size
      ? await prisma.product.findMany({
          where: { shopId, id: { in: [...purchaseProductIds] } },
          select: { id: true, name: true },
        })
      : [];
    const productNames = new Map(products.map((product) => [product.id, product.name]));

    const saleByRef = new Map(sales.map((sale) => [sale.receiptNumber || '', sale]));
    const purchaseByRef = new Map<string, (typeof purchases)[number]>();
    for (const purchase of purchases) {
      if (purchase.invoiceNo) purchaseByRef.set(purchase.invoiceNo, purchase);
      purchaseByRef.set(purchase.id, purchase);
    }
    const lenderByRef = new Map<string, string>();
    for (const loan of loans) lenderByRef.set(loan.id, loan.lender);
    for (const repayment of loanRepayments) lenderByRef.set(repayment.id, repayment.loan.lender);
    const creditByRef = new Map(creditPayments.map((payment) => [payment.id, payment]));

    return transactions.map((tx) => {
      const ref = tx.reference ? String(tx.reference) : '';
      let context: Record<string, unknown> | null = null;

      if (saleRefs.has(ref)) {
        const sale = saleByRef.get(ref);
        const names = (sale?.items || []).map((item: any) => {
          const quantity = item.quantity ?? 0;
          return `${item.product?.name ?? item.productId}${quantity ? ` (${quantity})` : ''}`;
        });
        context = {
          kind: isSaleReverse(tx) ? 'SALE_VOID' : 'SALE',
          reference: ref,
          method: tx.method ?? null,
          customerName: sale?.customer?.name ?? null,
          productNames: names,
        };
      } else if (purchaseRefs.has(ref)) {
        const purchase = purchaseByRef.get(ref);
        const ids = Array.isArray(purchase?.items)
          ? (purchase!.items as Array<{ productId?: string }>).map((i) => i.productId).filter(Boolean) as string[]
          : [];
        context = {
          kind: 'PURCHASE',
          reference: ref,
          method: tx.method ?? null,
          supplierName: purchase?.supplier?.name ?? null,
          productNames: ids.map((id) => productNames.get(id)).filter(Boolean),
        };
      } else if (loanRefs.has(ref)) {
        context = {
          kind: tx.type === 'LOAN_REPAYMENT' ? 'LOAN_REPAYMENT' : 'LOAN_RECEIVED',
          reference: ref,
          method: tx.method ?? null,
          lender: lenderByRef.get(ref) ?? null,
        };
      } else if (creditRefs.has(ref)) {
        context = {
          kind: 'CREDIT_PAYMENT',
          reference: ref,
          method: tx.method ?? null,
          customerName: creditByRef.get(ref)?.customer?.name ?? null,
        };
      }

      return { ...tx, context };
    });
  }

  async getSummary(shopId: string) {
    const [transactions, openingToday] = await Promise.all([
      prisma.cashTransaction.findMany({
        where: { shopId },
        orderBy: { createdAt: 'asc' },
      }),
      this.getOpeningBalance(shopId),
    ]);

    let totalIn = 0;
    let totalOut = 0;
    for (const t of transactions) {
      if (t.type === 'TRANSFER') continue;
      if (t.amount >= 0) totalIn += t.amount;
      else totalOut += Math.abs(t.amount);
    }

    const ownerTransactions = await prisma.ownerCapitalTransaction.findMany({
      where: { shopId },
      select: { type: true, amount: true },
    });
    for (const t of ownerTransactions) {
      if (t.type === 'OPENING' || t.type === 'OPENING_STOCK') continue;
      if (t.type === 'DRAWING') totalOut += Math.abs(t.amount);
      else totalIn += Math.abs(t.amount);
    }

    // Authoritative balance (cash ledger + owner capital), shared with the
    // dashboard, finance overview and valuation.
    const [closingBalance, accounts] = await Promise.all([
      financialsService.getCashBalance(shopId),
      financialsService.getCashAccounts(shopId),
    ]);

    return {
      openingBalance: openingToday,
      totalIn,
      totalOut,
      closingBalance,
      accounts,
      transactionCount: transactions.length,
    };
  }

  private async getOpeningBalance(shopId: string) {
    const [opening, ownerOpening] = await Promise.all([
      prisma.cashTransaction.aggregate({
        where: { shopId, type: 'OPENING' },
        _sum: { amount: true },
      }),
      prisma.ownerCapitalTransaction.aggregate({
        where: { shopId, type: 'OPENING' },
        _sum: { amount: true },
      }),
    ]);
    return (opening._sum.amount || 0) + (ownerOpening._sum.amount || 0);
  }

  async transferBetweenAccounts(shopId: string, userId: string, data: { fromMethod: string; toMethod: string; amount: number; note?: string }) {
    const amount = Math.abs(Number(data.amount) || 0);
    const fromMethod = (data.fromMethod || '').toLowerCase();
    const toMethod = (data.toMethod || '').toLowerCase();
    const allowed = ['cash', 'mpesa', 'tigo', 'airtel', 'halopesa', 'mixx', 'card', 'bank'];
    if (!amount || !allowed.includes(fromMethod) || !allowed.includes(toMethod) || fromMethod === toMethod) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'A valid amount and two different accounts are required' };
    }
    const reference = `TRF-${randomUUID()}`;
    const note = data.note?.trim() || `Transfer ${fromMethod} → ${toMethod}`;
    const result = await prisma.$transaction(async (tx) => {
      await tx.cashTransaction.create({
        data: { shopId, type: 'TRANSFER', method: fromMethod, amount: -amount, reference, userId, note },
      });
      await tx.cashTransaction.create({
        data: { shopId, type: 'TRANSFER', method: toMethod, amount, reference, userId, note },
      });
      return { reference, amount, fromMethod, toMethod };
    });
    await auditService.logDetailed({
      shopId,
      userId,
      action: 'CASH_TRANSFER',
      entity: 'CashTransaction',
      newValue: { fromMethod, toMethod, amount, reference, note },
    });
    return result;
  }

  async recordTransaction(
    shopId: string,
    userId: string,
    data: { type: string; amount: number; method?: string; note?: string; reference?: string }
  ) {
    if (!CASH_TYPES.includes(data.type)) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: `Invalid cash transaction type. Allowed: ${CASH_TYPES.join(', ')}` };
    }

    // Normalize sign: withdrawals/expenses/purchases are negative cash movements.
    const negativeTypes = ['PURCHASE', 'EXPENSE', 'WITHDRAWAL', 'REFUND'];
    const amount = negativeTypes.includes(data.type) ? -Math.abs(data.amount) : Math.abs(data.amount);

    const transaction = await prisma.cashTransaction.create({
      data: {
        shopId,
        type: data.type,
        method: data.method ? data.method.toLowerCase() : 'cash',
        amount,
        note: data.note,
        reference: data.reference,
        userId,
      },
      include: { user: { select: { name: true } } },
    });

    await auditService.logDetailed({
      shopId,
      userId,
      action: 'CASH_TRANSACTION',
      entity: 'CashTransaction',
      entityId: transaction.id,
      newValue: { type: data.type, amount },
    });

    return transaction;
  }

  /**
   * Corrects a posted cash transaction using a reversal entry (never a delete).
   * The original record is preserved; the reversal is recorded as an ADJUSTMENT
   * with the opposite sign and a reference back to the original transaction.
   */
  async reverseTransaction(
    shopId: string,
    userId: string,
    transactionId: string,
    data: { reason: string }
  ) {
    const original = await prisma.cashTransaction.findFirst({
      where: { id: transactionId, shopId },
    });
    if (!original) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Cash transaction not found' };
    }
    if (original.type === 'TRANSFER') {
      throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'Transfers cannot be reversed individually. Create a reverse transfer instead.' };
    }
    if (original.type === 'ADJUSTMENT' && original.reference?.startsWith('REVERSAL:')) {
      throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'A reversal entry cannot itself be reversed' };
    }
    if (!data.reason || !data.reason.trim()) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'A reversal reason is required' };
    }

    const reversal = await prisma.cashTransaction.create({
      data: {
        shopId,
        type: 'ADJUSTMENT',
        amount: -original.amount,
        reference: `REVERSAL:${original.id}`,
        userId,
        note: `Reversal of ${original.type} (${original.reference || original.id}): ${data.reason}`,
      },
      include: { user: { select: { name: true } } },
    });

    await auditService.logDetailed({
      shopId,
      userId,
      action: 'CASH_REVERSAL',
      entity: 'CashTransaction',
      entityId: original.id,
      oldValue: { type: original.type, amount: original.amount },
      newValue: { reversalId: reversal.id, amount: reversal.amount, reason: data.reason },
    });

    return reversal;
  }
}

export const cashService = new CashService();
