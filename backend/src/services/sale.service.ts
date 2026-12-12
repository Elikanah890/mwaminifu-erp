import prisma from '../config/database';
import { Prisma } from '@prisma/client';
import { generateReceiptNumber } from '../utils/otp.util';
import { shopService } from './shop.service';
import { auditService } from './audit.service';
import { evaluateCreditLimit } from '../utils/credit-limit';
import { sellingUnitCost, isBelowCost } from '../utils/pricing';
import { maxLineDiscount } from '../utils/discount';
import { isSameBusinessDay } from '../utils/report-period';
import { approvalService } from './approval.service';
import { resolveShiftId } from '../utils/shift';

const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

// Fractional quantities are only meaningful for measured units. Pieces,
// cartons, boxes and similar packaged units must be whole numbers.
const DECIMAL_UNIT_RE = /^(kg|kgs|kilogram|kilograms|g|gram|grams|mg|l|ltr|litre|liter|litres|liters|ml|m|meter|metre|cm|mm)$/i;
const isDecimalUnit = (name: string) => DECIMAL_UNIT_RE.test(name.trim());

export class SaleService {
  async createSale(
    shopId: string,
    userId: string,
    data: {
      customerId?: string;
      items: Array<{ productId: string; quantity: number; unit?: string; unitPrice?: number; baseUnits?: number; unitConfigId?: string; unitName?: string; baseUnitsPerConfig?: number; discount?: number; tax?: number }>;
      discount?: number;
      tax?: number;
      payments: Array<{ method: string; amount: number }>;
      suspended?: boolean;
      notes?: string;
      clientId?: string;
      isOffline?: boolean;
      allowNegativeStock?: boolean;
    },
    opts: {
      requireOpenShift?: boolean;
      creditLimitOverride?: boolean;
      allowBelowCostOverride?: boolean;
      allowDiscountOverride?: boolean;
      skipApprovalRevalidation?: boolean;
      actorRole?: string;
      actorName?: string;
      actorPermissions?: string[];
    } = {}
  ) {
    await shopService.verifyShopAccess(shopId, userId);

    // Idempotency: a replayed offline sale (same clientId) must not be
    // created twice. Return the original record instead.
    if (data.clientId) {
      const existing = await prisma.sale.findFirst({
        where: { clientId: data.clientId, shopId },
        include: { items: { include: { product: { select: { name: true } } } }, user: { select: { name: true } } },
      });
      if (existing) return existing;
    }

    // Defense in depth: the route schema also enforces this, but an empty sale
    // must never reach the database (it creates a meaningless 0-total receipt).
    if (data.items.length === 0) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'A sale needs at least one item' };
    }

    if (data.suspended) {
      return this.suspendSale(shopId, userId, data);
    }

    // Spec 8.8.1 — a cashier must open their shift (opening drawer balance)
    // before any sale can be recorded. Owners are not gated by default.
    const openShift = await prisma.shift.findFirst({
      where: { userId, shopId, isActive: true, status: 'OPEN' },
      orderBy: { startedAt: 'desc' },
    });
    if (opts.requireOpenShift && !openShift) {
      throw { status: 422, code: 'SHIFT_REQUIRED', message: 'Open your shift first' };
    }

    let sale;
    const creditOverride: {
      details: {
        customerId: string;
        customerName: string;
        creditLimit: number;
        previousOutstanding: number;
        creditAmount: number;
        projectedOutstanding: number;
        excess: number;
        reason?: string;
      } | null;
    } = { details: null };
    const belowCostSales: Array<{ productId: string; productName: string; unitPrice: number; unitCost: number; quantity: number; unitName: string }> = [];
    const priceOverrides: Array<{ productName: string; originalUnitPrice: number; unitPrice: number; quantity: number }> = [];
    const discountOverrides: Array<{ productName: string; requested: number; allowed: number }> = [];
    const discountOverrideAllowed = opts.allowDiscountOverride === true && opts.actorRole === 'BUSINESS_OWNER';
    try {
    sale = await prisma.$transaction(async (tx) => {
      const receiptNumber = generateReceiptNumber();

      // A customer attached to a sale must belong to the same shop, otherwise
      // credit could be posted against another tenant's customer record.
      if (data.customerId) {
        const customer = await tx.customer.findFirst({
          where: { id: data.customerId, shopId },
          select: { id: true },
        });
        if (!customer) {
          throw { status: 422, code: 'VALIDATION_ERROR', message: 'Customer does not belong to this shop' };
        }
      }

      let totalAmount = 0;
      let totalDiscountCap = 0;
      let itemDiscountApplied = 0;
      const saleItems: Array<{
        productId: string;
        quantity: number;
        unitPrice: number;
        originalUnitPrice?: number;
        costPrice: number;
        discount: number;
        tax: number;
        total: number;
        unit?: string;
        unitConfigId?: string | null;
        unitName?: string | null;
        baseUnitsPerConfig: number;
      }> = [];

      // Lock rows in a stable order so concurrent multi-item sales cannot deadlock.
      const orderedItems = [...data.items].sort((a, b) => a.productId.localeCompare(b.productId));
      for (const item of orderedItems) {
        const product = await tx.product.findFirst({
          where: { id: item.productId, shopId },
        });

        if (!product) {
          throw { status: 404, code: 'NOT_FOUND', message: `Product ${item.productId} not found` };
        }
        if (product.hasExpiry && product.expiryDate && new Date(product.expiryDate).getTime() < Date.now()) {
          throw { status: 422, code: 'PRODUCT_EXPIRED', message: `Bidhaa "${product.name}" imeisha muda wake na haiwezi kuuzwa.` };
        }

        const shopPrices = await tx.shopProductPrice.findMany({
          where: { shopId, productId: product.id },
        });
        const priceByKey = new Map(shopPrices.map((p) => [p.unitKey, p]));

        // Resolve the sold unit configuration (must belong to this product/shop).
        let baseUnitsPerConfig = item.baseUnitsPerConfig ?? item.baseUnits ?? 1;
        let unitName = item.unitName ?? item.unit ?? product.unit;
        let unitPrice = item.unitPrice;
        let listUnitPrice = item.unitPrice ?? 0;
        const canChangePrice =
          opts.actorRole === 'BUSINESS_OWNER' ||
          (opts.actorPermissions ?? []).includes('sales:price_override');

        if (item.unitConfigId) {
          const cfg = await tx.productUnitConfig.findFirst({
            where: { id: item.unitConfigId, productId: product.id },
          });
          if (!cfg) {
            throw {
              status: 422,
              code: 'VALIDATION_ERROR',
              message: `Unit configuration not found for "${product.name}"`,
            };
          }
          baseUnitsPerConfig = cfg.baseUnits;
          unitName = cfg.unitName;
          const shopPrice = priceByKey.get(cfg.id);
          const listPrice = shopPrice?.sellingPrice ?? cfg.sellingPrice;
          listUnitPrice = listPrice;
          const minPrice = shopPrice?.minPrice ?? cfg.minPrice;
          const maxPrice = shopPrice?.maxPrice ?? cfg.maxPrice;
          if (unitPrice == null) unitPrice = listPrice;
          // A permitted price override is not constrained to min/max; it is
          // still checked against purchase cost below.
          if (!canChangePrice) {
            if (minPrice != null && unitPrice < minPrice) unitPrice = minPrice;
            if (maxPrice != null && unitPrice > maxPrice) unitPrice = maxPrice;
          }
        } else {
          // Base-unit price comes from the shop-specific price row, falling
          // back to the legacy product columns for oldest records.
          const shopPrice = priceByKey.get('base');
          const listPrice = shopPrice?.sellingPrice ?? product.sellingPrice;
          listUnitPrice = listPrice;
          const minPrice = shopPrice?.minPrice ?? product.minPrice;
          const maxPrice = shopPrice?.maxPrice ?? product.maxPrice;
          if (unitPrice == null) unitPrice = listPrice;
          if (!canChangePrice) {
            if (minPrice != null && unitPrice < minPrice) unitPrice = minPrice;
            if (maxPrice != null && unitPrice > maxPrice) unitPrice = maxPrice;
          }
        }

        if (!Number.isInteger(item.quantity) && !isDecimalUnit(unitName)) {
          throw {
            status: 422,
            code: 'VALIDATION_ERROR',
            message: `Decimals are only allowed for measured units (Kg, Litre). "${unitName}" must be a whole number.`,
          };
        }

        const totalBaseUnits = round3(item.quantity * baseUnitsPerConfig);
        const resolvedUnitPrice = unitPrice ?? product.sellingPrice;
        const originalUnitPrice = round2(listUnitPrice || product.sellingPrice || resolvedUnitPrice);
        const priceChanged = Math.abs(originalUnitPrice - resolvedUnitPrice) > 0.005;
        if (priceChanged && !canChangePrice) {
          throw {
            status: 422,
            code: 'PRICE_OVERRIDE_FORBIDDEN',
            message: 'Huna ruhusa ya kubadilisha bei wakati wa kuuza.',
          };
        }

        if (!data.allowNegativeStock && product.stockQuantity < totalBaseUnits && product.isActive) {
          throw {
            status: 422,
            code: 'BUSINESS_RULE_VIOLATION',
            message: `Insufficient stock for "${product.name}". Available: ${product.stockQuantity} ${product.baseUnitName || ''}`.trim(),
          };
        }

        const itemDiscount = item.discount || 0;
        if (itemDiscount > item.quantity * resolvedUnitPrice) {
          throw { status: 422, code: 'VALIDATION_ERROR', message: `Discount cannot exceed the line total for "${product.name}"` };
        }
        const itemDiscountCap = maxLineDiscount(
          originalUnitPrice,
          item.quantity,
          product.maxDiscountType,
          product.maxDiscountValue
        );
        if (itemDiscount > itemDiscountCap + 0.005) {
          if (!discountOverrideAllowed) {
            throw {
              status: 422,
              code: 'DISCOUNT_LIMIT_EXCEEDED',
              message: `Punguzo la juu kwa bidhaa hii ni TZS ${itemDiscountCap}.`,
            };
          }
          discountOverrides.push({ productName: product.name, requested: itemDiscount, allowed: itemDiscountCap });
        }
        totalDiscountCap += itemDiscountCap;
        itemDiscountApplied += itemDiscount;
        const itemTotal = item.quantity * resolvedUnitPrice - itemDiscount;
        const itemTax = item.tax || 0;

        const unitCost = sellingUnitCost(product.costPrice, baseUnitsPerConfig);
        const effectiveUnitPrice = item.quantity > 0 ? round2(itemTotal / item.quantity) : resolvedUnitPrice;
        const baseBelowCost = isBelowCost(resolvedUnitPrice, unitCost);
        const effectiveBelowCost = isBelowCost(effectiveUnitPrice, unitCost);
        // A discount may never take a product below its purchase cost, even
        // for the Owner. Only an explicit price override may do that.
        const discountBelowCostAllowed = opts.allowBelowCostOverride === true && opts.actorRole === 'BUSINESS_OWNER';
        if (effectiveBelowCost && !baseBelowCost && !discountBelowCostAllowed) {
          throw {
            status: 422,
            code: 'DISCOUNT_BELOW_COST',
            message: `Punguzo linafanya bei ya "${product.name}" kuwa chini ya bei ya kununua (TZS ${unitCost}).`,
          };
        }
        if (baseBelowCost) {
          const overrideAllowed = opts.allowBelowCostOverride === true && opts.actorRole === 'BUSINESS_OWNER';
          if (!overrideAllowed) {
            throw {
              status: 422,
              code: 'BELOW_COST',
              message: `Bidhaa hii haiwezi kuuzwa chini ya bei ya kununua (TZS ${unitCost}).`,
            };
          }
          belowCostSales.push({
            productId: product.id,
            productName: product.name,
            unitPrice: resolvedUnitPrice,
            unitCost,
            quantity: item.quantity,
            unitName,
          });
        }

        if (priceChanged) {
          priceOverrides.push({
            productName: product.name,
            originalUnitPrice,
            unitPrice: resolvedUnitPrice,
            quantity: item.quantity,
          });
        }

        totalAmount += itemTotal;

        saleItems.push({
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: resolvedUnitPrice,
          originalUnitPrice,
          costPrice: product.costPrice || 0,
          discount: itemDiscount,
          tax: itemTax,
          total: itemTotal,
          unit: unitName,
          unitConfigId: item.unitConfigId ?? null,
          unitName,
          baseUnitsPerConfig,
        });

        if (!product.isService) {
          // Atomic, guarded decrement: prevents lost updates / overselling when
          // two sales of the same product run concurrently.
          const decremented = await tx.product.updateMany({
            where: {
              id: product.id,
              shopId,
              ...(data.allowNegativeStock ? {} : { stockQuantity: { gte: totalBaseUnits } }),
            },
            data: {
              stockQuantity: { decrement: totalBaseUnits },
              baseUnitStock: { decrement: totalBaseUnits },
            },
          });
          if (decremented.count === 0 && !data.allowNegativeStock) {
            throw {
              status: 422,
              code: 'BUSINESS_RULE_VIOLATION',
              message: `Insufficient stock for "${product.name}".`,
            };
          }
          const after = await tx.product.findUnique({ where: { id: product.id }, select: { stockQuantity: true } });
          const newStock = after?.stockQuantity ?? 0;

          await tx.stockAdjustment.create({
            data: {
              productId: product.id,
              quantityChange: -totalBaseUnits,
              reason: 'Sale',
              source: 'SALE',
              performedBy: userId,
              shopId,
            },
          });

          await tx.stockMovement.create({
            data: {
              shopId,
              productId: product.id,
              type: 'SALE',
              quantity: -totalBaseUnits,
              balanceAfter: newStock,
              reference: receiptNumber,
              userId,
              reason: 'Sale',
            },
          });
        }
      }

      const totalDiscount = data.discount || 0;
      const remainingDiscountCap = Math.max(0, round2(totalDiscountCap - itemDiscountApplied));
      if (totalDiscount > remainingDiscountCap + 0.005) {
        if (!discountOverrideAllowed) {
          throw {
            status: 422,
            code: 'DISCOUNT_LIMIT_EXCEEDED',
            message: `Punguzo la juu kwa bidhaa hizi ni TZS ${remainingDiscountCap}.`,
          };
        }
        discountOverrides.push({ productName: 'SALE', requested: totalDiscount, allowed: remainingDiscountCap });
      }
      if (totalDiscount > totalAmount) {
        throw { status: 422, code: 'VALIDATION_ERROR', message: 'Discount cannot exceed the sale subtotal' };
      }
      // The order-level discount is shared across lines proportionally; no
      // line may end up below its purchase cost because of that discount.
      if (totalDiscount > 0 && totalAmount > 0) {
        const ratio = totalDiscount / totalAmount;
        for (const line of saleItems) {
          const lineCost = sellingUnitCost(line.costPrice, line.baseUnitsPerConfig);
          if (lineCost <= 0 || line.unitPrice + 0.005 < lineCost) continue;
          const finalUnit = line.quantity > 0 ? round2((line.total * (1 - ratio)) / line.quantity) : line.unitPrice;
          if (isBelowCost(finalUnit, lineCost) && !(opts.allowBelowCostOverride === true && opts.actorRole === 'BUSINESS_OWNER')) {
            throw {
              status: 422,
              code: 'DISCOUNT_BELOW_COST',
              message: `Punguzo la jumla linafanya bei ya bidhaa kuwa chini ya bei ya kununua (TZS ${lineCost}).`,
            };
          }
        }
      }
      const grandTotal = round2(totalAmount - totalDiscount + (data.tax || 0));
      if (grandTotal < 0) {
        throw { status: 422, code: 'VALIDATION_ERROR', message: 'Sale total cannot be negative' };
      }

      let paymentMethod = 'cash';
      const totalPaid = round2(data.payments.reduce((sum, p) => sum + p.amount, 0));

      // Financial rule: paid amount + credit amount must equal the sale total.
      // Underpayment is rejected; only a cash overpayment is allowed (returned as change).
      const shortfall = round2(totalPaid - grandTotal);
      if (shortfall < -0.01) {
        throw {
          status: 422,
          code: 'BUSINESS_RULE_VIOLATION',
          message: `Payment total (${totalPaid}) is less than the sale total (${grandTotal})`,
        };
      }

      const creditPayment = data.payments.find((p) => p.method.toLowerCase() === 'credit');
      if (creditPayment && !data.customerId) {
        throw {
          status: 422,
          code: 'BUSINESS_RULE_VIOLATION',
          message: 'A customer is required for credit sales',
        };
      }

      // Credit-limit enforcement. The customer row is locked so concurrent
      // credit sales cannot both pass the check and exceed the limit.
      if (data.customerId && creditPayment && creditPayment.amount > 0) {
        await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${data.customerId} AND "shopId" = ${shopId} FOR UPDATE`;
        const creditCustomer = await tx.customer.findFirst({
          where: { id: data.customerId, shopId },
          select: { id: true, name: true, creditLimit: true, outstandingBalance: true },
        });
        if (!creditCustomer) {
          throw { status: 422, code: 'VALIDATION_ERROR', message: 'Customer does not belong to this shop' };
        }
        const hasConfiguredLimit = !!creditCustomer.creditLimit && creditCustomer.creditLimit > 0;
        // A configured limit can be overridden by the Owner or an employee
        // holding credit:writeoff. A missing limit is a different case: only
        // the Owner may approve it (or must set the limit first).
        const overrideAllowed =
          opts.creditLimitOverride === true &&
          (opts.actorRole === 'BUSINESS_OWNER' ||
            (hasConfiguredLimit && (opts.actorPermissions ?? []).includes('credit:writeoff')));
        const creditCheck = evaluateCreditLimit({
          creditLimit: creditCustomer.creditLimit,
          outstandingBalance: creditCustomer.outstandingBalance,
          creditAmount: creditPayment.amount,
          overrideAllowed,
        });
        // A missing limit is never overridable: nobody may sell on credit
        // until the Owner sets a limit for this customer.
        if (creditCheck.notConfigured) {
          throw {
            status: 422,
            code: 'CREDIT_LIMIT_NOT_CONFIGURED',
            message: 'This customer has no credit limit set. Ask the Owner to set a limit first.',
          };
        }
        if (creditCheck.exceeds && !creditCheck.allowed) {
          throw {
            status: 422,
            code: 'CREDIT_LIMIT_EXCEEDED',
            message: `Credit limit exceeded. Limit ${creditCheck.limit}, current debt ${creditCustomer.outstandingBalance}, projected ${creditCheck.projected}. Owner approval is required.`,
          };
        }
        if (creditCheck.exceeds && creditCheck.allowed) {
          creditOverride.details = {
            customerId: creditCustomer.id,
            customerName: creditCustomer.name,
            creditLimit: creditCheck.limit,
            previousOutstanding: creditCustomer.outstandingBalance,
            creditAmount: creditPayment.amount,
            projectedOutstanding: creditCheck.projected,
            excess: creditCheck.excess,
          };
        }
      }

      const changeGiven = Math.max(0, shortfall);

      if (data.payments.length === 1) {
        paymentMethod = data.payments[0].method;
      } else if (data.payments.length > 1) {
        paymentMethod = 'split';
      }

      const newSale = await tx.sale.create({
        data: {
          shopId,
          userId,
          customerId: data.customerId || null,
          totalAmount,
          discount: totalDiscount,
          taxAmount: data.tax || 0,
          grandTotal,
          changeGiven,
          paymentMethod,
          paymentDetails: data.payments,
          receiptNumber,
          status: 'COMPLETED',
          notes: data.notes,
          clientId: data.clientId ?? null,
          isOffline: data.isOffline ?? false,
          shiftId: openShift?.id ?? null,
          syncStatus: 'SYNCED',
          items: {
            create: saleItems,
          },
        },
        include: { items: { include: { product: { select: { name: true } } } }, user: { select: { name: true } }, customer: { select: { name: true } } },
      });

      // Update customer credit balance and ledger
      if (data.customerId && creditPayment) {
        const updatedCustomer = await tx.customer.update({
          where: { id: data.customerId },
          data: {
            outstandingBalance: { increment: creditPayment.amount },
            totalCreditGiven: { increment: creditPayment.amount },
          },
        });

        await tx.creditLedgerEntry.create({
          data: {
            customerId: data.customerId,
            type: 'CHARGE',
            amount: creditPayment.amount,
            balanceAfter: updatedCustomer.outstandingBalance,
            referenceId: newSale.id,
            referenceType: 'SALE',
            description: `Credit sale ${receiptNumber}`,
          },
        });
      }

      // Record cash transactions for cash payments (cash management trail)
      for (const payment of data.payments) {
        const method = payment.method.toLowerCase();
        if (method === 'credit' || payment.amount <= 0) continue;
        const shiftId = await resolveShiftId(tx, userId, shopId);
        await tx.cashTransaction.create({
          data: {
            shopId,
            shiftId,
            type: 'SALE',
            method,
            amount: payment.amount,
            reference: receiptNumber,
            userId,
            note: `${method === 'cash' ? 'Cash' : method} sale ${receiptNumber}`,
          },
        });
      }

      await tx.activityLog.create({
        data: {
          userId,
          shopId,
          action: 'SALE_CREATED',
          details: { receiptNumber, grandTotal, items: data.items.length },
          saleId: newSale.id,
        },
      });

      await tx.auditLog.create({
        data: {
          shopId,
          userId,
          action: 'SALE_CREATED',
          entity: 'Sale',
          entityId: newSale.id,
          newValue: {
            receiptNumber,
            grandTotal,
            paymentMethod,
            status: 'COMPLETED',
            items: (newSale.items ?? []).map((i) => ({ name: i.product?.name ?? 'Bidhaa', quantity: i.quantity })),
            customerName: newSale.customer?.name ?? null,
          },
        },
      });

      return newSale;
      });
    } catch (err) {
      // Concurrent replay of the same offline sale: return the original.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && data.clientId) {
        const existing = await prisma.sale.findFirst({ where: { clientId: data.clientId, shopId }, include: { items: { include: { product: { select: { name: true } } } }, user: { select: { name: true } } } });
        if (existing) return existing;
      }
      throw err;
    }

    if (belowCostSales.length > 0) {
      await auditService.logDetailed({
        shopId,
        userId,
        action: 'SALE_BELOW_COST_OVERRIDE',
        entity: 'Sale',
        entityId: sale.id,
        newValue: {
          receiptNumber: sale.receiptNumber,
          items: belowCostSales,
          approvedBy: userId,
        },
      });
    }

    if (priceOverrides.length > 0) {
      await auditService.logDetailed({
        shopId,
        userId,
        action: 'SALE_PRICE_OVERRIDE',
        entity: 'Sale',
        entityId: sale.id,
        newValue: {
          receiptNumber: sale.receiptNumber,
          items: priceOverrides,
          approvedBy: userId,
        },
      });
    }

    if (discountOverrides.length > 0) {
      await auditService.logDetailed({
        shopId,
        userId,
        action: 'SALE_DISCOUNT_OVERRIDE',
        entity: 'Sale',
        entityId: sale.id,
        newValue: {
          receiptNumber: sale.receiptNumber,
          discount: sale.discount,
          overrides: discountOverrides,
          approvedBy: userId,
        },
      });
    }

    const overrideDetails = creditOverride.details;
    if (overrideDetails) {
      await auditService.logDetailed({
        shopId,
        userId,
        action: 'CREDIT_LIMIT_OVERRIDE',
        entity: 'Sale',
        entityId: sale.id,
        newValue: {
          customerId: overrideDetails.customerId,
          customerName: overrideDetails.customerName,
          creditLimit: overrideDetails.creditLimit,
          previousOutstanding: overrideDetails.previousOutstanding,
          creditAmount: overrideDetails.creditAmount,
          projectedOutstanding: overrideDetails.projectedOutstanding,
          excess: overrideDetails.excess,
          receiptNumber: sale.receiptNumber,
          approvedBy: userId,
          approvedByName: opts.actorName ?? null,
          approvedAt: new Date().toISOString(),
        },
      });
    }

    if (!opts.skipApprovalRevalidation) {
      await approvalService.revalidatePendingCreditSales(shopId);
    }

    await this.notifyLowStock(shopId, data.items.map((item) => item.productId)).catch(() => {});

    return sale;
  }

  private async notifyLowStock(shopId: string, productIds: string[]) {
    if (productIds.length === 0) return;
    const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { ownerId: true } });
    if (!shop?.ownerId) return;
    const products = await prisma.product.findMany({
      where: { shopId, id: { in: productIds }, isActive: true, isService: false },
      select: { id: true, name: true, stockQuantity: true, reorderLevel: true, unit: true },
    });
    for (const product of products) {
      if (Number(product.stockQuantity) > Number(product.reorderLevel)) continue;
      const existing = await prisma.notification.findFirst({
        where: {
          shopId,
          userId: shop.ownerId,
          type: 'LOW_STOCK',
          createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
          data: { path: ['productId'], equals: product.id },
        },
      });
      if (existing) continue;
      await prisma.notification.create({
        data: {
          userId: shop.ownerId,
          shopId,
          type: 'LOW_STOCK',
          title: 'Bidhaa imefikia kiwango cha kuagiza',
          body: `${product.name} imebaki ${product.stockQuantity} ${product.unit || ''}. Kiwango cha kuagiza: ${product.reorderLevel}.`,
          data: { type: 'LOW_STOCK', productId: product.id, stock: product.stockQuantity, reorderLevel: product.reorderLevel },
        },
      });
    }
  }

  async suspendSale(
    shopId: string,
    userId: string,
    data: {
      customerId?: string;
      items: Array<{ productId: string; quantity: number; unit?: string; unitPrice?: number; baseUnits?: number; unitConfigId?: string; unitName?: string; baseUnitsPerConfig?: number; discount?: number }>;
      discount?: number;
      payments: Array<{ method: string; amount: number }>;
      notes?: string;
    }
  ) {
    if (data.customerId) {
      const customer = await prisma.customer.findFirst({
        where: { id: data.customerId, shopId },
        select: { id: true },
      });
      if (!customer) {
        throw { status: 422, code: 'VALIDATION_ERROR', message: 'Customer does not belong to this shop' };
      }
    }

    let totalAmount = 0;
    const saleItems: Array<{
      productId: string;
      quantity: number;
      unitPrice: number;
      discount: number;
      total: number;
      unit?: string;
      unitConfigId?: string | null;
      unitName?: string | null;
      baseUnitsPerConfig: number;
    }> = [];

    for (const item of data.items) {
      const product = await prisma.product.findFirst({
        where: { id: item.productId, shopId },
      });
      let unitPrice = item.unitPrice ?? product?.sellingPrice ?? 0;
      if (product?.minPrice != null && unitPrice < product.minPrice) unitPrice = product.minPrice;
      if (product?.maxPrice != null && unitPrice > product.maxPrice) unitPrice = product.maxPrice;
      const itemDiscount = item.discount || 0;
      const itemTotal = item.quantity * unitPrice - itemDiscount;
      totalAmount += itemTotal;
      saleItems.push({
        productId: item.productId,
        quantity: item.quantity,
        unitPrice,
        discount: itemDiscount,
        total: itemTotal,
        unit: item.unitName || item.unit || product?.unit || 'piece',
        unitConfigId: item.unitConfigId ?? null,
        unitName: item.unitName || item.unit || product?.unit || 'piece',
        baseUnitsPerConfig: item.baseUnitsPerConfig ?? item.baseUnits ?? 1,
      });
    }

    const grandTotal = totalAmount - (data.discount || 0);

    return prisma.sale.create({
      data: {
        shopId,
        userId,
        customerId: data.customerId || null,
        totalAmount,
        discount: data.discount || 0,
        grandTotal,
        status: 'SUSPENDED',
        paymentDetails: data.payments,
        notes: data.notes,
        items: { create: saleItems },
      },
      include: { items: true },
    });
  }

  async markSuspended(saleId: string, shopId: string, userId: string) {
    const sale = await prisma.sale.findFirst({
      where: { id: saleId, shopId },
    });

    if (!sale) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Sale not found' };
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.sale.update({
        where: { id: saleId },
        data: { status: 'SUSPENDED' },
      });

      await tx.activityLog.create({
        data: {
          userId,
          shopId,
          action: 'SALE_SUSPENDED',
          details: { saleId },
          saleId,
        },
      });

      return updated;
    });
  }

  async resumeSale(saleId: string, shopId: string) {
    const sale = await prisma.sale.findFirst({
      where: { id: saleId, shopId, status: 'SUSPENDED' },
      include: { items: { include: { product: true } } },
    });

    if (!sale) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Suspended sale not found' };
    }

    return sale;
  }

  async completeSuspendedSale(
    saleId: string,
    shopId: string,
    userId: string,
    payments: Array<{ method: string; amount: number }>
  ) {
    const sale = await prisma.sale.findFirst({
      where: { id: saleId, shopId, status: 'SUSPENDED' },
      include: { items: true },
    });

    if (!sale) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Suspended sale not found' };
    }

    return prisma.$transaction(async (tx) => {
      for (const item of sale.items) {
        const baseUnits = item.quantity * (item.baseUnitsPerConfig || 1);
        const decremented = await tx.product.updateMany({
          where: { id: item.productId, shopId, stockQuantity: { gte: baseUnits } },
          data: {
            stockQuantity: { decrement: baseUnits },
            baseUnitStock: { decrement: baseUnits },
          },
        });
        if (decremented.count === 0) {
          throw {
            status: 422,
            code: 'BUSINESS_RULE_VIOLATION',
            message: `Insufficient stock for product ${item.productId}`,
          };
        }
      }

      const updatedSale = await tx.sale.update({
        where: { id: saleId },
        data: {
          status: 'COMPLETED',
          paymentMethod: payments.length === 1 ? payments[0].method : 'split',
          paymentDetails: payments,
          receiptNumber: generateReceiptNumber(),
          userId,
          saleDate: new Date(),
        },
      });

      return updatedSale;
    });
  }

  async listSales(shopId: string, filters: {
    page?: number;
    limit?: number;
    status?: string;
    from?: string;
    to?: string;
    customerId?: string;
    userId?: string;
  }) {
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(filters.limit) || 50));
    const skip = (page - 1) * limit;

    const where: Prisma.SaleWhereInput = { shopId };
    if (filters.status) {
      where.status = filters.status as Prisma.SaleWhereInput['status'];
    }
    if (filters.customerId) {
      where.customerId = filters.customerId;
    }
    if (filters.userId) {
      where.userId = filters.userId;
    }
    if (filters.from || filters.to) {
      const saleDate: Prisma.DateTimeFilter = {};
      if (filters.from) saleDate.gte = new Date(filters.from);
      if (filters.to) saleDate.lte = new Date(filters.to);
      where.saleDate = saleDate;
    }

    const [sales, total] = await Promise.all([
      prisma.sale.findMany({
        where,
        include: {
          items: { include: { product: { select: { name: true } } } },
          user: { select: { name: true } },
          customer: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.sale.count({ where }),
    ]);

    const now = new Date();
    const withEligibility = sales.map((sale) => ({
      ...sale,
      canVoid: sale.status === 'COMPLETED' && isSameBusinessDay(sale.saleDate, now),
    }));

    return { sales: withEligibility, total, page, limit };
  }

  async getSale(saleId: string) {
    const sale = await prisma.sale.findUnique({
      where: { id: saleId },
      include: {
        items: { include: { product: true } },
        user: { select: { id: true, name: true, phone: true } },
        customer: { select: { id: true, name: true, phone: true } },
      },
    });

    if (!sale) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Sale not found' };
    }
    return sale;
  }

  async refundSale(
    saleId: string,
    shopId: string,
    userId: string,
    data: { reason?: string; items?: Array<{ productId: string; quantity: number }>; status?: string; notes?: string }
  ) {
    const sale = await prisma.sale.findFirst({
      where: { id: saleId, shopId, status: 'COMPLETED' },
      include: { items: { include: { product: true } }, customer: { select: { name: true } } },
    });

    if (!sale) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Completed sale not found' };
    }

    if (!data.reason || !data.reason.trim()) {
      throw { status: 422, code: 'VALIDATION_ERROR', message: 'A refund reason is required' };
    }

    const status = data.status === 'PENDING' ? 'PENDING' : 'COMPLETED';

    const refund = await prisma.$transaction(async (tx) => {
      // Lock the sale row for the rest of this transaction so refunds and voids
      // on the same sale run one at a time, and confirm it is still COMPLETED.
      await this.claimCompletedSale(tx, saleId, shopId);

      // Quantities already refunded or awaiting approval cannot be refunded again.
      const alreadyRefunded = await this.refundedQuantities(tx, saleId, ['PENDING', 'APPROVED', 'COMPLETED']);

      // Determine the items and quantities to refund (defaults to everything
      // still refundable).
      const refundLines: Array<{
        productId: string;
        name: string;
        quantity: number;
        baseUnits: number;
        unitPrice: number;
        total: number;
        unit: string;
      }> = [];

      for (const item of sale.items) {
        const remaining = item.quantity - (alreadyRefunded.get(item.productId) || 0);
        const requested = data.items?.find((ri) => ri.productId === item.productId);
        const qty = requested ? requested.quantity : Math.max(remaining, 0);
        if (!qty || qty <= 0) continue;
        if (qty > remaining) {
          throw {
            status: 422,
            code: 'BUSINESS_RULE_VIOLATION',
            message: remaining <= 0
              ? `"${item.product.name}" has already been fully refunded on this sale`
              : `Refund quantity for "${item.product.name}" exceeds the quantity still refundable (${remaining})`,
          };
        }
        refundLines.push({
          productId: item.productId,
          name: item.product.name,
          quantity: qty,
          baseUnits: qty * (item.baseUnitsPerConfig || 1),
          unitPrice: item.unitPrice,
          total: round2(qty * item.unitPrice),
          unit: item.unit || item.product.unit,
        });
      }

      if (refundLines.length === 0) {
        throw { status: 422, code: 'VALIDATION_ERROR', message: 'No items left to refund on this sale' };
      }

      const refundAmount = round2(refundLines.reduce((sum, l) => sum + l.total, 0));
      const priorRefunded = await this.completedRefundTotal(tx, saleId);
      const refundNumber = generateReceiptNumber().replace('INV', 'RFD');

      const created = await tx.refund.create({
        data: {
          shopId,
          saleId,
          userId,
          customerId: sale.customerId,
          refundNumber,
          items: refundLines,
          amount: refundAmount,
          reason: data.reason,
          notes: data.notes,
          status,
          approvedBy: status === 'COMPLETED' ? userId : null,
          approvedAt: status === 'COMPLETED' ? new Date() : null,
        },
      });

      if (status === 'COMPLETED') {
        await this.applyRefundEffects(tx, shopId, sale, refundLines, refundAmount, userId, data.reason as string, refundNumber, 'REFUND', priorRefunded);

        if (await this.isFullyRefunded(tx, saleId, sale.items)) {
          await tx.sale.update({
            where: { id: saleId },
            data: { status: 'REFUNDED', refundReason: data.reason, refundedAt: new Date() },
          });
        }
      }

      await tx.activityLog.create({
        data: {
          userId,
          shopId,
          action: status === 'COMPLETED' ? 'REFUND_CREATED' : 'REFUND_REQUESTED',
          details: { saleId, refundId: created.id, reason: data.reason, amount: refundAmount, items: refundLines.length },
          saleId,
        },
      });

      await tx.auditLog.create({
        data: {
          shopId,
          userId,
          action: status === 'COMPLETED' ? 'REFUND_CREATED' : 'REFUND_REQUESTED',
          entity: 'Refund',
          entityId: created.id,
          newValue: {
            saleId,
            refundNumber,
            amount: refundAmount,
            reason: data.reason,
            items: refundLines.length,
            receiptNumber: sale.receiptNumber,
            customerName: sale.customer?.name ?? null,
          },
        },
      });

      return created;
    });

    return refund;
  }

  /**
   * Marks the sale as "being changed" and locks its row until the transaction
   * ends. Concurrent refunds/voids/approvals on the same sale therefore run one
   * after another, and each re-checks that the sale is still COMPLETED.
   */
  private async claimCompletedSale(tx: Prisma.TransactionClient, saleId: string, shopId: string) {
    const claimed = await tx.sale.updateMany({
      where: { id: saleId, shopId, status: 'COMPLETED' },
      data: { updatedAt: new Date() },
    });
    if (claimed.count === 0) {
      throw { status: 409, code: 'CONFLICT', message: 'This sale is no longer completed. Refresh and try again.' };
    }
  }

  /** Sum of refunded quantities per product for a sale, for the given refund statuses. */
  private async refundedQuantities(
    tx: Prisma.TransactionClient,
    saleId: string,
    statuses: Array<'PENDING' | 'APPROVED' | 'COMPLETED'>,
    excludeRefundId?: string
  ): Promise<Map<string, number>> {
    const refunds = await tx.refund.findMany({
      where: { saleId, status: { in: statuses }, ...(excludeRefundId ? { id: { not: excludeRefundId } } : {}) },
      select: { items: true },
    });
    const totals = new Map<string, number>();
    for (const r of refunds || []) {
      for (const line of (r.items as Array<{ productId?: string; quantity?: number }>) || []) {
        if (!line?.productId) continue;
        totals.set(line.productId, (totals.get(line.productId) || 0) + Number(line.quantity || 0));
      }
    }
    return totals;
  }

  /** Money already returned on a sale by completed refunds. */
  private async completedRefundTotal(tx: Prisma.TransactionClient, saleId: string, excludeRefundId?: string): Promise<number> {
    const agg = await tx.refund.aggregate({
      where: { saleId, status: 'COMPLETED', ...(excludeRefundId ? { id: { not: excludeRefundId } } : {}) },
      _sum: { amount: true },
    });
    return round2(Number(agg?._sum?.amount || 0));
  }

  /** True when completed refunds now cover every item of the sale. */
  private async isFullyRefunded(
    tx: Prisma.TransactionClient,
    saleId: string,
    items: Array<{ productId: string; quantity: number }>
  ): Promise<boolean> {
    const done = await this.refundedQuantities(tx, saleId, ['COMPLETED']);
    return items.every((i) => (done.get(i.productId) || 0) >= i.quantity);
  }

  /**
   * Applies the operational and financial effects of a completed refund or void:
   * restores inventory, reverses customer credit, and records the cash movement.
   *
   * `priorRefunded` is the money already returned on this sale by earlier
   * completed refunds. Refunds draw on the credit portion first, then on the
   * other payment methods in order, so successive partial refunds never
   * reverse more credit or cash than the customer actually paid that way.
   */
  private async applyRefundEffects(
    tx: Prisma.TransactionClient,
    shopId: string,
    sale: { id: string; customerId: string | null; receiptNumber: string | null; paymentDetails: unknown; grandTotal: number },
    lines: Array<{ productId: string; quantity: number; baseUnits?: number; total: number }>,
    refundAmount: number,
    userId: string,
    reason: string,
    reference: string,
    type: 'REFUND' | 'VOID',
    priorRefunded = 0
  ) {
    for (const line of lines) {
      const product = await tx.product.findUnique({ where: { id: line.productId } });
      if (!product) continue;
      const baseUnits = line.baseUnits ?? line.quantity;

      // Atomic increments keep stock and base-unit stock in sync even when a
      // sale and refund for the same product happen concurrently.
      const updatedProduct = await tx.product.update({
        where: { id: line.productId },
        data: {
          stockQuantity: { increment: baseUnits },
          baseUnitStock: { increment: baseUnits },
        },
      });
      const newStock = updatedProduct.stockQuantity;

      await tx.stockAdjustment.create({
        data: {
          productId: line.productId,
          quantityChange: baseUnits,
          reason: `${type}: ${reason}`,
          source: 'SALE',
          performedBy: userId,
          shopId: product.shopId,
        },
      });
      await tx.stockMovement.create({
        data: {
          shopId: product.shopId,
          productId: line.productId,
          type: type === 'VOID' ? 'REVERSAL' : 'REFUND',
          quantity: baseUnits,
          balanceAfter: newStock,
          reference,
          userId,
          reason: `${type}: ${reason}`,
        },
      });
    }

    // Reverse customer credit if the original sale included a credit payment.
    const payments = (sale.paymentDetails as Array<{ method: string; amount: number }>) || [];
    const creditPaid = payments.find((p) => p.method && p.method.toLowerCase() === 'credit');
    const creditTotal = creditPaid && creditPaid.amount > 0 ? round2(creditPaid.amount) : 0;
    const creditAlreadyReversed = Math.min(creditTotal, priorRefunded);
    let creditReversed = 0;
    if (sale.customerId && creditTotal > 0) {
      const creditToReverse = round2(Math.min(creditTotal - creditAlreadyReversed, refundAmount));
      creditReversed = Math.max(creditToReverse, 0);
      if (creditToReverse > 0) {
        const customer = await tx.customer.update({
          where: { id: sale.customerId },
          data: {
            outstandingBalance: { decrement: creditToReverse },
            totalCreditGiven: { decrement: creditToReverse },
          },
        });
        await tx.creditLedgerEntry.create({
          data: {
            customerId: sale.customerId,
            type: 'ADJUSTMENT',
            amount: creditToReverse,
            balanceAfter: customer.outstandingBalance,
            referenceId: sale.id,
            referenceType: 'SALE',
            description: `${type} ${reference}`,
          },
        });
      }
    }

    // Reverse the non-credit portions using their original payment methods,
    // skipping whatever earlier refunds already took from them.
    let remaining = round2(refundAmount - creditReversed);
    let alreadyTaken = round2(Math.max(priorRefunded - creditTotal, 0));
    for (const payment of payments) {
      if (remaining <= 0) break;
      const method = (payment.method || '').toLowerCase();
      if (!method || method === 'credit' || payment.amount <= 0) continue;
      const skip = Math.min(round2(payment.amount), alreadyTaken);
      alreadyTaken = round2(alreadyTaken - skip);
      const available = round2(payment.amount - skip);
      const part = Math.min(available, remaining);
      if (part <= 0) continue;
      const shiftId = await resolveShiftId(tx, userId, shopId);
      await tx.cashTransaction.create({
        data: {
          shopId,
          shiftId,
          type: type === 'VOID' ? 'ADJUSTMENT' : 'REFUND',
          method,
          amount: -part,
          reference,
          userId,
          note: `${type} ${reference}`,
        },
      });
      remaining = round2(remaining - part);
    }
  }

  async voidSale(saleId: string, shopId: string, userId: string, data: { reason?: string }) {
    const sale = await prisma.sale.findFirst({
      where: { id: saleId, shopId, status: 'COMPLETED' },
      include: { items: { include: { product: true } }, customer: { select: { name: true } } },
    });

    if (!sale) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Completed sale not found' };
    }

    if (!isSameBusinessDay(sale.saleDate, new Date())) {
      throw {
        status: 422,
        code: 'VOID_WINDOW_CLOSED',
        message: 'Mauzo ya siku zilizopita hayawezi kughairiwa. Tumia Bidhaa Zilizorudishwa na Pesa Kurudishwa.',
      };
    }

    const reason = data.reason && data.reason.trim() ? data.reason.trim() : 'Transaction voided';
    const voidLines = sale.items.map((item) => ({
      productId: item.productId,
      name: item.product.name,
      quantity: item.quantity,
      baseUnits: item.quantity * (item.baseUnitsPerConfig || 1),
      total: item.total,
      unit: item.unit || item.product.unit,
    }));

    const updated = await prisma.$transaction(async (tx) => {
      // Flip COMPLETED -> VOIDED atomically. A second (double-tapped or retried)
      // void finds nothing to update and stops before reversing anything again.
      const claimed = await tx.sale.updateMany({
        where: { id: saleId, shopId, status: 'COMPLETED' },
        data: {
          status: 'VOIDED',
          refundReason: reason,
          refundedAt: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw { status: 409, code: 'CONFLICT', message: 'This sale has already been voided or refunded.' };
      }

      // A void reverses the whole sale, so it cannot follow a partial refund
      // (the refunded part would be returned twice).
      const activeRefunds = await tx.refund.count({
        where: { saleId, status: { in: ['PENDING', 'APPROVED', 'COMPLETED'] } },
      });
      if (activeRefunds > 0) {
        throw {
          status: 422,
          code: 'BUSINESS_RULE_VIOLATION',
          message: 'Mauzo haya tayari yana marejesho. Tumia Bidhaa Zilizorudishwa na Pesa Kurudishwa kwa bidhaa zilizobaki.',
        };
      }

      await this.applyRefundEffects(tx, shopId, sale, voidLines, sale.grandTotal, userId, reason, sale.receiptNumber || sale.id, 'VOID');

      const updatedSale = await tx.sale.findUnique({ where: { id: saleId } });

      await tx.activityLog.create({
        data: {
          userId,
          shopId,
          action: 'SALE_VOIDED',
          details: { saleId, reason },
          saleId,
        },
      });

      await tx.auditLog.create({
        data: {
          shopId,
          userId,
          action: 'SALE_VOIDED',
          entity: 'Sale',
          entityId: saleId,
          oldValue: { status: sale.status },
          newValue: {
            status: 'VOIDED',
            reason,
            receiptNumber: sale.receiptNumber,
            amount: sale.grandTotal,
            customerName: sale.customer?.name ?? null,
          },
        },
      });

      return updatedSale;
    });

    return updated;
  }

  async listRefunds(shopId: string, filters: { page?: number; limit?: number; status?: string; from?: string; to?: string }) {
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(filters.limit) || 50));
    const skip = (page - 1) * limit;

    const where: Prisma.RefundWhereInput = { shopId };
    if (filters.status) where.status = filters.status as Prisma.RefundWhereInput['status'];
    if (filters.from || filters.to) {
      const createdAt: Prisma.DateTimeFilter = {};
      if (filters.from) createdAt.gte = new Date(filters.from);
      if (filters.to) createdAt.lte = new Date(filters.to);
      where.createdAt = createdAt;
    }

    const [refunds, total] = await Promise.all([
      prisma.refund.findMany({
        where,
        include: {
          sale: { select: { receiptNumber: true, grandTotal: true } },
          customer: { select: { id: true, name: true } },
          user: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.refund.count({ where }),
    ]);

    return { refunds, total, page, limit };
  }

  async getRefund(refundId: string) {
    const refund = await prisma.refund.findUnique({
      where: { id: refundId },
      include: {
        sale: { select: { id: true, receiptNumber: true, grandTotal: true } },
        customer: { select: { id: true, name: true, phone: true } },
        user: { select: { id: true, name: true } },
      },
    });
    if (!refund) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Refund not found' };
    }
    return refund;
  }

  async setRefundStatus(refundId: string, shopId: string, userId: string, status: 'APPROVED' | 'REJECTED' | 'COMPLETED', note?: string) {
    const refund = await prisma.refund.findFirst({
      where: { id: refundId, shopId },
      include: { sale: { include: { items: true } }, customer: { select: { name: true } } },
    });
    if (!refund) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Refund not found' };
    }
    if (refund.status !== 'PENDING') {
      throw { status: 422, code: 'BUSINESS_RULE_VIOLATION', message: `Cannot change a refund that is already ${refund.status}` };
    }

    const alreadyDecided = {
      status: 422,
      code: 'BUSINESS_RULE_VIOLATION',
      message: 'This refund has already been decided. Refresh and try again.',
    };

    if (status === 'REJECTED') {
      const updated = await prisma.$transaction(async (tx) => {
        // Only a still-PENDING refund can be rejected (guards double clicks).
        const claimed = await tx.refund.updateMany({
          where: { id: refundId, shopId, status: 'PENDING' },
          data: { status: 'REJECTED', approvedBy: userId, notes: note || refund.notes },
        });
        if (claimed.count === 0) throw alreadyDecided;
        const res = await tx.refund.findUnique({ where: { id: refundId } });
        await tx.auditLog.create({
          data: { shopId, userId, action: 'REFUND_REJECTED', entity: 'Refund', entityId: refundId, oldValue: { status: 'PENDING' }, newValue: { status: 'REJECTED', refundNumber: refund.refundNumber, amount: refund.amount, customerName: refund.customer?.name ?? null, receiptNumber: refund.sale?.receiptNumber ?? null } },
        });
        return res;
      });
      return updated;
    }

    // APPROVED (COMPLETED) — apply the financial/stock effects now.
    const lines = (refund.items as Array<{ productId: string; quantity: number; total: number }>) || [];
    const updated = await prisma.$transaction(async (tx) => {
      // Lock the sale (it must still be COMPLETED, e.g. not voided meanwhile),
      // then flip PENDING -> COMPLETED atomically so a second approval stops here.
      await this.claimCompletedSale(tx, refund.saleId, shopId);
      const claimed = await tx.refund.updateMany({
        where: { id: refundId, shopId, status: 'PENDING' },
        data: { status: 'COMPLETED', approvedBy: userId, approvedAt: new Date(), notes: note || refund.notes },
      });
      if (claimed.count === 0) throw alreadyDecided;

      // Never let completed refunds exceed what was sold (protects older data
      // created before pending refunds reserved their quantities).
      const done = await this.refundedQuantities(tx, refund.saleId, ['COMPLETED']);
      for (const item of refund.sale.items) {
        if ((done.get(item.productId) || 0) > item.quantity) {
          throw {
            status: 422,
            code: 'BUSINESS_RULE_VIOLATION',
            message: 'Approving this refund would return more items than were sold on this sale.',
          };
        }
      }

      const priorRefunded = await this.completedRefundTotal(tx, refund.saleId, refundId);
      await this.applyRefundEffects(tx, shopId, refund.sale, lines, refund.amount, userId, refund.reason || 'Approved refund', refund.refundNumber || refund.id, 'REFUND', priorRefunded);

      if (await this.isFullyRefunded(tx, refund.saleId, refund.sale.items)) {
        await tx.sale.update({
          where: { id: refund.saleId },
          data: { status: 'REFUNDED', refundReason: refund.reason, refundedAt: new Date() },
        });
      }

      const res = await tx.refund.findUnique({ where: { id: refundId } });

      await tx.auditLog.create({
        data: { shopId, userId, action: 'REFUND_APPROVED', entity: 'Refund', entityId: refundId, oldValue: { status: 'PENDING' }, newValue: { status: 'COMPLETED', refundNumber: refund.refundNumber, amount: refund.amount, customerName: refund.customer?.name ?? null, receiptNumber: refund.sale?.receiptNumber ?? null } },
      });

      return res;
    });

    return updated;
  }

  async getReceipt(receiptNumber: string) {
    const sale = await prisma.sale.findFirst({
      where: { receiptNumber },
      include: {
        items: { include: { product: true } },
        shop: { select: { name: true, address: true, receiptHeader: true, receiptFooter: true } },
        user: { select: { name: true } },
      },
    });

    if (!sale) {
      throw { status: 404, code: 'NOT_FOUND', message: 'Receipt not found' };
    }
    return sale;
  }
}

export const saleService = new SaleService();
