/**
 * Supplier-return maths and validation (pure, unit-tested).
 *
 * Quantities are expressed in the purchase line's unit; `baseUnits` converts a
 * purchase unit to base stock units (e.g. 1 carton = 12 pieces).
 */

export interface ReturnablePurchaseItem {
  productId: string;
  quantity: number;
  unitCost: number;
  unitConfigId?: string;
  unitName?: string;
  baseUnits?: number;
  receivedQuantity?: number;
  returnedQuantity?: number;
}

export interface ReturnRequestItem {
  productId: string;
  quantity: number;
}

export interface ReturnableLine extends ReturnablePurchaseItem {
  receivedQuantity: number;
  returnedQuantity: number;
  remainingQuantity: number;
  remainingBaseUnits: number;
}

export function returnableLines(items: ReturnablePurchaseItem[]): ReturnableLine[] {
  return items.map((item) => {
    const received = Math.max(0, item.receivedQuantity ?? 0);
    const returned = Math.max(0, item.returnedQuantity ?? 0);
    const baseUnits = item.baseUnits && item.baseUnits > 0 ? item.baseUnits : 1;
    const remainingQuantity = Math.max(0, received - returned);
    return {
      ...item,
      receivedQuantity: received,
      returnedQuantity: returned,
      remainingQuantity,
      remainingBaseUnits: remainingQuantity * baseUnits,
    };
  });
}

/** Merge duplicate product lines so a client cannot split a quantity to bypass checks. */
export function normalizeReturnRequest(items: ReturnRequestItem[]): ReturnRequestItem[] {
  const map = new Map<string, number>();
  for (const item of items) {
    map.set(item.productId, (map.get(item.productId) ?? 0) + (Number(item.quantity) || 0));
  }
  return [...map.entries()].map(([productId, quantity]) => ({ productId, quantity }));
}

/** Returns a user-facing validation error, or null when the request is valid. */
export function validateReturnRequest(
  items: ReturnablePurchaseItem[],
  request: ReturnRequestItem[]
): string | null {
  const normalized = normalizeReturnRequest(request);
  if (normalized.length === 0) {
    return 'Select at least one product to return.';
  }

  const lines = returnableLines(items);
  for (const req of normalized) {
    const line = lines.find((i) => i.productId === req.productId);
    if (!line) {
      return `Product ${req.productId} was not part of this purchase.`;
    }
    if (!Number.isFinite(req.quantity) || req.quantity <= 0) {
      return 'Return quantity must be greater than zero.';
    }
    if (req.quantity > line.remainingQuantity + 1e-9) {
      return `Return quantity exceeds the remaining received quantity for ${line.productId}.`;
    }
  }

  return null;
}

export function computeReturnValue(
  items: ReturnablePurchaseItem[],
  request: ReturnRequestItem[]
): number {
  const normalized = normalizeReturnRequest(request);
  return normalized.reduce((sum, req) => {
    const line = items.find((i) => i.productId === req.productId);
    return sum + (line ? req.quantity * (line.unitCost || 0) : 0);
  }, 0);
}

export interface SupplierBalance {
  netPurchaseValue: number;
  remainingPayable: number;
  creditAmount: number;
}

/**
 * Splits the purchase into what is still owed to the supplier and what the
 * supplier now owes the business (credit/refund) after returns.
 */
export function computeSupplierBalance(
  total: number,
  amountPaid: number,
  returnedValue: number
): SupplierBalance {
  const netPurchaseValue = Math.max(0, (total || 0) - (returnedValue || 0));
  const remainingPayable = Math.max(0, netPurchaseValue - (amountPaid || 0));
  const creditAmount = Math.max(0, (amountPaid || 0) - netPurchaseValue);
  return { netPurchaseValue, remainingPayable, creditAmount };
}
