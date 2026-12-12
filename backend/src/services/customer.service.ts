import prisma from '../config/database';
import { Prisma } from '@prisma/client';
import { auditService } from './audit.service';
import { generateReceiptNumber } from '../utils/otp.util';
import { resolveShiftId } from '../utils/shift';

export class CustomerService {
  async listCustomers(shopId: string, filters: { page?: number; limit?: number; search?: string }) {
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(filters.limit) || 50));
    const skip = (page - 1) * limit;

    const where: Prisma.CustomerWhereInput = { shopId, isArchived: false };
    if (filters.search) {
      where.OR = [
        { name: { contains: filters.search, mode: 'insensitive' } },
        { phone: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    const [customers, total] = await Promise.all([
      prisma.customer.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.customer.count({ where }),
    ]);

    return { customers, total, page, limit };
  }

  async createCustomer(shopId: string, data: {
    clientId?: string;
    name: string;
    phone?: string;
    email?: string;
    address?: string;
    notes?: string;
    creditLimit?: number;
  }, userId?: string, actorRole?: string) {
    if (actorRole !== 'BUSINESS_OWNER' && Number(data.creditLimit || 0) > 0) {
      throw { status: 403, code: 'FORBIDDEN', message: 'Only the Owner can set a customer credit limit.' };
    }
    if (data.clientId) {
      const existing = await prisma.customer.findFirst({
        where: { shopId, clientId: data.clientId },
      });
      if (existing) return existing;
    }

    let customer;
    try {
      customer = await prisma.customer.create({
        data: {
          shopId,
          clientId: data.clientId ?? null,
          name: data.name,
          phone: data.phone,
          email: data.email,
          address: data.address,
          notes: data.notes,
          creditLimit: data.creditLimit || 0,
        },
      });
    } catch (err) {
      if (data.clientId && err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const existing = await prisma.customer.findFirst({ where: { shopId, clientId: data.clientId } });
        if (existing) return existing;
      }
      throw err;
    }

    await auditService.logDetailed({
      shopId,
      userId: userId || null,
      action: 'CUSTOMER_CREATED',
      entity: 'Customer',
      entityId: customer.id,
      newValue: { name: data.name, phone: data.phone, creditLimit: data.creditLimit || 0 },
    });

    return customer;
  }

  async getCustomer(customerId: string) {
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      include: {
        _count: { select: { sales: true, creditPayments: true } },
      },
    });
    if (!customer) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Customer not found' };
    }
    return customer;
  }

  async getCustomerProfile(customerId: string, from?: string, to?: string) {
    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Customer not found' };
    }
    const start = from ? new Date(from) : undefined;
    const endDate = to ? new Date(to) : undefined;
    if (endDate) endDate.setHours(23, 59, 59, 999);
    const range = start || endDate ? { ...(start ? { gte: start } : {}), ...(endDate ? { lte: endDate } : {}) } : undefined;
    const saleWhere = { customerId, shopId: customer.shopId, status: 'COMPLETED' as const, ...(range ? { saleDate: range } : {}) };
    const [sales, creditPayments, creditLedger, totalPurchases, paymentsTotal] = await Promise.all([
      prisma.sale.findMany({
        where: saleWhere,
        orderBy: { saleDate: 'desc' },
        take: 20,
        select: {
          id: true, receiptNumber: true, grandTotal: true, paymentMethod: true, saleDate: true, status: true,
          items: { select: { quantity: true, total: true, unit: true, unitName: true, product: { select: { name: true } } } },
        },
      }),
      prisma.creditPayment.findMany({ where: { customerId, ...(range ? { paymentDate: range } : {}) }, orderBy: { paymentDate: 'desc' }, take: 20 }),
      prisma.creditLedgerEntry.findMany({ where: { customerId, ...(range ? { createdAt: range } : {}) }, orderBy: { createdAt: 'desc' }, take: 50 }),
      prisma.sale.aggregate({ where: saleWhere, _sum: { grandTotal: true }, _count: true }),
      prisma.creditPayment.aggregate({ where: { customerId, ...(range ? { paymentDate: range } : {}) }, _sum: { amount: true } }),
    ]);
    const paymentRefs = await prisma.creditPayment.findMany({ where: { customerId }, select: { id: true, receiptNumber: true, reference: true } });
    const paymentRefMap = new Map(paymentRefs.map((p) => [p.id, p]));
    const ledger = creditLedger.map((entry) => {
      const payment = entry.referenceType === 'PAYMENT' && entry.referenceId ? paymentRefMap.get(entry.referenceId) : undefined;
      return payment ? { ...entry, receiptNumber: payment.receiptNumber, reference: payment.reference } : entry;
    });
    return {
      ...customer,
      period: { from: from || null, to: to || null },
      financialSummary: {
        totalPurchases: totalPurchases._sum.grandTotal || 0,
        totalPaid: paymentsTotal._sum.amount || 0,
        outstandingBalance: customer.outstandingBalance,
        creditLimit: customer.creditLimit,
        availableCredit: Math.max(0, customer.creditLimit - customer.outstandingBalance),
        purchaseCount: totalPurchases._count || 0,
      },
      recentSales: sales,
      recentPayments: creditPayments,
      ledger,
    };
  }

  async updateCustomer(customerId: string, data: {
    name?: string;
    phone?: string;
    email?: string;
    address?: string;
    notes?: string;
    creditLimit?: number;
    isBlacklisted?: boolean;
    status?: string;
  }, actorRole?: string) {
    if (actorRole !== 'BUSINESS_OWNER' && data.creditLimit !== undefined) {
      const current = await prisma.customer.findUnique({ where: { id: customerId }, select: { creditLimit: true } });
      if (Number(data.creditLimit) !== Number(current?.creditLimit ?? 0)) {
        throw { status: 403, code: 'FORBIDDEN', message: 'Only the Owner can change a customer credit limit.' };
      }
    }
    // Whitelist editable fields: balances, shop ownership and soft-delete
    // flags must never be settable from a request body (mass assignment).
    return prisma.customer.update({
      where: { id: customerId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.phone !== undefined ? { phone: data.phone } : {}),
        ...(data.email !== undefined ? { email: data.email } : {}),
        ...(data.address !== undefined ? { address: data.address } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        ...(data.creditLimit !== undefined ? { creditLimit: data.creditLimit } : {}),
        ...(data.isBlacklisted !== undefined ? { isBlacklisted: data.isBlacklisted } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
      },
    });
  }

  async deleteCustomer(customerId: string) {
    return prisma.customer.update({
      where: { id: customerId },
      data: { isArchived: true, deletedAt: new Date() },
    });
  }

  async getPurchaseHistory(customerId: string, page = 1, limit = 50) {
    const skip = (page - 1) * limit;
    const [sales, total] = await Promise.all([
      prisma.sale.findMany({
        where: { customerId, status: 'COMPLETED' },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          receiptNumber: true,
          grandTotal: true,
          paymentMethod: true,
          paymentDetails: true,
          saleDate: true,
          items: {
            select: {
              quantity: true,
              total: true,
              unit: true,
              unitName: true,
              product: { select: { name: true } },
            },
          },
        },
      }),
      prisma.sale.count({ where: { customerId, status: 'COMPLETED' } }),
    ]);
    return { sales, total, page, limit };
  }

  async recordCreditPayment(customerId: string, data: {
    clientId?: string;
    amount: number;
    paymentDate?: string;
    method?: string;
    reference?: string;
    saleId?: string;
    notes?: string;
  }, userId?: string) {
    if (data.clientId) {
      const existing = await prisma.creditPayment.findFirst({ where: { clientId: data.clientId } });
      if (existing) return existing;
    }

    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Customer not found' };
    }

    if (data.amount > customer.outstandingBalance) {
      throw {
        status: 422,
        code: 'BUSINESS_RULE_VIOLATION',
        message: `Payment amount exceeds outstanding balance of ${customer.outstandingBalance}`,
      };
    }

    const paidAt = data.paymentDate ? new Date(data.paymentDate) : new Date();
    const method = (data.method || 'cash').toLowerCase();
    const reference = data.reference?.trim() || null;
    const receiptNumber = generateReceiptNumber().replace('INV', 'RCP');
    const payment = await prisma.$transaction(async (tx) => {
      const updatedCustomer = await tx.customer.update({
        where: { id: customerId },
        data: {
          outstandingBalance: { decrement: data.amount },
          totalRepaid: { increment: data.amount },
        },
      });

      const created = await tx.creditPayment.create({
        data: {
          customerId,
          clientId: data.clientId ?? null,
          saleId: data.saleId,
          amount: data.amount,
          paymentDate: paidAt,
          method,
          reference,
          receiptNumber,
          notes: data.notes,
        },
        include: { customer: { select: { id: true, name: true, phone: true } } },
      });

      await tx.creditLedgerEntry.create({
        data: {
          customerId,
          type: 'REPAYMENT',
          amount: data.amount,
          balanceAfter: updatedCustomer.outstandingBalance,
          referenceId: created.id,
          referenceType: 'PAYMENT',
          description: data.notes || `Credit repayment${reference ? ` (Ref: ${reference})` : ''}`,
          createdAt: paidAt,
        },
      });

      const shiftId = await resolveShiftId(tx, userId, customer.shopId);
      await tx.cashTransaction.create({
        data: {
          shopId: customer.shopId,
          shiftId,
          type: 'CREDIT_COLLECTION',
          method,
          amount: data.amount,
          reference: created.id,
          userId: userId || null,
          note: `Credit repayment from ${customer.name}${reference ? ` (Ref: ${reference})` : ''}`,
          createdAt: paidAt,
        },
      });

      return created;
    });

    await auditService.logDetailed({
      shopId: customer.shopId,
      userId: userId || null,
      action: 'PAYMENT_RECORDED',
      entity: 'Customer',
      entityId: customerId,
      newValue: { amount: data.amount, method, reference, paymentDate: paidAt, receiptNumber, customerName: customer.name },
    });

    return payment;
  }

  async getCreditHistory(customerId: string, page = 1, limit = 50) {
    const skip = (page - 1) * limit;
    const [payments, total] = await Promise.all([
      prisma.creditPayment.findMany({
        where: { customerId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.creditPayment.count({ where: { customerId } }),
    ]);
    return { payments, total, page, limit };
  }

  async getOutstandingCredits(shopId: string) {
    return prisma.customer.findMany({
      where: { shopId, isArchived: false, outstandingBalance: { gt: 0 } },
      orderBy: { outstandingBalance: 'desc' },
    });
  }
}

export const customerService = new CustomerService();
