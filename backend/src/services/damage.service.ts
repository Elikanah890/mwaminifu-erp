import prisma from '../config/database';
import { auditService } from './audit.service';
import { approvalService } from './approval.service';

export class DamageService {
  async report(shopId: string, userId: string, data: { productId: string; quantity: number; damageType: string; notes?: string; imageUrl?: string }, actorRole?: string) {
    const product = await prisma.product.findFirst({ where: { id: data.productId, shopId } });
    if (!product) throw { status: 404, code: 'NOT_FOUND', message: 'Product not found' };
    const qty = Number(data.quantity);
    if (!qty || qty <= 0) throw { status: 422, code: 'VALIDATION_ERROR', message: 'Quantity is required' };
    if (product.stockQuantity < qty) throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'Damage quantity exceeds stock' };
    const loss = Math.round(qty * (product.costPrice || 0) * 100) / 100;
    const ownerReport = actorRole === 'BUSINESS_OWNER';

    const report = await prisma.$transaction(async (tx) => {
      const after = await tx.product.update({
        where: { id: product.id },
        data: { stockQuantity: { decrement: qty }, baseUnitStock: { decrement: qty } },
        select: { stockQuantity: true },
      });
      await tx.stockMovement.create({
        data: {
          shopId, productId: product.id, type: 'ADJUSTMENT', quantity: -qty, balanceAfter: after.stockQuantity,
          reference: product.id, userId, reason: `Damage: ${data.damageType}`,
        },
      });
      return tx.damageReport.create({
        data: {
          shopId, productId: product.id, productName: product.name, quantity: qty,
          damageType: data.damageType, notes: data.notes, imageUrl: data.imageUrl,
          status: ownerReport ? 'APPROVED' : 'PENDING',
          decision: ownerReport ? 'WRITE_OFF' : null,
          lossAmount: loss, reportedBy: userId,
          decidedBy: ownerReport ? userId : null, decidedAt: ownerReport ? new Date() : null,
        },
      });
    });

    if (!ownerReport) {
      const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { ownerId: true } });
      if (shop?.ownerId) {
        await approvalService.notify(shop.ownerId, shopId, 'Ripoti ya uharibifu',
          `${product.name} ${qty} imeripotiwa kuharibika (hasara TZS ${loss.toLocaleString('en-US')}). Hakiki kabla ya kuidhinisha.`,
          { type: 'DAMAGE', damageId: report.id, loss, productName: product.name, quantity: qty });
      }
    }
    await auditService.logDetailed({ shopId, userId, action: 'DAMAGE_REPORTED', entity: 'Product', entityId: product.id, newValue: { productName: product.name, quantity: qty, damageType: data.damageType, loss, status: report.status } });
    return report;
  }

  async decide(shopId: string, id: string, ownerId: string, data: { decision: string; damagedPrice?: number; verified?: boolean; notes?: string }) {
    const report = await prisma.damageReport.findFirst({ where: { id, shopId } });
    if (!report) throw { status: 404, code: 'NOT_FOUND', message: 'Damage report not found' };
    if (report.status !== 'PENDING') throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'This damage report is no longer pending' };
    if (data.verified !== true && data.decision !== 'REJECT') {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'Umehakiki uharibifu huu? Thibitisha kabla ya kuidhinisha.' };
    }
    const product = await prisma.product.findUnique({ where: { id: report.productId } });
    if (!product) throw { status: 404, code: 'NOT_FOUND', message: 'Product not found' };
    const decision = data.decision;
    if (!['WRITE_OFF', 'SELL_DAMAGED', 'RETURN_SUPPLIER', 'REJECT'].includes(decision)) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'Invalid damage decision' };
    }

    let status = 'APPROVED';
    let loss = report.lossAmount;
    if (decision === 'SELL_DAMAGED' || decision === 'RETURN_SUPPLIER') {
      const price = Math.max(0, Number(data.damagedPrice || 0));
      loss = Math.round(report.quantity * Math.max(0, (product.costPrice || 0) - price) * 100) / 100;
    }
    if (decision === 'REJECT') {
      status = 'REJECTED';
      loss = 0;
      await prisma.product.update({
        where: { id: product.id },
        data: { stockQuantity: { increment: report.quantity }, baseUnitStock: { increment: report.quantity } },
      });
    }
    const updated = await prisma.damageReport.update({
      where: { id },
      data: {
        status, decision, lossAmount: loss, damagedPrice: decision === 'SELL_DAMAGED' || decision === 'RETURN_SUPPLIER' ? Number(data.damagedPrice || 0) : null,
        decidedBy: ownerId, decidedAt: new Date(), notes: data.notes ?? report.notes,
      },
    });
    if (decision === 'SELL_DAMAGED') {
      await prisma.product.create({
        data: {
          shopId,
          name: `${product.name} (kasoro)`,
          categoryId: product.categoryId,
          costPrice: Number(data.damagedPrice || 0),
          sellingPrice: Number(data.damagedPrice || 0),
          minPrice: null,
          maxPrice: null,
          stockQuantity: report.quantity,
          baseUnitStock: report.quantity,
          unit: product.unit,
          baseUnitName: product.baseUnitName,
          reorderLevel: product.reorderLevel,
          isActive: true,
          hasExpiry: false,
        },
      });
    }
    const decider = await prisma.user.findUnique({ where: { id: ownerId }, select: { name: true } });
    const notes = await prisma.notification.findMany({ where: { data: { path: ['damageId'], equals: id } } });
    for (const note of notes) {
      const payload = (note.data && typeof note.data === 'object' ? note.data : {}) as Record<string, unknown>;
      await prisma.notification.update({
        where: { id: note.id },
        data: { isRead: true, data: { ...payload, status, decision, decidedByName: decider?.name ?? 'Mmiliki', decidedAt: new Date().toISOString() } },
      });
    }
    await approvalService.notify(report.reportedBy, shopId, decision === 'REJECT' ? 'Uharibifu umekataliwa' : 'Uharibifu umeidhinishwa',
      decision === 'REJECT' ? 'Ripoti yako ya uharibifu imekataliwa; bidhaa zimerudishwa stoo.' : `Uamuzi: ${decision}. Hasara TZS ${loss.toLocaleString('en-US')}.`,
      { type: 'DAMAGE', damageId: id, status });
    await auditService.logDetailed({ shopId, userId: ownerId, action: 'DAMAGE_DECIDED', entity: 'Product', entityId: product.id, newValue: { productName: product.name, quantity: report.quantity, decision, loss, status } });
    return updated;
  }

  async list(shopId: string, status?: string) {
    return prisma.damageReport.findMany({ where: { shopId, ...(status ? { status } : {}) }, orderBy: { createdAt: 'desc' }, take: 200 });
  }
}
export const damageService = new DamageService();
