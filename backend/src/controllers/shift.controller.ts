import { Request, Response, NextFunction } from 'express';
import prisma from '../config/database';

export class ShiftController {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req.user as { userId?: string } | undefined)?.userId;
      if (!userId) {
        res.status(401).json({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
          timestamp: new Date().toISOString(),
        });
        return;
      }

      const shopId = (req.user as { shopId?: string } | undefined)?.shopId;
      const shifts = await prisma.shift.findMany({
        where: { userId, ...(shopId ? { shopId } : {}) },
        orderBy: { startedAt: 'desc' },
        take: 20,
      });

      res.json({ success: true, data: shifts, timestamp: new Date().toISOString() });
    } catch (error) {
      next(error);
    }
  }

  async listByShop(req: Request, res: Response, next: NextFunction) {
    try {
      const shopId = req.params.shopId;
      const shifts = await prisma.shift.findMany({
        where: { shopId },
        include: { user: { select: { id: true, name: true } } },
        orderBy: { startedAt: 'desc' },
        take: 100,
      });
      res.json({ success: true, data: shifts, timestamp: new Date().toISOString() });
    } catch (error) {
      next(error);
    }
  }

  async active(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req.user as { userId?: string } | undefined)?.userId;
      if (!userId) {
        res.status(401).json({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
          timestamp: new Date().toISOString(),
        });
        return;
      }

      const shopId = (req.user as { shopId?: string } | undefined)?.shopId;
      const activeShift = await prisma.shift.findFirst({
        where: { userId, ...(shopId ? { shopId } : {}), isActive: true },
        orderBy: { startedAt: 'desc' },
      });
      let withExpected = activeShift;
      if (activeShift) {
        const movement = await prisma.cashTransaction.aggregate({
          where: {
            shopId: activeShift.shopId,
            shiftId: activeShift.id,
            method: 'cash',
            type: { in: ['SALE', 'CREDIT_COLLECTION', 'REFUND', 'ADJUSTMENT', 'EXPENSE', 'PURCHASE'] },
          },
          _sum: { amount: true },
        });
        withExpected = { ...activeShift, expectedCash: activeShift.openingCashBalance + (movement._sum.amount ?? 0) };
      }

      res.json({ success: true, data: withExpected, timestamp: new Date().toISOString() });
    } catch (error) {
      next(error);
    }
  }

  async openShift(req: Request, res: Response, next: NextFunction) {
    try {
      const { openingCashBalance } = req.body || {};
      const user = req.user as { userId?: string; shopId?: string } | undefined;
      const userId = user?.userId;
      // requireBodyShopAccess has already validated access and set params.shopId.
      const shopId = req.params.shopId || (req.body && req.body.shopId) || user?.shopId;

      if (!shopId) {
        res.status(400).json({
          success: false,
          error: { code: 'VALIDATION_ERROR', message: 'Shop context required' },
          timestamp: new Date().toISOString(),
        });
        return;
      }

      // Check if user has an open shift today
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const existingShift = await prisma.shift.findFirst({
        where: {
          userId,
          shopId,
          startedAt: { gte: today },
          closedAt: null,
        },
      });

      if (existingShift) {
        res.status(400).json({
          success: false,
          error: { code: 'VALIDATION_ERROR', message: 'Shift already open' },
          timestamp: new Date().toISOString(),
        });
        return;
      }

      const shift = await prisma.shift.create({
        data: {
          userId: userId!,
          shopId,
          openingCashBalance: openingCashBalance ? Number(openingCashBalance) : 0,
          startedAt: new Date(),
        },
      });

      res.json({
        success: true,
        data: { shift },
        message: 'Shift opened successfully',
        timestamp: new Date().toISOString(),
      });
    } catch (error: unknown) {
      next(error);
    }
  }

  async closeShift(req: Request, res: Response, next: NextFunction) {
    try {
      const rawCounted = (req.body as { countedCash?: number | string; note?: string }).countedCash;
      const countedCash = Number(rawCounted);
      const note = String((req.body as { note?: string }).note || '').trim() || null;
      const user = req.user as { userId?: string; shopId?: string } | undefined;
      const userId = user?.userId;
      // requireBodyShopAccess has already validated access and set params.shopId.
      const shopId = req.params.shopId || (req.body && req.body.shopId) || user?.shopId;

      if (!Number.isFinite(countedCash) || countedCash < 0) {
        res.status(400).json({
          success: false,
          error: { code: 'VALIDATION_ERROR', message: 'A valid counted cash amount is required' },
          timestamp: new Date().toISOString(),
        });
        return;
      }

      // Find the open shift
      const shift = await prisma.shift.findFirst({
        where: {
          userId,
          shopId,
          isActive: true,
        },
        orderBy: { startedAt: 'desc' },
      });

      if (!shift) {
        res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'No active shift found' },
          timestamp: new Date().toISOString(),
        });
        return;
      }

      const shop = await prisma.shop.findUnique({
        where: { id: shopId },
        select: { id: true, ownerId: true, currency: true },
      });
      if (!shop) {
        res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Shop not found' },
          timestamp: new Date().toISOString(),
        });
        return;
      }

      // Expected cash = opening balance + this cashier's cash movements during
      // the shift (credit/mobile-money sales must not inflate expected cash).
      const cashier = await prisma.user.findUnique({
        where: { id: userId! },
        select: { name: true },
      });
      const cashMovement = await prisma.cashTransaction.aggregate({
        where: {
          shopId,
          shiftId: shift.id,
          method: 'cash',
          type: { in: ['SALE', 'CREDIT_COLLECTION', 'REFUND', 'ADJUSTMENT', 'EXPENSE', 'PURCHASE'] },
        },
        _sum: { amount: true },
      });
      const expectedCash = shift.openingCashBalance + (cashMovement._sum.amount ?? 0);
      const discrepancy = countedCash - expectedCash;

      const result = await prisma.$transaction(async (tx) => {
        const closed = await tx.shift.update({
          where: { id: shift.id },
          data: {
            countedCash,
            expectedCash,
            discrepancy,
            discrepancyNote: note,
            isActive: false,
            closedAt: new Date(),
          },
        });

        // Cash discrepancy belongs to the shop owner, not the cashier.
        if (Math.abs(discrepancy) >= 0.01) {
          const currency = shop.currency || 'TZS';
          await tx.notification.create({
            data: {
              userId: shop.ownerId,
              shopId: shop.id,
              title: 'Tofauti ya fedha',
              body: `${cashier?.name ?? 'Mfanyakazi'} amefunga zamu akiwa na ${discrepancy > 0 ? 'ziada' : 'upungufu'} wa ${currency} ${Math.abs(discrepancy).toLocaleString('en-US')}`,
              type: 'cash_discrepancy',
            },
          });
        }

        return closed;
      });

      res.json({
        success: true,
        data: { shift: result, discrepancy },
        message: 'Shift closed successfully',
        timestamp: new Date().toISOString(),
      });
    } catch (error: unknown) {
      next(error);
    }
  }

  async decideDiscrepancy(req: Request, res: Response, next: NextFunction) {
    try {
      const { decision, note } = req.body as { decision?: string; note?: string };
      const allowed = ['ACCEPTED', 'EMPLOYEE_PAYS', 'INVESTIGATE'];
      if (!decision || !allowed.includes(decision)) {
        res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid discrepancy decision' }, timestamp: new Date().toISOString() });
        return;
      }
      const userId = (req.user as { userId?: string }).userId;
      const existing = await prisma.shift.findUnique({ where: { id: req.params.id }, include: { shop: { select: { ownerId: true } } } });
      if (!existing || existing.shop.ownerId !== userId) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Shift not found' }, timestamp: new Date().toISOString() });
        return;
      }
      if (existing.discrepancyDecision) {
        res.status(409).json({ success: false, error: { code: 'CONFLICT', message: 'This discrepancy has already been decided' }, timestamp: new Date().toISOString() });
        return;
      }
      const shift = await prisma.shift.update({
        where: { id: req.params.id },
        data: {
          discrepancyDecision: decision,
          discrepancyNote: note ? String(note).trim() : existing.discrepancyNote,
          discrepancyDecidedBy: userId,
          discrepancyDecidedAt: new Date(),
        },
      });
      await prisma.auditLog.create({
        data: {
          shopId: existing.shopId,
          userId,
          action: 'SHIFT_DISCREPANCY_DECIDED',
          entity: 'Shift',
          entityId: shift.id,
          newValue: { decision, note: note || null, discrepancy: existing.discrepancy },
        },
      });
      res.json({ success: true, data: shift, timestamp: new Date().toISOString() });
    } catch (error) { next(error); }
  }
}

export const shiftController = new ShiftController();