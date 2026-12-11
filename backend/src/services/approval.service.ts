import prisma from '../config/database';
import { createHash } from 'crypto';
import { auditService } from './audit.service';

type SaleItemPayload = {
  productId: string;
  name?: string;
  quantity: number;
  unitPrice: number;
  unit?: string;
  unitName?: string;
  unitConfigId?: string;
  baseUnitsPerConfig?: number;
};

type CreditPayload = {
  customerId: string;
  customerName: string;
  creditLimit: number;
  outstandingBalance: number;
  creditAmount: number;
  total: number;
  items: SaleItemPayload[];
  payments: Array<{ method: string; amount: number }>;
  discount?: number;
  tax?: number;
  requestedByName?: string;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export class ApprovalService {
  async notify(userId: string, shopId: string | null, title: string, body: string, data: Record<string, unknown> = {}) {
    await prisma.notification.create({
      data: { userId, shopId, title, body, type: 'APPROVAL', data: data as object },
    });
  }

  private async markNotificationsDecided(key: 'requestId', value: string, status: string, decidedByName: string, decidedAt: Date) {
    const notes = await prisma.notification.findMany({
      where: { data: { path: [key], equals: value } },
    });
    for (const note of notes) {
      const data = (note.data && typeof note.data === 'object' ? note.data : {}) as Record<string, unknown>;
      await prisma.notification.update({
        where: { id: note.id },
        data: { isRead: true, data: { ...data, status, decidedByName, decidedAt: decidedAt.toISOString() } },
      });
    }
  }

  async createCreditRequest(shopId: string, userId: string, data: Record<string, unknown>) {
    const customerId = String(data.customerId || '');
    const items = Array.isArray(data.items) ? (data.items as SaleItemPayload[]) : [];
    const payments = Array.isArray(data.payments) ? (data.payments as Array<{ method: string; amount: number }>) : [];
    if (!customerId || items.length === 0) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'Customer and items are required' };
    }
    const creditAmount = round2(
      payments.filter((p) => String(p.method).toLowerCase() === 'credit').reduce((sum, p) => sum + Number(p.amount || 0), 0)
    );
    if (creditAmount <= 0) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'This request needs a credit payment' };
    }

    const customer = await prisma.customer.findFirst({
      where: { id: customerId, shopId },
      select: { id: true, name: true, creditLimit: true, outstandingBalance: true },
    });
    if (!customer) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Customer not found' };
    }

    const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { ownerId: true, name: true } });
    if (!shop) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Shop not found' };
    }

    const products = await prisma.product.findMany({
      where: { shopId, id: { in: items.map((i) => i.productId) } },
      select: { id: true, name: true },
    });
    const productNames = new Map(products.map((p) => [p.id, p.name]));
    const requester = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });

    const payload: CreditPayload = {
      customerId: customer.id,
      customerName: customer.name,
      creditLimit: customer.creditLimit,
      outstandingBalance: customer.outstandingBalance,
      creditAmount,
      total: round2(
        items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unitPrice), 0) -
          Number(data.discount || 0) +
          Number(data.tax || 0)
      ),
      items: items.map((item) => ({
        ...item,
        name: item.name || productNames.get(item.productId) || 'Bidhaa',
      })),
      payments,
      discount: Number(data.discount || 0),
      tax: Number(data.tax || 0),
      requestedByName: requester?.name ?? undefined,
    };

    const clientId = typeof data.clientId === 'string' && data.clientId.trim() ? data.clientId.trim() : null;
    if (clientId) {
      const existing = await prisma.approvalRequest.findFirst({ where: { shopId, requestedBy: userId, clientId } });
      if (existing) return existing;
    }
    const fingerprint = createHash('sha256').update(JSON.stringify({
      customerId: payload.customerId,
      items: payload.items.map((i) => [i.productId, i.unitConfigId || null, i.quantity, i.unitPrice]).sort(),
      payments: payload.payments.map((p) => [p.method.toLowerCase(), p.amount]).sort(),
      discount: payload.discount || 0,
      tax: payload.tax || 0,
    })).digest('hex');
    const pending = await prisma.approvalRequest.findFirst({
      where: { shopId, requestedBy: userId, type: 'CREDIT_SALE', status: 'PENDING', fingerprint },
    });
    if (pending) {
      throw { status: 409, code: 'APPROVAL_ALREADY_PENDING', message: 'Ombi hili tayari limetumwa na linasubiri idhini.' };
    }
    const request = await prisma.approvalRequest.create({
      data: {
        shopId,
        type: 'CREDIT_SALE',
        status: 'PENDING',
        requestedBy: userId,
        clientId,
        fingerprint,
        payload: payload as unknown as object,
      },
    });

    const itemSummary = payload.items
      .slice(0, 4)
      .map((item) => `${item.name || 'Bidhaa'} ${item.quantity}`)
      .join(', ');
    await this.notify(
      shop.ownerId,
      shopId,
      'Ombi la idhini',
      `${requester?.name ?? 'Mfanyakazi'} anaomba kuuza kwa deni: ${itemSummary}. Mteja ${customer.name}, kikomo TZS ${customer.creditLimit.toLocaleString()}, deni la sasa TZS ${customer.outstandingBalance.toLocaleString()}, mauzo haya TZS ${creditAmount.toLocaleString()}.`,
      { requestId: request.id, type: 'CREDIT_SALE' }
    );

    return request;
  }

  async createStockAdjustmentRequest(shopId: string, userId: string, data: Record<string, unknown>) {
    const productId = String(data.productId || '');
    const reason = String(data.reason || '').trim();
    if (reason.toLowerCase() === 'opening stock') {
      throw { status: 422, code: 'FORBIDDEN', message: 'Stoo ya mwanzo ni ya Mmiliki pekee' };
    }
    if (!productId || !reason) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'Product and reason are required' };
    }
    const [product, shop, requester] = await Promise.all([
      prisma.product.findFirst({ where: { id: productId, shopId }, select: { name: true, stockQuantity: true } }),
      prisma.shop.findUnique({ where: { id: shopId }, select: { ownerId: true } }),
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
    ]);
    if (!product || !shop) throw { status: 404, code: 'NOT_FOUND', message: 'Product not found' };
    const request = await prisma.approvalRequest.create({
      data: {
        shopId,
        type: 'STOCK_ADJUSTMENT',
        status: 'PENDING',
        requestedBy: userId,
        payload: {
          productId,
          productName: product.name,
          currentStock: product.stockQuantity,
          quantityChange: Number(data.quantityChange),
          reason,
          unitConfigId: data.unitConfigId ? String(data.unitConfigId) : null,
          baseUnits: data.baseUnits ? Number(data.baseUnits) : null,
        } as object,
      },
    });
    await auditService.logDetailed({
      shopId, userId, action: 'STOCK_ADJUSTMENT_REQUESTED', entity: 'Product', entityId: productId,
      newValue: { productName: product.name, quantityChange: Number(data.quantityChange), reason },
    });
    await this.notify(
      shop.ownerId,
      shopId,
      'Ombi la rekebisha stoo',
      `${requester?.name ?? 'Mfanyakazi'} anaomba kubadilisha stoo ya ${product.name} kwa ${Number(data.quantityChange) > 0 ? '+' : ''}${Number(data.quantityChange)} (${reason}).`,
      { requestId: request.id, type: 'STOCK_ADJUSTMENT' }
    );
    return request;
  }

  async list(shopId: string, userId: string, role: string, status?: string) {
    const where: { shopId: string; status?: string; requestedBy?: string } = { shopId };
    if (status) where.status = status;
    if (role !== 'BUSINESS_OWNER' && role !== 'SYSTEM_OWNER') where.requestedBy = userId;
    return prisma.approvalRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async get(shopId: string, id: string) {
    const request = await prisma.approvalRequest.findFirst({ where: { id, shopId } });
    if (!request) throw { status: 404, code: 'NOT_FOUND', message: 'Approval request not found' };
    return request;
  }

  async reject(shopId: string, id: string, ownerId: string, note?: string) {
    const request = await this.get(shopId, id);
    if (request.status !== 'PENDING') {
      throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'This request is no longer pending' };
    }
    const updated = await prisma.approvalRequest.update({
      where: { id },
      data: { status: 'REJECTED', decidedBy: ownerId, decidedAt: new Date(), note: note || null },
    });
    const decider = await prisma.user.findUnique({ where: { id: ownerId }, select: { name: true } });
    await this.markNotificationsDecided('requestId', id, 'REJECTED', decider?.name ?? 'Mmiliki', updated.decidedAt ?? new Date());
    await this.notify(
      request.requestedBy,
      shopId,
      'Ombi limekataliwa',
      note?.trim() ? `Ombi lako limekataliwa: ${note.trim()}` : 'Ombi lako limekataliwa. Uza kwa taslimu au ghairi mauzo.',
      { requestId: id, type: 'CREDIT_SALE', status: 'REJECTED' }
    );
    return updated;
  }

  async markApproved(shopId: string, id: string, ownerId: string, saleId: string) {
    const updated = await prisma.approvalRequest.update({
      where: { id },
      data: { status: 'APPROVED', decidedBy: ownerId, decidedAt: new Date(), resultEntityId: saleId },
    });
    const type = updated.type;
    const decider = await prisma.user.findUnique({ where: { id: ownerId }, select: { name: true } });
    await this.markNotificationsDecided('requestId', id, 'APPROVED', decider?.name ?? 'Mmiliki', updated.decidedAt ?? new Date());
    await this.notify(
      updated.requestedBy,
      shopId,
      'Imeidhinishwa',
      type === 'CREDIT_SALE' ? 'Ombi lako limeidhinishwa. Mauzo yamekamilika.' : 'Ombi lako limeidhinishwa.',
      { requestId: id, type, status: 'APPROVED', resultId: saleId }
    );
    return updated;
  }

  async setCustomerCreditLimit(shopId: string, id: string, ownerId: string, limit: number) {
    const request = await this.get(shopId, id);
    if (request.status !== 'PENDING') {
      throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'This request is no longer pending' };
    }
    const payload = request.payload as unknown as CreditPayload;
    const minimum = round2((payload.outstandingBalance || 0) + (payload.creditAmount || 0));
    if (!limit || limit < minimum) {
      throw {
        status: 422,
        code: 'VALIDATION_ERROR',
        message: `Kikomo kiwe angalau TZS ${minimum.toLocaleString()} ili kufidia deni la sasa na mauzo haya.`,
      };
    }
    await prisma.customer.update({ where: { id: payload.customerId }, data: { creditLimit: limit } });
    await this.notify(
      request.requestedBy,
      shopId,
      'Kikomo kimeongezwa',
      `Mmiliki ameongeza kikomo cha deni cha ${payload.customerName} hadi TZS ${limit.toLocaleString()}.`,
      { requestId: id, type: 'CREDIT_LIMIT', limit }
    );
    return { request, payload, ownerId };
  }

  async autoReject(id: string, reason: string) {
    const request = await prisma.approvalRequest.findUnique({ where: { id } });
    if (!request || request.status !== 'PENDING') return;
    await prisma.approvalRequest.update({
      where: { id },
      data: { status: 'AUTO_REJECTED', note: reason, decidedAt: new Date() },
    });
    await this.markNotificationsDecided('requestId', id, 'AUTO_REJECTED', 'Mfumo', new Date());
    await this.notify(
      request.requestedBy,
      request.shopId,
      'Mauzo yamesitishwa',
      reason,
      { requestId: id, type: 'CREDIT_SALE', status: 'AUTO_REJECTED' }
    );
  }

  /** Reject pending credit sales whose stock is no longer available. */
  async revalidatePendingCreditSales(shopId: string) {
    const pending = (await prisma.approvalRequest?.findMany?.({
      where: { shopId, type: 'CREDIT_SALE', status: 'PENDING' },
    })) ?? [];
    if (pending.length === 0) return;
    for (const request of pending) {
      const payload = request.payload as unknown as CreditPayload;
      const productIds = (payload.items || []).map((item) => item.productId);
      const products = await prisma.product.findMany({
        where: { shopId, id: { in: productIds } },
        select: { id: true, name: true, stockQuantity: true },
      });
      const stock = new Map(products.map((p) => [p.id, p]));
      const insufficient = (payload.items || []).find((item) => {
        const product = stock.get(item.productId);
        const needed = Number(item.quantity) * (Number(item.baseUnitsPerConfig) || 1);
        return !product || product.stockQuantity < needed;
      });
      if (insufficient) {
        await this.autoReject(
          request.id,
          `Mauzo yamesitishwa kwa sababu stoo ya ${insufficient.name || 'bidhaa'} imepungua kabla ya idhini. Tafadhali anzisha mauzo mapya kulingana na stoo iliyobaki.`
        );
      }
    }
  }
}

export const approvalService = new ApprovalService();
