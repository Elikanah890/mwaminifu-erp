/**
 * Purchase lifecycle rules shared by the service, reports and tests.
 *
 * A cancelled purchase is never an active financial obligation:
 *   - outstanding balance is always 0
 *   - it is excluded from payables / valuation queries
 * while its records (items, payments, audit trail) are preserved.
 */

export const CANCELLED_PURCHASE_STATUS = 'CANCELLED';
export const RECEIVED_PURCHASE_STATUSES = ['RECEIVED', 'PARTIALLY_RECEIVED'];

export interface PurchaseRulesInput {
  status: string;
  paymentStatus?: string | null;
  amountPaid?: number | null;
  returnedValue?: number | null;
  total?: number | null;
}

/** Returns a user-facing reason when cancellation is not allowed, else null. */
export function cancellationBlockReason(purchase: PurchaseRulesInput): string | null {
  if (purchase.status === CANCELLED_PURCHASE_STATUS) {
    return 'This purchase is already cancelled.';
  }
  if (RECEIVED_PURCHASE_STATUSES.includes(purchase.status)) {
    return 'This purchase cannot be cancelled because stock has already been received. Use a supplier return or a stock adjustment instead.';
  }
  if (
    (purchase.amountPaid ?? 0) > 0 ||
    purchase.paymentStatus === 'PARTIAL' ||
    purchase.paymentStatus === 'PAID'
  ) {
    return 'This purchase cannot be cancelled because a payment has already been recorded. Reconcile or reverse the payment first.';
  }
  return null;
}

export function isPurchaseCancellable(purchase: PurchaseRulesInput): boolean {
  return cancellationBlockReason(purchase) === null;
}

/** Outstanding balance for reporting; a cancelled purchase is always 0. */
export function purchaseOutstandingBalance(purchase: PurchaseRulesInput): number {
  if (purchase.status === CANCELLED_PURCHASE_STATUS) return 0;
  return Math.max(0, (purchase.total ?? 0) - (purchase.amountPaid ?? 0) - (purchase.returnedValue ?? 0));
}

/** Prisma filter fragment for active (non-cancelled) purchases. */
export const activePurchaseWhere = { status: { not: CANCELLED_PURCHASE_STATUS } } as const;
