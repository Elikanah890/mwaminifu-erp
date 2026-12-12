import prisma from '../config/database';
import { auditService } from './audit.service';
import { approvalService } from './approval.service';
import logger from '../utils/logger.util';

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export class StockCountService {
  async list(shopId: string) {
    const counts = await prisma.stockCount.findMany({
      where: { shopId },
      include: { items: { select: { id: true, countedQty: true, varianceQty: true, varianceValue: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return counts.map((c) => ({
      id: c.id,
      type: c.type,
      status: c.status,
      note: c.note,
      countedBy: c.countedBy,
      approvedBy: c.approvedBy,
      createdAt: c.createdAt,
      submittedAt: c.submittedAt,
      decidedAt: c.decidedAt,
      itemCount: c.items.length,
      countedItems: c.items.filter((i) => i.countedQty !== null).length,
      shortageValue: round2(c.items.reduce((sum, i) => sum + Math.abs(Math.min(0, Number(i.varianceValue || 0))), 0)),
      surplusValue: round2(c.items.reduce((sum, i) => sum + Math.max(0, Number(i.varianceValue || 0)), 0)),
    }));
  }

  async get(shopId: string, id: string) {
    const count = await prisma.stockCount.findFirst({
      where: { id, shopId },
      include: { items: { orderBy: { productName: 'asc' } } },
    });
    if (!count) throw { status: 404, code: 'NOT_FOUND', message: 'Stock count not found' };
    return count;
  }

  async create(shopId: string, userId: string, data: { type?: string; productIds?: string[]; note?: string }) {
    const type = data.type === 'SPOT' ? 'SPOT' : 'FULL';
    const products = await prisma.product.findMany({
      where: {
        shopId,
        isActive: true,
        ...(type === 'SPOT' && Array.isArray(data.productIds) && data.productIds.length > 0 ? { id: { in: data.productIds } } : {}),
      },
      orderBy: { name: 'asc' },
    });
    if (products.length === 0) throw { status: 422, code: 'VALIDATION_ERROR', message: 'No products available to count' };

    const count = await prisma.stockCount.create({
      data: {
        shopId,
        type,
        status: 'COUNTING',
        note: data.note?.trim() || null,
        countedBy: userId,
        items: {
          create: products.map((p) => ({
            productId: p.id,
            productName: p.name,
            systemQty: Number(p.stockQuantity || 0),
            unitCost: Number(p.costPrice || 0),
          })),
        },
      },
      include: { items: { orderBy: { productName: 'asc' } } },
    });
    await auditService.logDetailed({
      shopId, userId, action: 'STOCK_COUNT_STARTED', entity: 'StockCount', entityId: count.id,
      newValue: { type, items: products.length },
    });
    return count;
  }

  async updateItems(shopId: string, id: string, userId: string, items: Array<{ itemId: string; countedQty: number | null }>) {
    const count = await prisma.stockCount.findFirst({ where: { id, shopId }, include: { items: true } });
    if (!count) throw { status: 404, code: 'NOT_FOUND', message: 'Stock count not found' };
    if (count.status !== 'COUNTING') throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'This stock count is no longer editable' };

    const allowed = new Map(count.items.map((i) => [i.id, i]));
    await prisma.$transaction(async (tx) => {
      for (const item of items) {
        const existing = allowed.get(item.itemId);
        if (!existing) continue;
        const countedQty = item.countedQty === null || item.countedQty === undefined || Number.isNaN(Number(item.countedQty))
          ? null
          : Number(item.countedQty);
        const varianceQty = countedQty === null ? null : round2(countedQty - Number(existing.systemQty));
        const varianceValue = varianceQty === null ? null : round2(varianceQty * Number(existing.unitCost || 0));
        await tx.stockCountItem.update({
          where: { id: item.itemId },
          data: { countedQty, varianceQty, varianceValue },
        });
      }
      await tx.stockCount.update({ where: { id }, data: { countedBy: count.countedBy || userId } });
    });
    return this.get(shopId, id);
  }

  async submit(shopId: string, id: string, userId: string) {
    const count = await prisma.stockCount.findFirst({
      where: { id, shopId },
      include: { items: true, shop: { select: { ownerId: true, name: true } } },
    });
    if (!count) throw { status: 404, code: 'NOT_FOUND', message: 'Stock count not found' };
    if (count.status !== 'COUNTING') throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'This stock count has already been submitted' };
    const missing = count.items.filter((i) => i.countedQty === null || i.countedQty === undefined).length;
    if (missing > 0) throw { status: 422, code: 'VALIDATION_ERROR', message: `${missing} item(s) still need a counted quantity` };

    const shortageValue = round2(count.items.reduce((sum, i) => sum + Math.abs(Math.min(0, Number(i.varianceValue || 0))), 0));
    const surplusValue = round2(count.items.reduce((sum, i) => sum + Math.max(0, Number(i.varianceValue || 0)), 0));
    const updated = await prisma.stockCount.update({
      where: { id },
      data: { status: 'PENDING', submittedAt: new Date(), countedBy: userId },
    });
    await approvalService.notify(count.shop.ownerId, shopId, 'Hesabu ya stoo inasubiri idhini', `Hesabu ya stoo imekamilika. Upungufu: TZS ${Math.round(shortageValue).toLocaleString('en-US')}, Ziada: TZS ${Math.round(surplusValue).toLocaleString('en-US')}.`, {
      type: 'STOCK_COUNT', countId: id, shortageValue, surplusValue,
    }).catch((err) => logger.error(`stock.count.notify.failed id=${id} error=${err instanceof Error ? err.message : String(err)}`));
    await auditService.logDetailed({ shopId, userId, action: 'STOCK_COUNT_SUBMITTED', entity: 'StockCount', entityId: id, newValue: { shortageValue, surplusValue } });
    return updated;
  }

  async approve(shopId: string, id: string, userId: string) {
    const count = await prisma.stockCount.findFirst({ where: { id, shopId }, include: { items: true } });
    if (!count) throw { status: 404, code: 'NOT_FOUND', message: 'Stock count not found' };
    if (count.status !== 'PENDING') throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'Only submitted stock counts can be approved' };

    await prisma.$transaction(async (tx) => {
      for (const item of count.items) {
        const variance = Number(item.varianceQty || 0);
        if (variance === 0) continue;
        const product = await tx.product.findFirst({ where: { id: item.productId, shopId }, select: { id: true, stockQuantity: true } });
        if (!product) continue;
        const newStock = round2(Number(product.stockQuantity || 0) + variance);
        await tx.product.updateMany({
          where: { id: item.productId, shopId, stockQuantity: { gte: 0 } },
          data: { stockQuantity: { increment: variance }, baseUnitStock: { increment: variance } },
        });
        await tx.stockAdjustment.create({
          data: {
            productId: item.productId,
            shopId,
            source: 'STOCK_COUNT',
          quantityChange: variance,
            reason: variance < 0 ? 'Stock count shortage' : 'Stock count surplus',
            performedBy: userId,
          },
        });
        await tx.stockMovement.create({
          data: {
            shopId,
            productId: item.productId,
            type: 'ADJUSTMENT',
            quantity: variance,
            balanceAfter: newStock,
            reference: count.id,
            userId,
            reason: variance < 0 ? 'Stock count shortage' : 'Stock count surplus',
          },
        });
        if (variance < 0) {
          await tx.damageReport.create({
            data: {
              shopId,
              productId: item.productId,
              productName: item.productName,
              quantity: Math.abs(variance),
              damageType: 'STOCK_COUNT',
              notes: `Stock count shortage (${count.id})`,
              status: 'APPROVED',
              decision: 'WRITE_OFF',
              damagedPrice: Number(item.unitCost || 0),
              lossAmount: Math.abs(Number(item.varianceValue || 0)),
              reportedBy: count.countedBy || userId,
              decidedBy: userId,
              decidedAt: new Date(),
            },
          });
        }
      }
      await tx.stockCount.update({ where: { id }, data: { status: 'APPROVED', approvedBy: userId, decidedAt: new Date() } });
    });

    await this.markDecided(id, 'APPROVED');
    await this.notifyLowStockAfterCount(shopId);
    await auditService.logDetailed({ shopId, userId, action: 'STOCK_COUNT_APPROVED', entity: 'StockCount', entityId: id });
    return this.get(shopId, id);
  }

  async reject(shopId: string, id: string, userId: string) {
    const count = await prisma.stockCount.findFirst({ where: { id, shopId } });
    if (!count) throw { status: 404, code: 'NOT_FOUND', message: 'Stock count not found' };
    if (count.status !== 'PENDING') throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'Only submitted stock counts can be rejected' };
    const updated = await prisma.stockCount.update({ where: { id }, data: { status: 'REJECTED', approvedBy: userId, decidedAt: new Date() } });
    await this.markDecided(id, 'REJECTED');
    await auditService.logDetailed({ shopId, userId, action: 'STOCK_COUNT_REJECTED', entity: 'StockCount', entityId: id });
    return updated;
  }

  private async notifyLowStockAfterCount(shopId: string) {
    const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { ownerId: true } });
    if (!shop?.ownerId) return;
    const products = await prisma.product.findMany({
      where: { shopId, isActive: true, isService: false, stockQuantity: { lte: prisma.product.fields.reorderLevel } },
      select: { id: true, name: true, stockQuantity: true, reorderLevel: true, unit: true },
    });
    for (const product of products) {
      const existing = await prisma.notification.findFirst({
        where: { shopId, userId: shop.ownerId, type: 'LOW_STOCK', createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }, data: { path: ['productId'], equals: product.id } },
      });
      if (existing) continue;
      await prisma.notification.create({
        data: {
          userId: shop.ownerId, shopId, type: 'LOW_STOCK',
          title: 'Bidhaa imefikia kiwango cha kuagiza',
          body: `${product.name} imebaki ${product.stockQuantity} ${product.unit || ''}. Kiwango cha kuagiza: ${product.reorderLevel}.`,
          data: { type: 'LOW_STOCK', productId: product.id, stock: product.stockQuantity, reorderLevel: product.reorderLevel },
        },
      }).catch(() => {});
    }
  }

  private async markDecided(countId: string, status: string) {
    const notes = await prisma.notification.findMany({ where: { data: { path: ['countId'], equals: countId } } });
    for (const note of notes) {
      const data = (note.data && typeof note.data === 'object' ? note.data : {}) as Record<string, unknown>;
      await prisma.notification.update({ where: { id: note.id }, data: { isRead: true, data: { ...data, status, decidedAt: new Date().toISOString() } } });
    }
  }
}

export const stockCountService = new StockCountService();
