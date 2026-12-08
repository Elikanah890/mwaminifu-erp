const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Maximum discount allowed for a line.
 * - PERCENT: percentage of the line price
 * - AMOUNT: a TZS cap per selling unit, multiplied by quantity
 */
export function maxLineDiscount(
  unitPrice: number,
  quantity: number,
  type?: string | null,
  value?: number | null
): number {
  const qty = quantity || 0;
  const amount = Math.max(0, value || 0);
  if (!amount || !qty) return 0;
  if ((type || 'PERCENT').toUpperCase() === 'AMOUNT') {
    return round2(amount * qty);
  }
  const pct = Math.min(100, amount);
  return round2((unitPrice || 0) * qty * (pct / 100));
}
