import prisma from '../config/database';
import { businessDateStart, businessDateEnd, resolveReportRange, isReportPeriod } from '../utils/report-period';
import { Prisma } from '@prisma/client';
import { auditService } from './audit.service';
import { approvalService } from './approval.service';
import { resolveShiftId } from '../utils/shift';

/**
 * Built-in categories. `nameEn` is the stable value stored on expenses so
 * existing reports and exports stay readable; the UI shows nameSw in Swahili.
 */
export const DEFAULT_EXPENSE_CATEGORIES = [
  { nameEn: 'Rent', nameSw: 'Kodi' },
  { nameEn: 'Wages', nameSw: 'Mishahara' },
  { nameEn: 'Transport', nameSw: 'Usafirishaji' },
  { nameEn: 'Utilities', nameSw: 'Huduma (maji, umeme)' },
  { nameEn: 'Food', nameSw: 'Chakula' },
  { nameEn: 'Other', nameSw: 'Nyingine' },
] as const;

/**
 * Removed categories: product purchases must be recorded under Purchases
 * ("Bidhaa Zilizonunuliwa") so a single purchase is never counted twice.
 */
const EXPENSE_CATEGORY_SW: Record<string, string> = {
  Rent: 'Kodi', Wages: 'Mishahara', Transport: 'Usafirishaji', Utilities: 'Huduma (maji, umeme)', Food: 'Chakula', Other: 'Nyingine',
};

const REMOVED_CATEGORY_NAMES = new Set(['restocking', 'ununuzi wa bidhaa']);

function assertNotRemovedCategory(category: string) {
  if (REMOVED_CATEGORY_NAMES.has(normalizeCategoryName(category).toLowerCase())) {
    throw {
      status: 422,
      code: 'EXPENSE_CATEGORY_REMOVED',
      message: 'Kategoria ya "Ununuzi wa bidhaa" imeondolewa. Rekodi ununuzi kwenye "Bidhaa Zilizonunuliwa".',
    };
  }
}

export type ExpenseCategoryView = {
  id: string;
  value: string;
  nameEn: string;
  nameSw: string;
  isDefault: boolean;
};

function normalizeCategoryName(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export class ExpenseService {
  /**
   * Default (built-in) categories plus this shop's custom categories. Custom
   * entries are tenant-scoped by `shopId`, never global.
   */
  async listExpenseCategories(shopId: string): Promise<ExpenseCategoryView[]> {
    const custom = await prisma.expenseCategory.findMany({
      where: { shopId, isArchived: false },
      orderBy: { createdAt: 'asc' },
    });

    const defaults: ExpenseCategoryView[] = DEFAULT_EXPENSE_CATEGORIES.map((category) => ({
      id: `default:${category.nameEn}`,
      value: category.nameEn,
      nameEn: category.nameEn,
      nameSw: category.nameSw,
      isDefault: true,
    }));

    return [
      ...defaults,
      ...custom.map((category) => ({
        id: category.id,
        value: category.nameEn,
        nameEn: category.nameEn,
        nameSw: category.nameSw,
        isDefault: false,
      })),
    ];
  }

  async createExpenseCategory(
    shopId: string,
    userId: string,
    data: { nameEn: string; nameSw: string }
  ): Promise<ExpenseCategoryView> {
    const nameEn = normalizeCategoryName(data.nameEn);
    const nameSw = normalizeCategoryName(data.nameSw);

    if (!nameEn || !nameSw) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'English and Swahili names are required' };
    }
    assertNotRemovedCategory(nameEn);
    assertNotRemovedCategory(nameSw);

    const lowered = nameEn.toLowerCase();
    if (DEFAULT_EXPENSE_CATEGORIES.some((category) => category.nameEn.toLowerCase() === lowered)) {
      throw { status: 409, code: 'DUPLICATE_EXPENSE_CATEGORY', message: `"${nameEn}" already exists as a built-in category` };
    }

    const existing = await prisma.expenseCategory.findFirst({
      where: { shopId, isArchived: false, nameEn: { equals: nameEn, mode: 'insensitive' } },
      select: { id: true },
    });
    if (existing) {
      throw { status: 409, code: 'DUPLICATE_EXPENSE_CATEGORY', message: `"${nameEn}" already exists for this shop` };
    }

    let created;
    try {
      created = await prisma.expenseCategory.create({
        data: { shopId, nameEn, nameSw },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw { status: 409, code: 'DUPLICATE_EXPENSE_CATEGORY', message: `"${nameEn}" already exists for this shop` };
      }
      throw err;
    }

    await auditService.logDetailed({
      shopId,
      userId,
      action: 'EXPENSE_CATEGORY_CREATED',
      entity: 'ExpenseCategory',
      entityId: created.id,
      newValue: { nameEn, nameSw },
    });

    return {
      id: created.id,
      value: created.nameEn,
      nameEn: created.nameEn,
      nameSw: created.nameSw,
      isDefault: false,
    };
  }

  async listExpenses(shopId: string, filters: {
    page?: number;
    limit?: number;
    category?: string;
    from?: string;
    to?: string;
    approvalStatus?: string;
    period?: string;
    userId?: string;
  }) {
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(filters.limit) || 50));
    const skip = (page - 1) * limit;

    const where: Prisma.ExpenseWhereInput = { shopId, deletedAt: null, ...(filters.userId ? { userId: filters.userId } : {}) };
    if (filters.category) where.category = filters.category;
    if (filters.approvalStatus) where.approvalStatus = filters.approvalStatus;
    if (filters.period && isReportPeriod(filters.period)) {
      const range = resolveReportRange(filters.period, filters.from, filters.to);
      where.expenseDate = { gte: range.from, lte: range.to };
    } else if (filters.from || filters.to) {
      const expenseDate: Prisma.DateTimeFilter = {};
      const start = businessDateStart(filters.from);
      const end = businessDateEnd(filters.to);
      if (start) expenseDate.gte = start;
      if (end) expenseDate.lte = end;
      where.expenseDate = expenseDate;
    }

    const [expenses, total] = await Promise.all([
      prisma.expense.findMany({
        where,
        include: { user: { select: { name: true } } },
        orderBy: { expenseDate: 'desc' },
        skip,
        take: limit,
      }),
      prisma.expense.count({ where }),
    ]);

    return { expenses, total, page, limit };
  }

  async getExpense(expenseId: string) {
    const expense = await prisma.expense.findUnique({
      where: { id: expenseId },
      include: { user: { select: { name: true } } },
    });
    if (!expense) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Expense not found' };
    }
    return expense;
  }

  async createExpense(shopId: string, userId: string, data: {
    clientId?: string;
    category: string;
    amount: number;
    description?: string;
    receiptUrl?: string;
    expenseDate?: string;
    paymentMethod?: string;
    personType?: string;
    personId?: string;
    personName?: string;
  }, actorRole?: string) {
    assertNotRemovedCategory(data.category);

    if (data.clientId) {
      const existing = await prisma.expense.findFirst({ where: { shopId, clientId: data.clientId } });
      if (existing) return existing;
    }

    const approved = actorRole === 'BUSINESS_OWNER';
    const expenseDate = data.expenseDate ? new Date(data.expenseDate) : new Date();
    const expenseShiftId = await resolveShiftId(prisma, userId, shopId);
    const expense = await prisma.$transaction(async (tx) => {
      const created = await tx.expense.create({
        data: {
          shopId,
          clientId: data.clientId ?? null,
          userId,
          category: data.category,
          amount: data.amount,
          description: data.description,
          receiptUrl: data.receiptUrl,
          paymentMethod: data.paymentMethod || 'cash',
          shiftId: expenseShiftId,
          personType: data.personType || null,
          personId: data.personId || null,
          personName: data.personName || null,
          approvalStatus: approved ? 'APPROVED' : 'PENDING',
          expenseDate,
        },
      });
      if (approved) {
        await tx.cashTransaction.create({
          data: {
            shopId,
            shiftId: expenseShiftId,
            type: 'EXPENSE',
            method: (data.paymentMethod || 'cash').toLowerCase(),
            amount: -Math.abs(data.amount),
            reference: created.id,
            userId,
            note: `${data.category}${data.description ? ` — ${data.description}` : ''}`,
            createdAt: expenseDate,
          },
        });
      }
      return created;
    });

    await auditService.logDetailed({
      shopId,
      userId,
      action: 'EXPENSE_CREATED',
      entity: 'Expense',
      entityId: expense.id,
      newValue: { category: data.category, amount: data.amount, approvalStatus: approved ? 'APPROVED' : 'PENDING' },
    });

    const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { ownerId: true } });
    if (!approved && shop?.ownerId && shop.ownerId !== userId) {
      await approvalService.notify(
        shop.ownerId,
        shopId,
        'Ombi la idhini ya gharama',
        `Gharama mpya ya ${EXPENSE_CATEGORY_SW[data.category] ?? data.category} ya TZS ${Number(data.amount).toLocaleString('en-US')} inasubiri idhini yako.`,
        { type: 'EXPENSE', expenseId: expense.id }
      );
    }

    return expense;
  }

  async updateExpense(expenseId: string, data: {
    category?: string;
    amount?: number;
    description?: string;
    receiptUrl?: string;
    expenseDate?: string;
    paymentMethod?: string;
    personType?: string;
    personId?: string;
    personName?: string;
  }) {
    const expense = await prisma.expense.findUnique({ where: { id: expenseId } });
    if (!expense) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Expense not found' };
    }
    if (data.category !== undefined) assertNotRemovedCategory(data.category);
    if (expense.approvalStatus === 'APPROVED') {
      throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'Approved expenses cannot be edited. Reverse the expense instead.' };
    }

    // Whitelist: approvalStatus, shopId and deletedAt are never editable here.
    return prisma.expense.update({
      where: { id: expenseId },
      data: {
        ...(data.category !== undefined ? { category: data.category } : {}),
        ...(data.amount !== undefined ? { amount: data.amount } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.receiptUrl !== undefined ? { receiptUrl: data.receiptUrl } : {}),
        ...(data.paymentMethod !== undefined ? { paymentMethod: data.paymentMethod } : {}),
        ...(data.expenseDate !== undefined ? { expenseDate: new Date(data.expenseDate) } : {}),
        ...(data.personType !== undefined ? { personType: data.personType || null } : {}),
        ...(data.personId !== undefined ? { personId: data.personId || null } : {}),
        ...(data.personName !== undefined ? { personName: data.personName || null } : {}),
      },
    });
  }

  async deleteExpense(
    expenseId: string,
    userId: string,
    actorRole: string,
    data: { reason?: string } = {}
  ) {
    const reason = (data.reason || '').trim();
    if (reason.length < 3) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'A deletion reason is required.' };
    }

    const expense = await prisma.expense.findFirst({ where: { id: expenseId, deletedAt: null } });
    if (!expense) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Expense not found' };
    }

    // Approved expenses affect the cash ledger, so only the Owner may delete
    // them (with a reason); everyone else must ask the Owner to correct it.
    if (expense.approvalStatus === 'APPROVED' && actorRole !== 'BUSINESS_OWNER') {
      throw {
        status: 403,
        code: 'FORBIDDEN',
        message: 'Approved expenses can only be deleted by the Owner.',
      };
    }

    const result = await prisma.$transaction(async (tx) => {
      if (expense.approvalStatus === 'APPROVED') {
        const cash = await tx.cashTransaction.findFirst({
          where: { type: 'EXPENSE', reference: expenseId },
          orderBy: { createdAt: 'desc' },
          select: { amount: true, method: true },
        });
        if (cash && cash.amount < 0) {
          const reversalShiftId = await resolveShiftId(tx, userId, expense.shopId);
          await tx.cashTransaction.create({
            data: {
              shopId: expense.shopId,
              shiftId: reversalShiftId,
              type: 'ADJUSTMENT',
              method: cash.method ?? 'cash',
              amount: Math.abs(cash.amount),
              reference: expenseId,
              userId,
              note: `Expense deleted: ${reason}`,
            },
          });
        }
      }
      return tx.expense.update({
        where: { id: expenseId },
        data: { deletedAt: new Date() },
      });
    });

    await auditService.logDetailed({
      shopId: expense.shopId,
      userId,
      action: 'EXPENSE_DELETED',
      entity: 'Expense',
      entityId: expenseId,
      oldValue: {
        amount: expense.amount,
        category: expense.category,
        approvalStatus: expense.approvalStatus,
      },
      newValue: {
        deleted: true,
        reason,
        cashReversed: expense.approvalStatus === 'APPROVED',
      },
    });

    return result;
  }

  async setApprovalStatus(expenseId: string, approvalStatus: string, userId: string) {
    if (!['PENDING', 'APPROVED', 'REJECTED'].includes(approvalStatus)) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'Invalid approval status' };
    }

    const expense = await prisma.expense.findUnique({ where: { id: expenseId }, include: { user: { select: { name: true } } } });
    if (!expense) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Expense not found' };
    }
    if (expense.approvalStatus === 'APPROVED') {
      throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'Expense is already approved' };
    }

    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.expense.update({
        where: { id: expenseId },
        data: { approvalStatus },
      });

      // Once approved, post the expense to the cash ledger as a cash outflow.
      if (approvalStatus === 'APPROVED') {
        const shiftId = expense.shiftId ?? await resolveShiftId(tx, expense.userId, expense.shopId);
        await tx.cashTransaction.create({
          data: {
            shopId: expense.shopId,
            shiftId,
            type: 'EXPENSE',
            method: (expense.paymentMethod || 'cash').toLowerCase(),
            amount: -Math.abs(expense.amount),
            reference: expense.id,
            userId,
            note: `${expense.category}${expense.description ? ` — ${expense.description}` : ''}`,
          },
        });
      }

      return result;
    });

    await auditService.logDetailed({
      shopId: expense.shopId,
      userId,
      action: approvalStatus === 'APPROVED' ? 'EXPENSE_APPROVED' : 'EXPENSE_REJECTED',
      entity: 'Expense',
      entityId: expenseId,
      oldValue: { approvalStatus: expense.approvalStatus },
      newValue: {
        approvalStatus,
        amount: expense.amount,
        category: expense.category,
        description: expense.description,
        recordedBy: expense.user?.name ?? null,
      },
    });

    const decider = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    const notes = await prisma.notification.findMany({ where: { data: { path: ['expenseId'], equals: expense.id } } });
    for (const note of notes) {
      const payload = (note.data && typeof note.data === 'object' ? note.data : {}) as Record<string, unknown>;
      await prisma.notification.update({
        where: { id: note.id },
        data: { isRead: true, data: { ...payload, status: approvalStatus, decidedByName: decider?.name ?? 'Mmiliki', decidedAt: new Date().toISOString() } },
      });
    }
    await approvalService.notify(
      expense.userId,
      expense.shopId,
      approvalStatus === 'APPROVED' ? 'Gharama imeidhinishwa' : 'Gharama imekataliwa',
      `Gharama yako ya ${EXPENSE_CATEGORY_SW[expense.category] ?? expense.category} ya TZS ${Number(expense.amount).toLocaleString('en-US')} ${approvalStatus === 'APPROVED' ? 'imeidhinishwa' : 'imekataliwa'}.`,
      { type: 'EXPENSE', expenseId: expense.id, status: approvalStatus }
    );

    return updated;
  }
}

export const expenseService = new ExpenseService();
