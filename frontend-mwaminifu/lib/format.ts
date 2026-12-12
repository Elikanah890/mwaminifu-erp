import { errorTranslationKey } from './i18n/labels';

let formatLocale: 'en' | 'sw' = 'sw';
let errorTranslator: ((key: string) => string) | null = null;

/** Let shared error formatting follow the active UI language. */
export function setErrorTranslator(fn: ((key: string) => string) | null): void {
  errorTranslator = fn;
}

/** Keep shared formatters in sync with the active UI language. */
export function setFormatLocale(locale: 'en' | 'sw'): void {
  formatLocale = locale;
}

export function getFormatLocale(): 'en' | 'sw' {
  return formatLocale;
}

function dateLocale(): string {
  return formatLocale === 'sw' ? 'sw-TZ' : 'en-US';
}

export function formatCurrency(amount: number, currency = 'TZS'): string {
  const value = Number(amount) || 0;
  return `${currency} ${value.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

export function formatNumber(value: number): string {
  return (Number(value) || 0).toLocaleString('en-US');
}

export function formatDate(iso?: string | null): string {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleDateString(dateLocale(), { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Africa/Dar_es_Salaam' });
  } catch {
    return '-';
  }
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleString(dateLocale(), {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Africa/Dar_es_Salaam',
    });
  } catch {
    return '-';
  }
}

/**
 * Formats a stock quantity in base units, decomposing it into the largest
 * configured unit, e.g. 76 -> "76 bottles (3 cartons + 4 bottles)".
 */
const UNIT_SW: Record<string, [singular: string, plural: string]> = {
  piece: ['kipande', 'vipande'],
  pieces: ['kipande', 'vipande'],
  pc: ['kipande', 'vipande'],
  pcs: ['kipande', 'vipande'],
  unit: ['kipande', 'vipande'],
  units: ['kipande', 'vipande'],
  item: ['kipande', 'vipande'],
  items: ['kipande', 'vipande'],
  box: ['boksi', 'maboksi'],
  boxes: ['boksi', 'maboksi'],
  bag: ['mfuko', 'mifuko'],
  bags: ['mfuko', 'mifuko'],
  litre: ['lita', 'lita'],
  liter: ['lita', 'lita'],
  litres: ['lita', 'lita'],
  liters: ['lita', 'lita'],
  metre: ['mita', 'mita'],
  meter: ['mita', 'mita'],
  metres: ['mita', 'mita'],
  meters: ['mita', 'mita'],
  carton: ['katoni', 'makatoni'],
  cartons: ['katoni', 'makatoni'],
  roll: ['roll', 'roll'],
  rolls: ['roll', 'roll'],
  kg: ['Kg', 'Kg'],
  kgs: ['Kg', 'Kg'],
  kilogram: ['Kg', 'Kg'],
  kilograms: ['Kg', 'Kg'],
  'kg/kilo': ['Kg', 'Kg'],
};

/** Localized unit name for the active UI language (Kg stays Kg). */
const UNIT_EN_PLURAL: Record<string, string> = {
  piece: 'pieces', pc: 'pieces', unit: 'units', item: 'items',
  box: 'boxes', carton: 'cartons', bag: 'bags', bottle: 'bottles',
  roll: 'rolls', tray: 'trays', loaf: 'loaves', tube: 'tubes',
  ream: 'reams', pack: 'packs',
};

export function formatUnitName(name?: string | null, count?: number): string {
  if (!name) return '';
  if (formatLocale !== 'sw') {
    if (count !== undefined && count !== 1) {
      return UNIT_EN_PLURAL[name.trim().toLowerCase()] ?? name;
    }
    return name;
  }
  const entry = UNIT_SW[name.trim().toLowerCase()];
  if (!entry) return name;
  return count !== undefined && count !== 1 ? entry[1] : entry[0];
}

export function formatStockWithUnits(product: {
  stockQuantity: number;
  baseUnitName?: string | null;
  unit?: string | null;
  unitConfigs?: Array<{ unitName: string; baseUnits: number }>;
}): string {
  const stock = Number(product.stockQuantity) || 0;
  const base = product.baseUnitName || product.unit || (formatLocale === 'sw' ? 'kipimo' : 'unit');
  // Swahili unit names are not pluralized with an English "s".
  const plural = (name: string, n: number) =>
    formatLocale === 'sw' || n === 1 ? name : `${name}s`;
  const unitText = (name: string, n: number) => {
    const localized = formatUnitName(name, n);
    return formatLocale === 'sw' ? `${localized} ${n}` : `${n} ${plural(localized, n)}`;
  };
  const big = (product.unitConfigs ?? [])
    .filter((c) => c.baseUnits > 1)
    .sort((a, b) => b.baseUnits - a.baseUnits)[0];
  if (!big) return unitText(base, stock);
  const whole = Math.floor(stock / big.baseUnits);
  const rem = stock % big.baseUnits;
  const parts: string[] = [];
  if (whole > 0) parts.push(unitText(big.unitName, whole));
  if (rem > 0 || whole === 0) parts.push(unitText(base, rem));
  return `${unitText(base, stock)} (${parts.join(' + ')})`;
}

export function errorMessage(err: unknown): string {
  const e = err as { code?: string; error?: { code?: string; message?: string }; message?: string };
  const code = e?.code ?? e?.error?.code;
  if (errorTranslator) {
    return errorTranslator(errorTranslationKey(code) ?? 'errorGeneric');
  }
  if (!err) return 'Something went wrong';
  if (e?.error?.message) return e.error.message;
  if (typeof e?.message === 'string' && e.message) return e.message;
  return 'Something went wrong';
}

export function formatCreditLimit(value: number | null | undefined, notSetLabel: string): string {
  return value && value > 0 ? formatCurrency(value) : notSetLabel;
}
