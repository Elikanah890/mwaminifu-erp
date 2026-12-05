const round2 = (n: number) => Math.round(n * 100) / 100;

/** Maximum discount amount allowed for a line, from the product percentage. */
export function maxLineDiscount(unitPrice: number, quantity: number, percent?: number | null): number {
  const pct = Math.max(0, Math.min(100, percent || 0));
  return round2((unitPrice || 0) * (quantity || 0) * (pct / 100));
}
