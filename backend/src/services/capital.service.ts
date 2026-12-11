import prisma from '../config/database';
import { auditService } from './audit.service';

export type OwnerTransactionType = 'OPENING' | 'INJECTION' | 'DRAWING';

const TYPES: OwnerTransactionType[] = ['OPENING', 'INJECTION', 'DRAWING'];
const METHODS = ['cash', 'mobile', 'bank'];

export class CapitalService {
  async list(shopId: string) {
    return prisma.ownerCapitalTransaction.findMany({
      where: { shopId },
      orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }],
      include: { user: { select: { name: true } } },
    });
  }

  async summary(shopId: string) {
    const txs = await prisma.ownerCapitalTransaction.findMany({
      where: { shopId },
      select: { type: true, amount: true },
    });
    const sum = (type: OwnerTransactionType) =>
      txs.filter((t) => t.type === type).reduce((s, t) => s + t.amount, 0);
    const openings = sum('OPENING');
    const injections = sum('INJECTION');
    const drawings = sum('DRAWING');
    const openingStock = txs.filter((t) => t.type === 'OPENING_STOCK').reduce((s, t) => s + t.amount, 0);
    return {
      openings,
      injections,
      drawings,
      net: openings + injections - drawings + openingStock,
      openingStock,
      hasOpening: txs.some((t) => t.type === 'OPENING'),
    };
  }

  async create(
    shopId: string,
    userId: string,
    data: { type: string; amount: number; method?: string; transactionDate?: string; note?: string }
  ) {
    const type = (data.type || '').toUpperCase() as OwnerTransactionType;
    if (!TYPES.includes(type)) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'Invalid owner transaction type' };
    }
    const amount = Math.abs(Number(data.amount) || 0);
    if (amount <= 0) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'Amount must be greater than zero' };
    }
    if (data.method && !METHODS.includes(data.method.toLowerCase())) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'Invalid payment method' };
    }
    if (type === 'OPENING') {
      const existing = await prisma.ownerCapitalTransaction.count({ where: { shopId, type: 'OPENING' } });
      if (existing > 0) {
        throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'Opening balance is only allowed once' };
      }
    }

    const transactionDate = data.transactionDate ? new Date(data.transactionDate) : new Date();
    if (isNaN(transactionDate.getTime())) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'Invalid transaction date' };
    }

    const created = await prisma.ownerCapitalTransaction.create({
      data: {
        shopId,
        userId,
        type,
        amount,
        method: data.method ? data.method.toLowerCase() : null,
        transactionDate,
        note: data.note?.trim() || null,
      },
      include: { user: { select: { name: true } } },
    });

    await auditService.logDetailed({
      shopId,
      userId,
      action: 'OWNER_TRANSACTION_CREATED',
      entity: 'OwnerCapitalTransaction',
      entityId: created.id,
      newValue: { type, amount, method: created.method, transactionDate: transactionDate.toISOString(), note: created.note },
    });

    return created;
  }
}

export const capitalService = new CapitalService();
