import { randomBytes } from 'crypto';
import { Prisma } from '@prisma/client';
import prisma from '../config/database';
import { auditService } from './audit.service';
import { shopService } from './shop.service';
import type { PurchaseItem } from './purchase.service';
import {
  computeReturnValue,
  computeSupplierBalance,
  normalizeReturnRequest,
  returnableLines,
  validateReturnRequest,
  type ReturnRequestItem,
} from '../utils/supplier-return';

interface CreateReturnInput {
  reason: string;
  items: ReturnRequestItem[];
}

function parseItems(value: unknown): PurchaseItem[] {
  return (Array.isArray(value) ? value : []) as PurchaseItem[];
}

function makeReference(): string {
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(
    now.getUTCDate()
  ).padStart(2, '0')}`;
  return `SR-${stamp}-${randomBytes(3).toString('hex').toUpperCase()}`;
}

export class SupplierReturnService {
  /** Purchase lines with received / already returned / remaining quantities. */
  async getReturnable(purchaseId: string, shopId: string) {
    const purchase = await prisma.purchase.findFirst({
      where: { id: purchaseId, shopId, deletedAt: null },
      include: { supplier: { select: { id: true, name: true } } },
    });
    if (!purchase) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Purchase not found' };
    }

    const lines = returnableLines(parseItems(purchase.items));
    if (!lines.some((line) => line.receivedQuantity > 0)) {
      throw {
        status: 422,
        code: 'BUSINESS_RULE_VIOLATION',
        message: 'This purchase has no received stock to return.',
      };
    }

    const products = await prisma.product.findMany({
      where: { shopId, id: { in: lines.map((line) => line.productId) } },
      select: { id: true, name: true },
    });
    const names = new Map(products.map((product) => [product.id, product.name]));

    return {
      purchase: {
        id: purchase.id,
        invoiceNo: purchase.invoiceNo,
        date: purchase.date,
        status: purchase.status,
        total: purchase.total,
        amountPaid: purchase.amountPaid,
        returnedValue: purchase.returnedValue,
        supplier: purchase.supplier,
      },
      items: lines.map((line) => ({ ...line, name: names.get(line.productId) ?? line.productId })),
    };
  }

  async createReturn(purchaseId: string, shopId: string, userId: string, input: CreateReturnInput) {
    const reason = (input.reason || '').trim();
    if (reason.length < 3) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'A return reason is required.' };
    }

    const result = await prisma.$transaction(async (tx) => {
      // Serialise concurrent returns for the same purchase.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "Purchase" WHERE id = ${purchaseId} AND "shopId" = ${shopId} FOR UPDATE
      `;
      if (locked.length === 0) {
        throw { status: 404, code: 'NOT_FOUND', message: 'Purchase not found' };
      }

      const purchase = await tx.purchase.findUnique({ where: { id: purchaseId } });
      if (!purchase || purchase.deletedAt) {
        throw { status: 404, code: 'NOT_FOUND', message: 'Purchase not found' };
      }
      if (purchase.status === 'CANCELLED') {
        throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'Cannot return goods from a cancelled purchase.' };
      }

      const items = parseItems(purchase.items);
      const request = normalizeReturnRequest(input.items);
      const invalid = validateReturnRequest(items, request);
      if (invalid) {
        throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: invalid };
      }

      const totalValue = computeReturnValue(items, request);
      const newReturnedValue = (purchase.returnedValue || 0) + totalValue;
      if (newReturnedValue > purchase.total + 0.001) {
        throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'Return value exceeds the purchase value.' };
      }

      const returnItems: Array<Record<string, unknown>> = [];
      for (const req of request) {
        const line = items.find((i) => i.productId === req.productId)!;
        const baseUnits = line.baseUnits && line.baseUnits > 0 ? line.baseUnits : 1;
        const baseQty = req.quantity * baseUnits;

        // Atomic stock guard: never let a return push stock negative.
        const decremented = await tx.product.updateMany({
          where: { id: req.productId, shopId, stockQuantity: { gte: baseQty } },
          data: {
            stockQuantity: { decrement: baseQty },
            baseUnitStock: { decrement: baseQty },
          },
        });
        if (decremented.count === 0) {
          throw {
            status: 422,
            code: 'BUSINESS_RULE_VIOLATION',
            message: 'Not enough stock on hand to return the requested quantity. Adjust stock first.',
          };
        }

        const product = await tx.product.findUnique({
          where: { id: req.productId },
          select: { name: true, stockQuantity: true },
        });

        line.returnedQuantity = (line.returnedQuantity || 0) + req.quantity;

        await tx.stockMovement.create({
          data: {
            shopId,
            productId: req.productId,
            type: 'PURCHASE_RETURN',
            quantity: -baseQty,
            balanceAfter: product?.stockQuantity ?? 0,
            reference: purchase.invoiceNo || purchase.id,
            userId,
            reason: `Return to supplier: ${reason}`,
          },
        });

        returnItems.push({
          productId: req.productId,
          name: product?.name ?? line.unitName ?? req.productId,
          quantity: req.quantity,
          baseUnits,
          baseQuantity: baseQty,
          unitCost: line.unitCost || 0,
          total: req.quantity * (line.unitCost || 0),
        });
      }

      const balance = computeSupplierBalance(purchase.total, purchase.amountPaid, newReturnedValue);
      const reference = makeReference();

      const created = await tx.supplierReturn.create({
        data: {
          shopId,
          purchaseId,
          supplierId: purchase.supplierId,
          reference,
          reason,
          items: returnItems as Prisma.InputJsonValue,
          totalValue,
          creditAmount: balance.creditAmount,
          refundStatus: balance.creditAmount > 0 ? 'PENDING' : 'NONE',
          createdBy: userId,
        },
      });

      await tx.purchase.update({
        where: { id: purchaseId },
        data: { items, returnedValue: newReturnedValue },
      });

      return {
        created,
        previousReturnedValue: purchase.returnedValue || 0,
        balance,
        purchaseTotal: purchase.total,
        amountPaid: purchase.amountPaid,
      };
    });

    await auditService.logDetailed({
      shopId,
      userId,
      action: 'SUPPLIER_RETURN_CREATED',
      entity: 'SupplierReturn',
      entityId: result.created.id,
      oldValue: { returnedValue: result.previousReturnedValue },
      newValue: {
        reference: result.created.reference,
        totalValue: result.created.totalValue,
        creditAmount: result.created.creditAmount,
        remainingPayable: result.balance.remainingPayable,
        refundStatus: result.created.refundStatus,
      },
    });

    return {
      ...result.created,
      remainingPayable: result.balance.remainingPayable,
      creditAmount: result.balance.creditAmount,
    };
  }

  /** Marks a refundable supplier credit as settled (audited; no cash is invented). */
  async settleCredit(returnId: string, userId: string, note?: string) {
    const row = await prisma.supplierReturn.findUnique({ where: { id: returnId } });
    if (!row) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Supplier return not found' };
    }
    await shopService.verifyShopAccess(row.shopId, userId);

    if (row.refundStatus === 'SETTLED') {
      throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'This supplier credit is already settled.' };
    }
    if ((row.creditAmount || 0) <= 0) {
      throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'This return has no supplier credit to settle.' };
    }

    const updated = await prisma.supplierReturn.update({
      where: { id: returnId },
      data: {
        refundStatus: 'SETTLED',
        settledAt: new Date(),
        settledBy: userId,
        settlementNote: note?.trim() || null,
      },
    });

    await auditService.logDetailed({
      shopId: row.shopId,
      userId,
      action: 'SUPPLIER_CREDIT_SETTLED',
      entity: 'SupplierReturn',
      entityId: returnId,
      oldValue: { refundStatus: row.refundStatus },
      newValue: { refundStatus: 'SETTLED', creditAmount: row.creditAmount, note: note?.trim() || null },
    });

    return updated;
  }

  async list(shopId: string, limit = 100) {
    const take = Math.min(200, Math.max(1, limit));
    const rows = await prisma.supplierReturn.findMany({
      where: { shopId },
      orderBy: { createdAt: 'desc' },
      take,
      include: {
        purchase: { select: { id: true, invoiceNo: true } },
        supplier: { select: { id: true, name: true } },
      },
    });
    return rows;
  }
}

export const supplierReturnService = new SupplierReturnService();
