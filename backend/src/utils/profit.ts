/**
 * Shared profit maths so every report (Profit, Finance Overview, exports) uses
 * exactly the same definitions:
 *
 *   Gross Profit = Revenue − COGS
 *   Net Profit   = Gross Profit − Operating Expenses
 */

export interface SaleItemCostLike {
  quantity: number;
  costPrice?: number | null;
  baseUnitsPerConfig?: number | null;
}

export function computeCogs(items: SaleItemCostLike[]): number {
  return items.reduce(
    (sum, item) => sum + (item.costPrice || 0) * (item.quantity || 0) * (item.baseUnitsPerConfig || 1),
    0
  );
}

export interface ProfitSummary {
  revenue: number;
  cogs: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
  grossMargin: number;
  netMargin: number;
}

export function computeProfitSummary(revenue: number, cogs: number, expenses: number, stockLosses: number = 0): ProfitSummary {
  const grossProfit = revenue - cogs;
  const netProfit = grossProfit - expenses - stockLosses;
  return {
    revenue,
    cogs,
    grossProfit,
    expenses,
    netProfit,
    grossMargin: revenue > 0 ? (grossProfit / revenue) * 100 : 0,
    netMargin: revenue > 0 ? (netProfit / revenue) * 100 : 0,
  };
}
