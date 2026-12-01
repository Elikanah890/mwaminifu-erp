/**
 * Real-database verification for the supplier-return workflow.
 *
 * Runs against the DATABASE_URL in backend/.env (local/dev database only) and
 * cleans up every record it creates. Usage:
 *
 *   cd backend && npx tsx scripts/verify-supplier-returns.ts
 */
import 'dotenv/config';
import prisma from '../src/config/database';
import { supplierReturnService } from '../src/services/supplier-return.service';

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
let userId = '';
let shopId = '';
let supplierId = '';
let productId = '';

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
  console.log(`PASS  ${message}`);
}

async function cleanup() {
  try {
    if (shopId) {
      await prisma.stockMovement.deleteMany({ where: { shopId } });
      await prisma.supplierReturn.deleteMany({ where: { shopId } });
      await prisma.auditLog.deleteMany({ where: { shopId } });
      await prisma.activityLog.deleteMany({ where: { shopId } });
      await prisma.cashTransaction.deleteMany({ where: { shopId } });
      await prisma.purchase.deleteMany({ where: { shopId } });
      await prisma.product.deleteMany({ where: { shopId } });
      await prisma.supplier.deleteMany({ where: { shopId } });
      await prisma.shop.deleteMany({ where: { id: shopId } });
    }
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
  } catch (error) {
    console.error('cleanup warning:', error);
  }
}

async function main() {
  const user = await prisma.user.create({
    data: {
      email: `return-verify-${suffix}@example.test`,
      username: `returnverify${suffix}`.slice(0, 30),
      passwordHash: 'x',
      name: 'Supplier Return Verification',
      role: 'BUSINESS_OWNER',
    },
  });
  userId = user.id;

  const shop = await prisma.shop.create({
    data: { ownerId: userId, name: `Return Verify Shop ${suffix}` },
  });
  shopId = shop.id;

  const supplier = await prisma.supplier.create({
    data: { shopId, name: `Supplier ${suffix}` },
  });
  supplierId = supplier.id;

  const product = await prisma.product.create({
    data: {
      shopId,
      name: `Return Verify Product ${suffix}`,
      costPrice: 1_000,
      sellingPrice: 1_500,
      stockQuantity: 10,
      baseUnitStock: 10,
    },
  });
  productId = product.id;

  const items = [
    { productId, quantity: 10, unitCost: 1_000, baseUnits: 1, receivedQuantity: 10, returnedQuantity: 0 },
  ];
  const purchase = await prisma.purchase.create({
    data: {
      shopId,
      supplierId,
      invoiceNo: `VERIFY-${suffix}`,
      items,
      subtotal: 10_000,
      total: 10_000,
      amountPaid: 0,
      status: 'RECEIVED',
      paymentStatus: 'UNPAID',
      receivedAt: new Date(),
    },
  });

  // --- partial return on an unpaid purchase ---
  const partial = await supplierReturnService.createReturn(purchase.id, shopId, userId, {
    reason: 'Damaged items',
    items: [{ productId, quantity: 4 }],
  });
  assert(Number(partial.totalValue) === 4_000, 'partial return value = 4,000');
  assert(partial.remainingPayable === 6_000, 'unpaid purchase remaining payable = 6,000');
  assert(partial.creditAmount === 0, 'no supplier credit on an unpaid purchase');

  const afterPartial = await prisma.purchase.findUnique({ where: { id: purchase.id } });
  assert(Number(afterPartial?.returnedValue) === 4_000, 'purchase.returnedValue = 4,000');

  const stockAfterPartial = await prisma.product.findUnique({ where: { id: productId } });
  assert(Number(stockAfterPartial?.stockQuantity) === 6, 'stock decremented 10 -> 6');

  const movements = await prisma.stockMovement.count({
    where: { shopId, productId, type: 'PURCHASE_RETURN' },
  });
  assert(movements === 1, 'one auditable PURCHASE_RETURN stock movement written');

  const payableList = await prisma.purchase.findMany({
    where: { shopId, status: { not: 'CANCELLED' }, paymentStatus: { in: ['UNPAID', 'PARTIAL'] } },
    select: { id: true, total: true, amountPaid: true, returnedValue: true },
  });
  const activeBalance = payableList
    .filter((p) => p.id === purchase.id)
    .reduce((sum, p) => sum + Math.max(0, p.total - p.amountPaid - (p.returnedValue || 0)), 0);
  assert(activeBalance === 6_000, 'payables reflect returned value (6,000)');

  // --- over-return is rejected ---
  let overReturnBlocked = false;
  try {
    await supplierReturnService.createReturn(purchase.id, shopId, userId, {
      reason: 'Over return',
      items: [{ productId, quantity: 7 }],
    });
  } catch {
    overReturnBlocked = true;
  }
  assert(overReturnBlocked, 'returning more than the remaining received quantity is blocked');

  // --- full return settles the payable ---
  const full = await supplierReturnService.createReturn(purchase.id, shopId, userId, {
    reason: 'Return the rest',
    items: [{ productId, quantity: 6 }],
  });
  assert(full.remainingPayable === 0, 'full return settles remaining payable');
  const stockAfterFull = await prisma.product.findUnique({ where: { id: productId } });
  assert(Number(stockAfterFull?.stockQuantity) === 0, 'stock back to zero after full return');

  // --- paid purchase produces a supplier credit, then settles ---
  await prisma.product.update({ where: { id: productId }, data: { stockQuantity: 5, baseUnitStock: 5 } });
  const paidPurchase = await prisma.purchase.create({
    data: {
      shopId,
      supplierId,
      invoiceNo: `VERIFY-PAID-${suffix}`,
      items: [{ productId, quantity: 5, unitCost: 1_000, baseUnits: 1, receivedQuantity: 5, returnedQuantity: 0 }],
      subtotal: 5_000,
      total: 5_000,
      amountPaid: 5_000,
      status: 'RECEIVED',
      paymentStatus: 'PAID',
      receivedAt: new Date(),
    },
  });
  const creditReturn = await supplierReturnService.createReturn(paidPurchase.id, shopId, userId, {
    reason: 'Paid purchase return',
    items: [{ productId, quantity: 2 }],
  });
  assert(creditReturn.creditAmount === 2_000, 'fully paid return records a 2,000 supplier credit');
  assert(creditReturn.refundStatus === 'PENDING', 'supplier credit starts as PENDING');

  const settled = await supplierReturnService.settleCredit(creditReturn.id, userId, 'Refund received');
  assert(settled.refundStatus === 'SETTLED', 'supplier credit can be settled');
  assert(Boolean(settled.settledAt), 'settlement timestamp recorded');

  // --- concurrent returns cannot exceed the remainder ---
  await prisma.product.update({ where: { id: productId }, data: { stockQuantity: 5, baseUnitStock: 5 } });
  const concurrentPurchase = await prisma.purchase.create({
    data: {
      shopId,
      supplierId,
      invoiceNo: `VERIFY-CONC-${suffix}`,
      items: [{ productId, quantity: 5, unitCost: 1_000, baseUnits: 1, receivedQuantity: 5, returnedQuantity: 0 }],
      subtotal: 5_000,
      total: 5_000,
      amountPaid: 0,
      status: 'RECEIVED',
      paymentStatus: 'UNPAID',
      receivedAt: new Date(),
    },
  });
  const attempts = await Promise.allSettled([
    supplierReturnService.createReturn(concurrentPurchase.id, shopId, userId, { reason: 'Concurrent A', items: [{ productId, quantity: 4 }] }),
    supplierReturnService.createReturn(concurrentPurchase.id, shopId, userId, { reason: 'Concurrent B', items: [{ productId, quantity: 4 }] }),
  ]);
  const fulfilled = attempts.filter((a) => a.status === 'fulfilled').length;
  assert(fulfilled === 1, 'only one of two concurrent over-return attempts succeeds');

  console.log('\nALL SUPPLIER-RETURN DB CHECKS PASSED');
}

main()
  .catch((error) => {
    console.error('\nDB VERIFICATION FAILED:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await cleanup();
    await prisma.$disconnect();
  });
