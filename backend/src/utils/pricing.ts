const round2 = (n: number) => Math.round(n * 100) / 100;

/** Cost of one selling unit (base cost × units per pack). */
export function sellingUnitCost(costPrice?: number | null, baseUnits = 1): number {
  return round2((costPrice || 0) * (baseUnits || 1));
}

/** True when an effective selling price is below the unit cost. */
export function isBelowCost(effectiveUnitPrice: number, unitCost: number): boolean {
  return unitCost > 0 && effectiveUnitPrice + 0.005 < unitCost;
}
