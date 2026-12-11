import prisma from '../config/database';

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

const parseDate = (value?: string, endOfDay = false) => {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  if (endOfDay) date.setHours(23, 59, 59, 999);
  return date;
};

const periodWhere = (from?: string, to?: string) => {
  const start = parseDate(from);
  const end = parseDate(to, true);
  if (!start && !end) return undefined;
  return { ...(start ? { gte: start } : {}), ...(end ? { lte: end } : {}) };
};

export class ContactService {
  async list(shopId: string, type?: string) {
    return prisma.contact.findMany({
      where: { shopId, isArchived: false, ...(type ? { type } : {}) },
      orderBy: { name: 'asc' },
    });
  }

  async create(shopId: string, data: { name: string; phone?: string; type?: string; notes?: string }) {
    const name = String(data.name || '').trim();
    if (!name) throw { status: 422, code: 'VALIDATION_ERROR', message: 'Name is required' };
    const type = data.type === 'LENDER' ? 'LENDER' : 'OTHER';
    return prisma.contact.create({
      data: { shopId, name, phone: data.phone?.trim() || null, type, notes: data.notes?.trim() || null },
    });
  }

  async update(shopId: string, id: string, data: { name?: string; phone?: string; type?: string; notes?: string }) {
    const contact = await prisma.contact.findFirst({ where: { id, shopId } });
    if (!contact) throw { status: 404, code: 'NOT_FOUND', message: 'Contact not found' };
    return prisma.contact.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: String(data.name).trim() } : {}),
        ...(data.phone !== undefined ? { phone: data.phone?.trim() || null } : {}),
        ...(data.type !== undefined ? { type: data.type === 'LENDER' ? 'LENDER' : 'OTHER' } : {}),
        ...(data.notes !== undefined ? { notes: data.notes?.trim() || null } : {}),
      },
    });
  }

  async archive(shopId: string, id: string) {
    const contact = await prisma.contact.findFirst({ where: { id, shopId } });
    if (!contact) throw { status: 404, code: 'NOT_FOUND', message: 'Contact not found' };
    return prisma.contact.update({ where: { id }, data: { isArchived: true } });
  }

  async lenders(shopId: string) {
    const [contacts, loans] = await Promise.all([
      prisma.contact.findMany({ where: { shopId, type: 'LENDER', isArchived: false } }),
      prisma.loan.findMany({ where: { shopId }, orderBy: { createdAt: 'desc' } }),
    ]);

    const map = new Map<string, {
      name: string; phone: string | null; contactId: string | null; loanCount: number;
      totalBorrowed: number; totalOutstanding: number; totalRepaid: number; lastLoanAt: string | null;
    }>();

    const ensure = (name: string, phone: string | null = null, contactId: string | null = null) => {
      const key = name.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, { name: name.trim(), phone, contactId, loanCount: 0, totalBorrowed: 0, totalOutstanding: 0, totalRepaid: 0, lastLoanAt: null });
      }
      const row = map.get(key)!;
      if (contactId && !row.contactId) row.contactId = contactId;
      if (phone && !row.phone) row.phone = phone;
      return row;
    };

    for (const c of contacts) ensure(c.name, c.phone, c.id);
    for (const loan of loans) {
      const row = ensure(loan.lender, null, loan.lenderContactId);
      row.loanCount += 1;
      row.totalBorrowed += Number(loan.amount || 0);
      row.totalOutstanding += Number(loan.remainingBalance || 0);
      row.totalRepaid += Math.max(0, Number(loan.amount || 0) - Number(loan.remainingBalance || 0));
      if (!row.lastLoanAt || loan.createdAt.toISOString() > row.lastLoanAt) row.lastLoanAt = loan.createdAt.toISOString();
    }

    return Array.from(map.values())
      .map((row) => ({ ...row, totalBorrowed: round2(row.totalBorrowed), totalOutstanding: round2(row.totalOutstanding), totalRepaid: round2(row.totalRepaid) }))
      .sort((a, b) => b.totalOutstanding - a.totalOutstanding || a.name.localeCompare(b.name));
  }

  async lenderDetail(shopId: string, identifier: string, from?: string, to?: string) {
    const contact = await prisma.contact.findFirst({ where: { shopId, id: identifier, type: 'LENDER' } });
    const name = contact?.name || decodeURIComponent(identifier);
    const loans = await prisma.loan.findMany({
      where: {
        shopId,
        OR: [{ lenderContactId: contact?.id || '__none__' }, { lender: { equals: name, mode: 'insensitive' } }],
        ...(periodWhere(from, to) ? { createdAt: periodWhere(from, to) } : {}),
      },
      include: { repayments: { orderBy: { repaymentDate: 'desc' } } },
      orderBy: { createdAt: 'desc' },
    });
    const allLoans = await prisma.loan.findMany({
      where: { shopId, OR: [{ lenderContactId: contact?.id || '__none__' }, { lender: { equals: name, mode: 'insensitive' } }] },
      select: { amount: true, remainingBalance: true },
    });
    const repayments = loans.flatMap((loan) => loan.repayments.map((r) => ({ ...r, loanLender: loan.lender })));
    const totalBorrowed = round2(allLoans.reduce((sum, l) => sum + Number(l.amount || 0), 0));
    const totalOutstanding = round2(allLoans.reduce((sum, l) => sum + Number(l.remainingBalance || 0), 0));
    return {
      contact: contact || { id: null, name, phone: null, notes: null, type: 'LENDER' },
      period: { from: from || null, to: to || null },
      summary: {
        loanCount: allLoans.length,
        totalBorrowed,
        totalOutstanding,
        totalRepaid: round2(Math.max(0, totalBorrowed - totalOutstanding)),
        periodLoans: loans.length,
        periodRepayments: round2(repayments.reduce((sum, r) => sum + Number(r.amount || 0), 0)),
      },
      loans,
      repayments: repayments.sort((a, b) => b.repaymentDate.getTime() - a.repaymentDate.getTime()),
    };
  }

  async others(shopId: string) {
    const contacts = await prisma.contact.findMany({ where: { shopId, type: 'OTHER', isArchived: false }, orderBy: { name: 'asc' } });
    const expenses = await prisma.expense.findMany({
      where: { shopId, personType: 'CONTACT', approvalStatus: 'APPROVED' },
      select: { personId: true, amount: true },
    });
    const totals = new Map<string, { count: number; total: number }>();
    for (const e of expenses) {
      if (!e.personId) continue;
      const row = totals.get(e.personId) || { count: 0, total: 0 };
      row.count += 1;
      row.total += Number(e.amount || 0);
      totals.set(e.personId, row);
    }
    return contacts.map((c) => ({
      ...c,
      expenseCount: totals.get(c.id)?.count || 0,
      totalPaid: round2(totals.get(c.id)?.total || 0),
    }));
  }

  async otherDetail(shopId: string, id: string, from?: string, to?: string) {
    const contact = await prisma.contact.findFirst({ where: { id, shopId, type: 'OTHER' } });
    if (!contact) throw { status: 404, code: 'NOT_FOUND', message: 'Contact not found' };
    const expenses = await prisma.expense.findMany({
      where: { shopId, personType: 'CONTACT', personId: id, ...(periodWhere(from, to) ? { expenseDate: periodWhere(from, to) } : {}) },
      orderBy: { expenseDate: 'desc' },
    });
    return {
      contact,
      period: { from: from || null, to: to || null },
      summary: {
        expenseCount: expenses.length,
        totalPaid: round2(expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0)),
      },
      expenses,
    };
  }

  async supplierLedger(shopId: string, supplierId: string, from?: string, to?: string) {
    const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, shopId, deletedAt: null } });
    if (!supplier) throw { status: 404, code: 'NOT_FOUND', message: 'Supplier not found' };
    const purchases = await prisma.purchase.findMany({
      where: { shopId, supplierId, deletedAt: null, ...(periodWhere(from, to) ? { date: periodWhere(from, to) } : {}) },
      orderBy: { date: 'desc' },
    });
    const all = await prisma.purchase.findMany({
      where: { shopId, supplierId, deletedAt: null, status: { not: 'CANCELLED' } },
      select: { total: true, amountPaid: true, returnedValue: true },
    });
    const totalPurchases = round2(all.reduce((sum, p) => sum + Number(p.total || 0), 0));
    const totalPaid = round2(all.reduce((sum, p) => sum + Number(p.amountPaid || 0), 0));
    const totalReturned = round2(all.reduce((sum, p) => sum + Number(p.returnedValue || 0), 0));
    return {
      supplier,
      period: { from: from || null, to: to || null },
      summary: {
        purchaseCount: all.length,
        totalPurchases,
        totalPaid,
        totalReturned,
        balance: round2(Math.max(0, totalPurchases - totalPaid - totalReturned)),
        periodPurchases: purchases.length,
        periodTotal: round2(purchases.reduce((sum, p) => sum + Number(p.total || 0), 0)),
      },
      purchases,
    };
  }

  async employeeDetail(shopId: string, employeeId: string, from?: string, to?: string) {
    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, shopId },
      include: { user: { select: { id: true, name: true, email: true, phone: true, avatarUrl: true, isActive: true, lastLoginAt: true } } },
    });
    if (!employee) throw { status: 404, code: 'NOT_FOUND', message: 'Employee not found' };
    const saleWhere = { shopId, userId: employee.userId, ...(periodWhere(from, to) ? { saleDate: periodWhere(from, to) } : {}) };
    const expenseWhere = {
      shopId,
      OR: [
        { userId: employee.userId },
        { personType: 'EMPLOYEE', personId: employee.id },
      ],
      ...(periodWhere(from, to) ? { expenseDate: periodWhere(from, to) } : {}),
    };
    const [sales, expenses, damage, shifts] = await Promise.all([
      prisma.sale.findMany({ where: saleWhere, orderBy: { saleDate: 'desc' }, take: 100, select: { id: true, receiptNumber: true, saleDate: true, grandTotal: true, status: true, paymentMethod: true, customer: { select: { name: true } } } }),
      prisma.expense.findMany({ where: expenseWhere, orderBy: { expenseDate: 'desc' }, take: 100 }),
      prisma.damageReport.findMany({ where: { shopId, reportedBy: employee.userId, ...(periodWhere(from, to) ? { createdAt: periodWhere(from, to) } : {}) }, orderBy: { createdAt: 'desc' }, take: 100 }),
      prisma.shift.findMany({ where: { shopId, userId: employee.userId, ...(periodWhere(from, to) ? { startedAt: periodWhere(from, to) } : {}) }, orderBy: { startedAt: 'desc' }, take: 30 }).catch(() => []),
    ]);
    return {
      employee,
      period: { from: from || null, to: to || null },
      summary: {
        salesCount: sales.length,
        salesTotal: round2(sales.reduce((sum, s) => sum + Number(s.grandTotal || 0), 0)),
        expensesCount: expenses.length,
        expensesTotal: round2(expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0)),
        damageCount: damage.length,
        damageLoss: round2(damage.reduce((sum, d) => sum + Number(d.lossAmount || 0), 0)),
      },
      sales,
      expenses,
      damage,
      shifts,
    };
  }

  async peopleOptions(shopId: string) {
    const [employees, suppliers, contacts, customers] = await Promise.all([
      prisma.employee.findMany({ where: { shopId, deletedAt: null }, include: { user: { select: { id: true, name: true } } }, orderBy: { createdAt: 'asc' } }),
      prisma.supplier.findMany({ where: { shopId, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      prisma.contact.findMany({ where: { shopId, isArchived: false }, select: { id: true, name: true, type: true }, orderBy: { name: 'asc' } }),
      prisma.customer.findMany({ where: { shopId, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 500 }),
    ]);
    return {
      employees: employees.map((e) => ({ id: e.id, name: e.user.name, role: e.role })),
      suppliers,
      contacts,
      customers,
    };
  }
}

export const contactService = new ContactService();
