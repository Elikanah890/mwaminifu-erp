import prisma from '../config/database';
import {
  CANCELLED_PURCHASE_STATUS,
  activePurchaseWhere,
  cancellationBlockReason,
  purchaseOutstandingBalance,
} from '../utils/purchase-rules';
import { Prisma } from '@prisma/client';
import { auditService } from './audit.service';
import { expenseService } from './expense.service';
import { resolveShiftId } from '../utils/shift';

export type PurchaseItem = {
  productId: string;
  quantity: number;
  unitCost: number;
  unitConfigId?: string;
  unitName?: string;
  baseUnits?: number;
  tax?: number;
  discount?: number;
  receivedQuantity?: number;
  returnedQuantity?: number;
  expiryDate?: string;
};

export class PurchaseService {
  private parseItems(items: unknown): PurchaseItem[] {
    return (Array.isArray(items) ? items : []) as PurchaseItem[];
  }

  private computeTotals(items: PurchaseItem[], tax = 0, discount = 0) {
    const subtotal = items.reduce((sum, i) => sum + (i.quantity || 0) * (i.unitCost || 0), 0);
    const total = subtotal + (tax || 0) - (discount || 0);
    return { subtotal, total };
  }

  async createPurchase(
    shopId: string,
    userId: string,
    data: {
      supplierId?: string;
      invoiceNo?: string;
      items: PurchaseItem[];
      tax?: number;
      discount?: number;
      status?: string;
      dueDate?: string;
      notes?: string;
      type?: string;
      description?: string;
    }
  ) {
    const items = this.parseItems(data.items);
    if (items.length === 0) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'Purchase must include at least one item' };
    }

    const { subtotal, total } = this.computeTotals(items, data.tax, data.discount);

    const purchase = await prisma.purchase.create({
      data: {
        shopId,
        supplierId: data.supplierId || null,
        invoiceNo: data.invoiceNo,
        items: items.map((i) => ({ ...i, receivedQuantity: 0 })),
        subtotal,
        tax: data.tax || 0,
        discount: data.discount || 0,
        total,
        status: data.status || 'ORDERED',
        dueDate: data.dueDate ? new Date(data.dueDate) : undefined,
        notes: data.notes,
        createdBy: userId,
        type: data.type || 'STOCK',
        description: data.description,
      },
    });

    await auditService.logDetailed({
      shopId,
      userId,
      action: 'PURCHASE_CREATED',
      entity: 'Purchase',
      entityId: purchase.id,
      newValue: { subtotal, total, status: purchase.status, items: items.length },
    });

    return purchase;
  }

  async createUnifiedPurchase(
    shopId: string,
    userId: string,
    data: {
      type?: string;
      supplierId?: string;
      invoiceNo?: string;
      items?: PurchaseItem[];
      amount?: number;
      description?: string;
      tax?: number;
      discount?: number;
      receiveNow?: boolean;
      paymentMethod?: string;
      amountPaid?: number;
      paymentDate?: string;
      paymentReference?: string;
      notes?: string;
    },
    actorRole?: string
  ) {
    const type = (data.type || 'STOCK').toUpperCase();
    const paidAt = data.paymentDate ? new Date(data.paymentDate) : new Date();
    const method = (data.paymentMethod || 'cash').toLowerCase();
    const reference = data.paymentReference?.trim() || null;

    if (type === 'STOCK') {
      const items = this.parseItems(data.items);
      if (items.length === 0) {
        throw { status: 422, code: 'VALIDATION_ERROR', message: 'Stock purchase needs at least one product' };
      }
      const expiryProducts = await prisma.product.findMany({
        where: { shopId, id: { in: items.map((i) => i.productId) }, hasExpiry: true },
        select: { id: true, name: true },
      });
      const expiryNames = new Map(expiryProducts.map((p) => [p.id, p.name]));
      const missingExpiry = items.find((i) => expiryNames.has(i.productId) && !i.expiryDate);
      if (missingExpiry) {
        throw { status: 422, code: 'VALIDATION_ERROR', message: `Tarehe ya kuisha muda ni lazima kwa ${expiryNames.get(missingExpiry.productId)}` };
      }
      const purchase = await this.createPurchase(shopId, userId, {
        supplierId: data.supplierId,
        invoiceNo: data.invoiceNo,
        items,
        tax: data.tax,
        discount: data.discount,
        notes: data.notes,
        type: 'STOCK',
      });
      let result = purchase;
      if (data.receiveNow !== false) {
        result = await this.receivePurchase(purchase.id, userId, { receivedAll: true });
      }
      const amountPaid = data.receiveNow === false ? 0 : Number(data.amountPaid || 0);
      if (amountPaid > 0) {
        result = await this.payPurchase(purchase.id, userId, {
          amount: amountPaid,
          method,
          date: paidAt.toISOString(),
          reference: reference || undefined,
        });
      }
      await prisma.purchase.update({
        where: { id: purchase.id },
        data: { paymentMethod: method, paymentReference: reference, paidAt: amountPaid > 0 ? paidAt : null },
      });
      return result;
    }

    if (type === 'ASSET') {
      const amount = Number(data.amount || 0);
      if (amount <= 0) throw { status: 422, code: 'VALIDATION_ERROR', message: 'Asset amount is required' };
      const amountPaid = data.receiveNow === false ? 0 : Math.min(amount, Number(data.amountPaid ?? amount));
      const paymentStatus = amountPaid >= amount ? 'PAID' : amountPaid > 0 ? 'PARTIAL' : 'UNPAID';
      const created = await prisma.$transaction(async (tx) => {
        const purchase = await tx.purchase.create({
          data: {
            shopId,
            supplierId: data.supplierId || null,
            invoiceNo: data.invoiceNo,
            items: [],
            subtotal: amount,
            total: amount,
            amountPaid,
            paymentStatus,
            status: 'RECEIVED',
            receivedAt: new Date(),
            type: 'ASSET',
            description: data.description || data.invoiceNo || 'Business asset',
            paymentMethod: method,
            paymentReference: reference,
            paidAt: amountPaid > 0 ? paidAt : null,
            notes: data.notes,
            createdBy: userId,
          },
        });
        await tx.businessAsset.create({
          data: {
            shopId,
            purchaseId: purchase.id,
            supplierId: data.supplierId || null,
            name: data.description || data.invoiceNo || 'Business asset',
            amount,
            acquiredAt: paidAt,
            notes: data.notes,
          },
        });
        if (amountPaid > 0) {
          const shiftId = await resolveShiftId(tx, userId, shopId);
          await tx.cashTransaction.create({
            data: {
              shopId,
              shiftId,
              type: 'PURCHASE',
              method,
              amount: -amountPaid,
              reference: purchase.invoiceNo || purchase.id,
              userId,
              note: `Manunuzi ya mali za biashara – ${data.description || 'Mali'}`,
              createdAt: paidAt,
            },
          });
        }
        return purchase;
      });
      await auditService.logDetailed({
        shopId,
        userId,
        action: 'PURCHASE_CREATED',
        entity: 'Purchase',
        entityId: created.id,
        newValue: { type: 'ASSET', total: amount, paid: amountPaid, description: data.description },
      });
      return created;
    }

    // OTHER -> Operating expense (OPEX)
    const amount = Number(data.amount || 0);
    if (amount <= 0) throw { status: 422, code: 'VALIDATION_ERROR', message: 'Purchase amount is required' };
    const expense = await expenseService.createExpense(
      shopId,
      userId,
      {
        category: 'Other',
        amount,
        description: data.description || 'Manunuzi mengine',
        paymentMethod: method,
        expenseDate: paidAt.toISOString(),
      },
      actorRole
    );
    const purchase = await prisma.purchase.create({
      data: {
        shopId,
        supplierId: data.supplierId || null,
        invoiceNo: data.invoiceNo,
        items: [],
        subtotal: amount,
        total: amount,
        amountPaid: amount,
        paymentStatus: 'PAID',
        status: 'RECEIVED',
        receivedAt: new Date(),
        type: 'OTHER',
        description: data.description,
        paymentMethod: method,
        paymentReference: reference,
        paidAt,
        expenseId: expense.id,
        notes: data.notes,
        createdBy: userId,
      },
    });
    await auditService.logDetailed({
      shopId,
      userId,
      action: 'PURCHASE_CREATED',
      entity: 'Purchase',
      entityId: purchase.id,
      newValue: { type: 'OTHER', total: amount, description: data.description },
    });
    return purchase;
  }

  async listPurchases(shopId: string, filters: { page?: number; limit?: number; status?: string; supplierId?: string; from?: string; to?: string; type?: string }) {
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(filters.limit) || 50));
    const skip = (page - 1) * limit;

    const where: Prisma.PurchaseWhereInput = { shopId, deletedAt: null };
    if (filters.status) where.status = filters.status;
    if (filters.supplierId) where.supplierId = filters.supplierId;
    if (filters.type) where.type = filters.type;
    if (filters.from || filters.to) {
      const date: Prisma.DateTimeFilter = {};
      if (filters.from) date.gte = new Date(filters.from);
      if (filters.to) date.lte = new Date(filters.to);
      where.date = date;
    }

    const [purchases, total] = await Promise.all([
      prisma.purchase.findMany({
        where,
        include: { supplier: { select: { id: true, name: true } } },
        orderBy: { date: 'desc' },
        skip,
        take: limit,
      }),
      prisma.purchase.count({ where }),
    ]);

    return { purchases, total, page, limit };
  }

  async getPurchase(purchaseId: string) {
    const purchase = await prisma.purchase.findUnique({
      where: { id: purchaseId },
      include: { supplier: { select: { id: true, name: true, phone: true } } },
    });
    if (!purchase) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Purchase not found' };
    }
    return purchase;
  }

  async updatePurchase(purchaseId: string, data: { supplierId?: string; invoiceNo?: string; items?: PurchaseItem[]; tax?: number; discount?: number; dueDate?: string; notes?: string }) {
    const purchase = await prisma.purchase.findUnique({ where: { id: purchaseId } });
    if (!purchase) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Purchase not found' };
    }
    if (purchase.status === 'RECEIVED' || purchase.status === 'CANCELLED') {
      throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: `Cannot edit a ${purchase.status.toLowerCase()} purchase` };
    }

    const items = data.items ? this.parseItems(data.items) : this.parseItems(purchase.items);
    const { subtotal, total } = this.computeTotals(items, data.tax ?? purchase.tax, data.discount ?? purchase.discount);

    return prisma.purchase.update({
      where: { id: purchaseId },
      data: {
        supplierId: data.supplierId ?? purchase.supplierId,
        invoiceNo: data.invoiceNo ?? purchase.invoiceNo,
        items: data.items ? items : undefined,
        tax: data.tax ?? purchase.tax,
        discount: data.discount ?? purchase.discount,
        subtotal,
        total,
        dueDate: data.dueDate ? new Date(data.dueDate) : undefined,
        notes: data.notes ?? purchase.notes,
      },
    });
  }

  async receivePurchase(
    purchaseId: string,
    userId: string,
    data: { items?: Array<{ productId: string; quantity: number; unitConfigId?: string; baseUnits?: number }>; receivedAll?: boolean }
  ) {
    const purchase = await prisma.purchase.findUnique({ where: { id: purchaseId } });
    if (!purchase) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Purchase not found' };
    }
    if (purchase.status === 'CANCELLED') {
      throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'Cannot receive a cancelled purchase' };
    }
    if (purchase.status === 'RECEIVED') {
      throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'Purchase already fully received' };
    }

    const items = this.parseItems(purchase.items);
    // Received quantities are accumulated in the requested unit, together with
    // the baseUnits that unit represents (defaults to the purchase line's unit).
    const receiveMap = new Map<string, { qty: number; baseUnits?: number }>();
    if (data.receivedAll) {
      for (const i of items) {
        receiveMap.set(i.productId, {
          qty: (i.quantity || 0) - (i.receivedQuantity || 0),
          baseUnits: i.baseUnits || 1,
        });
      }
    } else if (data.items) {
      for (const r of data.items) {
        const prev = receiveMap.get(r.productId);
        receiveMap.set(r.productId, {
          qty: (prev?.qty || 0) + (r.quantity || 0),
          baseUnits: r.baseUnits ?? prev?.baseUnits,
        });
      }
    }

    if (receiveMap.size === 0) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'No quantities specified to receive' };
    }

    const updated = await prisma.$transaction(async (tx) => {
      for (const [productId, entry] of receiveMap.entries()) {
        const item = items.find((i) => i.productId === productId);
        if (!item) continue;
        if (entry.qty <= 0) continue;
        const purchaseBaseUnits = item.baseUnits || 1;
        const reqBaseUnits = entry.baseUnits || purchaseBaseUnits;
        const requestedBase = entry.qty * reqBaseUnits;
        const remainingBase = ((item.quantity || 0) - (item.receivedQuantity || 0)) * purchaseBaseUnits;
        if (requestedBase > remainingBase) {
          throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: `Receive quantity for product exceeds remaining (${remainingBase / purchaseBaseUnits} units)` };
        }

        const product = await tx.product.findFirst({ where: { id: productId, shopId: purchase.shopId } });
        if (!product) continue;

        // unitCost is per purchase unit → derive per-base-unit cost.
        const baseCost = item.unitCost ? item.unitCost / purchaseBaseUnits : product.costPrice;
        const currentQty = Math.max(0, product.stockQuantity || 0);
        const currentCost = Math.max(0, product.costPrice || 0);
        const incomingQty = Math.max(0, requestedBase);
        const denominator = currentQty + incomingQty;
        const averageCost = denominator > 0
          ? Math.round(((currentQty * currentCost + incomingQty * baseCost) / denominator) * 100) / 100
          : baseCost;
        const after = await tx.product.update({
          where: { id: productId },
          data: {
            stockQuantity: { increment: requestedBase },
            baseUnitStock: { increment: requestedBase },
            costPrice: averageCost,
            ...(item.expiryDate ? { expiryDate: new Date(item.expiryDate), hasExpiry: true } : {}),
          },
          select: { stockQuantity: true, costPrice: true },
        });
        const newStock = after.stockQuantity;

        await tx.stockMovement.create({
          data: {
            shopId: purchase.shopId,
            productId,
            type: 'PURCHASE',
            quantity: requestedBase,
            balanceAfter: newStock,
            reference: purchase.invoiceNo || purchase.id,
            userId,
            reason: 'Purchase received',
          },
        });

        if (item.expiryDate) {
          const settings = await tx.shopSettings.findUnique({ where: { shopId: purchase.shopId }, select: { expiryAlertDays: true } });
          const thresholds = String(settings?.expiryAlertDays || '30,7').split(',').map((v) => Number(v.trim())).filter((v) => v > 0);
          const days = Math.ceil((new Date(item.expiryDate).getTime() - Date.now()) / (24 * 60 * 60 * 1000));
          if (thresholds.some((threshold) => days <= threshold)) {
            const shop = await tx.shop.findUnique({ where: { id: purchase.shopId }, select: { ownerId: true } });
            if (shop?.ownerId) {
              await tx.notification.create({
                data: {
                  userId: shop.ownerId, shopId: purchase.shopId, type: 'EXPIRY',
                  title: 'Bidhaa inakaribia kuisha muda',
                  body: `${product.name} ${requestedBase} itaisha muda baada ya siku ${Math.max(0, days)} (TZS ${Math.round(requestedBase * averageCost)}).`,
                  data: { type: 'EXPIRY', productId, expiryDate: item.expiryDate },
                },
              });
            }
          }
        }
        item.receivedQuantity = (item.receivedQuantity || 0) + requestedBase / purchaseBaseUnits;
      }

      const allReceived = items.every((i) => (i.receivedQuantity || 0) >= (i.quantity || 0));
      const nextStatus = allReceived ? 'RECEIVED' : 'PARTIALLY_RECEIVED';

      return tx.purchase.update({
        where: { id: purchaseId },
        data: {
          items,
          status: nextStatus,
          receivedAt: allReceived ? new Date() : purchase.receivedAt,
        },
      });
    });

    await auditService.logDetailed({
      shopId: purchase.shopId,
      userId,
      action: 'PURCHASE_RECEIVED',
      entity: 'Purchase',
      entityId: purchaseId,
      oldValue: { status: purchase.status },
      newValue: { status: updated.status },
    });

    return updated;
  }

  async payPurchase(purchaseId: string, userId: string, data: { amount: number; method?: string; date?: string; reference?: string }) {
    const purchase = await prisma.purchase.findUnique({ where: { id: purchaseId } });
    if (!purchase) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Purchase not found' };
    }
    if (purchase.status === CANCELLED_PURCHASE_STATUS) {
      throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'Cannot record a payment on a cancelled purchase' };
    }
    if (purchase.paymentStatus === 'PAID') {
      throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'Purchase already fully paid' };
    }

    const amount = data.amount || 0;
    const newPaid = (purchase.amountPaid || 0) + amount;
    const paymentStatus = newPaid >= purchase.total ? 'PAID' : newPaid > 0 ? 'PARTIAL' : 'UNPAID';

    const updated = await prisma.$transaction(async (tx) => {
      const method = (data.method || 'cash').toLowerCase();
      const paidAt = data.date ? new Date(data.date) : new Date();
      const typeLabel = purchase.type === 'ASSET' ? 'Manunuzi ya mali za biashara' : purchase.type === 'OTHER' ? 'Manunuzi mengine' : 'Manunuzi ya bidhaa';
      const shiftId = await resolveShiftId(tx, userId, purchase.shopId);
      await tx.cashTransaction.create({
        data: {
          shopId: purchase.shopId,
          shiftId,
          type: 'PURCHASE',
          method,
          amount: -amount,
          reference: purchase.invoiceNo || purchase.id,
          userId,
          note: `${typeLabel} – ${purchase.description || purchase.invoiceNo || purchase.id}${data.reference ? ` (${data.reference})` : ''}`,
          createdAt: paidAt,
        },
      });

      return tx.purchase.update({
        where: { id: purchaseId },
        data: { amountPaid: newPaid, paymentStatus, paymentMethod: method, paymentReference: data.reference ?? purchase.paymentReference, paidAt },

      });
    });

    await auditService.logDetailed({
      shopId: purchase.shopId,
      userId,
      action: 'PURCHASE_PAYMENT',
      entity: 'Purchase',
      entityId: purchaseId,
      oldValue: { amountPaid: purchase.amountPaid, paymentStatus: purchase.paymentStatus },
      newValue: { amountPaid: newPaid, paymentStatus },
    });

    return updated;
  }

  async cancelPurchase(purchaseId: string, userId: string, data: { reason?: string } = {}) {
    const purchase = await prisma.purchase.findUnique({ where: { id: purchaseId } });
    if (!purchase || purchase.deletedAt) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Purchase not found' };
    }

    const blocked = cancellationBlockReason(purchase);
    if (blocked) {
      throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: blocked };
    }

    // Atomic guard: only an unreceived, unpaid, non-cancelled purchase can move
    // to CANCELLED. Two concurrent requests cannot both succeed.
    const result = await prisma.purchase.updateMany({
      where: {
        id: purchaseId,
        deletedAt: null,
        status: { notIn: [CANCELLED_PURCHASE_STATUS, 'RECEIVED', 'PARTIALLY_RECEIVED'] },
        amountPaid: 0,
      },
      data: { status: CANCELLED_PURCHASE_STATUS },
    });

    if (result.count === 0) {
      const latest = await prisma.purchase.findUnique({ where: { id: purchaseId } });
      const reason = latest ? cancellationBlockReason(latest) : null;
      throw {
        status: 422,
        code: 'BUSINESS_RULE_VIOLATION',
        message: reason ?? 'This purchase can no longer be cancelled. Refresh and try again.',
      };
    }

    await auditService.logDetailed({
      shopId: purchase.shopId,
      userId,
      action: 'PURCHASE_CANCELLED',
      entity: 'Purchase',
      entityId: purchaseId,
      oldValue: {
        status: purchase.status,
        paymentStatus: purchase.paymentStatus,
        amountPaid: purchase.amountPaid,
      },
      newValue: {
        status: CANCELLED_PURCHASE_STATUS,
        outstandingBalance: 0,
        reason: data.reason?.trim() || null,
      },
    });

    return prisma.purchase.findUnique({ where: { id: purchaseId } });
  }

  async getPayables(shopId: string) {
    const purchases = await prisma.purchase.findMany({
      where: { shopId, deletedAt: null, paymentStatus: { in: ['UNPAID', 'PARTIAL'] }, ...activePurchaseWhere },
      include: { supplier: { select: { id: true, name: true } } },
      orderBy: { date: 'desc' },
    });

    const items = purchases
      .map((p) => ({
        purchaseId: p.id,
        invoiceNo: p.invoiceNo,
        supplier: p.supplier?.name || 'Unknown',
        date: p.date,
        dueDate: p.dueDate,
        total: p.total,
        amountPaid: p.amountPaid,
        balance: purchaseOutstandingBalance(p),
        status: p.paymentStatus,
      }))
      .filter((row) => row.balance > 0);

    const totalPayable = items.reduce((sum, i) => sum + i.balance, 0);
    return { totalPayable, count: items.length, items };
  }
}

export const purchaseService = new PurchaseService();
