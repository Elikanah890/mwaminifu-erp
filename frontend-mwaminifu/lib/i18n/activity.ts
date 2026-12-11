import { AuditLogEntry } from '@/lib/types';
import { formatCurrency } from '@/lib/format';
import { auditActionLabel, expenseCategoryLabel, damageTypeLabel, damageDecisionLabel } from '@/lib/i18n/labels';

type Translator = (key: string) => string;

const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

type ActivityItem = { name?: string; quantity?: number };

function itemsText(items: unknown, sw: boolean): string {
  if (!Array.isArray(items) || items.length === 0) return '';
  const list = (items as ActivityItem[])
    .slice(0, 4)
    .map((item) => `${item.name || (sw ? 'bidhaa' : 'item')} ${num(item.quantity)}`)
    .join(', ');
  const more = items.length > 4 ? (sw ? ` na ${items.length - 4} zaidi` : ` and ${items.length - 4} more`) : '';
  return list + more;
}

/**
 * Human-readable sentence for an AuditLog row. Used by the Owner audit log
 * and the employee Activity panel so both read the same way.
 */
export function activitySentence(log: AuditLogEntry, t: Translator, locale: string): string {
  const sw = locale === 'sw';
  const name = log.user?.name || (sw ? 'Mtumiaji' : 'User');
  const nv = (log.newValue || {}) as Record<string, unknown>;
  const ov = (log.oldValue || {}) as Record<string, unknown>;
  const amount = num(nv.amount ?? nv.grandTotal ?? nv.total);
  const customer = text(nv.customerName);
  const receipt = text(nv.receiptNumber ?? nv.refundNumber);
  const supplier = text(nv.supplierName ?? nv.supplier);
  const items = itemsText(nv.items, sw);
  const customerPart = customer ? (sw ? ` kwa ${customer}` : ` to ${customer}`) : '';
  const receiptPart = receipt ? ` (${receipt})` : '';
  const reason = text(nv.reason);
  const reasonPart = reason ? (sw ? ` — ${reason}` : ` — ${reason}`) : '';

  switch (log.action) {
    case 'SALE_CREATED':
      return sw
        ? `${name} ameuza ${items || 'bidhaa'} kwa ${formatCurrency(amount)}${customerPart}${receiptPart}`
        : `${name} sold ${items || 'items'} for ${formatCurrency(amount)}${customerPart}${receiptPart}`;
    case 'SALE_VOIDED':
      return sw
        ? `${name} ameghairi mauzo${receipt ? ` ${receipt}` : ''} ya ${formatCurrency(amount)}${customerPart}${reasonPart}`
        : `${name} voided sale${receipt ? ` ${receipt}` : ''} of ${formatCurrency(amount)}${customerPart}${reasonPart}`;
    case 'SALE_SUSPENDED':
      return sw ? `${name} ameahirisha mauzo${receiptPart}` : `${name} held a sale${receiptPart}`;
    case 'REFUND_CREATED':
    case 'REFUND_APPROVED':
      return sw
        ? `${name} ${log.action === 'REFUND_APPROVED' ? 'ameidhinisha' : 'amepokea'} marejesho ya ${formatCurrency(amount)}${customerPart}${receiptPart}`
        : `${name} ${log.action === 'REFUND_APPROVED' ? 'approved' : 'recorded'} a refund of ${formatCurrency(amount)}${customerPart}${receiptPart}`;
    case 'REFUND_REJECTED':
      return sw
        ? `${name} amekataa marejesho ya ${formatCurrency(amount)}${customerPart}${receiptPart}`
        : `${name} rejected a refund of ${formatCurrency(amount)}${customerPart}${receiptPart}`;
    case 'PAYMENT_RECORDED': {
      const ref = text(nv.reference);
      return sw
        ? `${name} amepokea malipo ya deni ya ${formatCurrency(amount)}${customerPart}${ref ? ` (${ref})` : ''}${receiptPart}`
        : `${name} received a credit payment of ${formatCurrency(amount)}${customerPart}${ref ? ` (${ref})` : ''}${receiptPart}`;
    }
    case 'CREDIT_WRITE_OFF':
      return sw
        ? `${name} amefuta deni la ${formatCurrency(amount)}${customerPart}${reasonPart}`
        : `${name} wrote off ${formatCurrency(amount)}${customerPart}${reasonPart}`;
    case 'EXPENSE_CREATED':
      return sw
        ? `${name} ameongeza gharama ya ${expenseCategoryLabel(locale, text(nv.category))} ya ${formatCurrency(amount)}`
        : `${name} added an expense (${expenseCategoryLabel(locale, text(nv.category))}) of ${formatCurrency(amount)}`;
    case 'EXPENSE_APPROVED': {
      const category = expenseCategoryLabel(locale, text(nv.category));
      const by = text(nv.recordedBy);
      return sw
        ? `${name} ameidhinisha gharama ya ${category || 'matumizi'} ya ${formatCurrency(amount)}${by ? ` (iliyoandikwa na ${by})` : ''}`
        : `${name} approved a ${category || 'expense'} expense of ${formatCurrency(amount)}${by ? ` (recorded by ${by})` : ''}`;
    }
    case 'EXPENSE_REJECTED': {
      const category = expenseCategoryLabel(locale, text(nv.category));
      const by = text(nv.recordedBy);
      return sw
        ? `${name} amekataa gharama ya ${category || 'matumizi'} ya ${formatCurrency(amount)}${by ? ` (iliyoandikwa na ${by})` : ''}`
        : `${name} rejected a ${category || 'expense'} expense of ${formatCurrency(amount)}${by ? ` (recorded by ${by})` : ''}`;
    }
    case 'EXPENSE_DELETED':
      return sw
        ? `${name} amefuta gharama ya ${formatCurrency(amount)}${reasonPart}`
        : `${name} deleted an expense of ${formatCurrency(amount)}${reasonPart}`;
    case 'PURCHASE_CREATED': {
      const purchaseType = text(nv.type) || 'STOCK';
      const description = text(nv.description);
      if (purchaseType === 'ASSET') {
        return sw
          ? `${name} amenunua mali ya biashara${description ? `: ${description}` : ''} kwa ${formatCurrency(num(nv.total))}`
          : `${name} purchased a business asset${description ? `: ${description}` : ''} for ${formatCurrency(num(nv.total))}`;
      }
      if (purchaseType === 'OTHER') {
        return sw
          ? `${name} amenunua manunuzi mengine${description ? `: ${description}` : ''} kwa ${formatCurrency(num(nv.total))}`
          : `${name} recorded another purchase${description ? `: ${description}` : ''} for ${formatCurrency(num(nv.total))}`;
      }
      return sw
        ? `${name} amenunua bidhaa ${items || ''} kwa ${formatCurrency(num(nv.total))}${supplier ? ` kutoka kwa ${supplier}` : ''}`
        : `${name} purchased ${items || 'items'} for ${formatCurrency(num(nv.total))}${supplier ? ` from ${supplier}` : ''}`;
    }
    case 'PURCHASE_RECEIVED':
      return sw ? `${name} amepokea bidhaa zilizonunuliwa` : `${name} received purchased goods`;
    case 'PURCHASE_CANCELLED':
      return sw ? `${name} ameghairi ununuzi${reasonPart}` : `${name} cancelled a purchase${reasonPart}`;
    case 'PURCHASE_PAYMENT': {
      const paid = Math.max(0, num(nv.amountPaid) - num(ov.amountPaid));
      return sw
        ? `${name} amelipa ${formatCurrency(paid)} kwa ununuzi`
        : `${name} paid ${formatCurrency(paid)} for a purchase`;
    }
    case 'STOCK_ADJUSTED': {
      const product = text(nv.productName);
      const change = num(nv.quantityChange);
      return sw
        ? `${name} amebadilisha stock${product ? ` ya ${product}` : ''} kwa ${change > 0 ? '+' : ''}${change}${reasonPart}`
        : `${name} adjusted stock${product ? ` for ${product}` : ''} by ${change > 0 ? '+' : ''}${change}${reasonPart}`;
    }
    case 'PRODUCT_CREATED':
      return sw ? `${name} ameongeza bidhaa ${text(nv.name)}` : `${name} added product ${text(nv.name)}`;
    case 'PRODUCT_UPDATED':
      return sw ? `${name} amehariri bidhaa ${text(nv.name)}` : `${name} edited product ${text(nv.name)}`;
    case 'CUSTOMER_CREATED':
      return sw ? `${name} ameongeza mteja ${text(nv.name)}` : `${name} added customer ${text(nv.name)}`;
    case 'LOAN_CREATED':
      return sw
        ? `${name} ameongeza mkopo wa ${formatCurrency(amount)}${text(nv.lender) ? ` kutoka kwa ${text(nv.lender)}` : ''}`
        : `${name} added a loan of ${formatCurrency(amount)}${text(nv.lender) ? ` from ${text(nv.lender)}` : ''}`;
    case 'LOAN_REPAYMENT':
      return sw
        ? `${name} amelipa mkopo wa ${formatCurrency(amount)}${text(nv.lender) ? ` kwa ${text(nv.lender)}` : ''}`
        : `${name} repaid a loan of ${formatCurrency(amount)}${text(nv.lender) ? ` to ${text(nv.lender)}` : ''}`;
    case 'LOAN_DELETED':
      return sw ? `${name} amefuta mkopo` : `${name} deleted a loan`;
    case 'SUPPLIER_RETURN_CREATED':
      return sw
        ? `${name} amerejesha bidhaa ${items || ''} kwa ${formatCurrency(amount)}`
        : `${name} returned ${items || 'goods'} worth ${formatCurrency(amount)}`;
    case 'SUPPLIER_CREDIT_SETTLED':
      return sw ? `${name} amelipa deni la msambazaji ${formatCurrency(amount)}` : `${name} settled a supplier balance of ${formatCurrency(amount)}`;
    case 'OWNER_TRANSACTION_CREATED':
      return sw
        ? `${name} amerekodi ${formatCurrency(amount)} kwenye fedha za Mmiliki`
        : `${name} recorded ${formatCurrency(amount)} in Owner funds`;
    case 'SALE_DISCOUNT_OVERRIDE':
      return sw
        ? `${name} ameidhinisha punguzo la ${formatCurrency(num(nv.discount))}${receiptPart}`
        : `${name} approved a discount of ${formatCurrency(num(nv.discount))}${receiptPart}`;
    case 'SALE_PRICE_OVERRIDE':
      return sw
        ? `${name} amebadilisha bei wakati wa kuuza${receiptPart}`
        : `${name} changed a price during a sale${receiptPart}`;
    case 'SALE_BELOW_COST_OVERRIDE':
      return sw
        ? `${name} ameidhinisha kuuza chini ya bei ya kununua${receiptPart}`
        : `${name} approved a sale below cost${receiptPart}`;
    case 'STOCK_ADJUSTMENT_REQUESTED':
      return sw
        ? `${name} ameomba kurekebisha stoo: ${text(nv.productName)} ${num(nv.quantityChange) > 0 ? '+' : ''}${num(nv.quantityChange)} (${text(nv.reason)})`
        : `${name} requested a stock adjustment: ${text(nv.productName)} ${num(nv.quantityChange) > 0 ? '+' : ''}${num(nv.quantityChange)} (${text(nv.reason)})`;
    case 'STOCK_ADJUSTMENT_APPROVED':
      return sw
        ? `${name} ameidhinisha kurekebisha stoo: ${text(nv.productName)} ${num(nv.quantityChange) > 0 ? '+' : ''}${num(nv.quantityChange)} (${text(nv.reason)})`
        : `${name} approved a stock adjustment: ${text(nv.productName)} ${num(nv.quantityChange) > 0 ? '+' : ''}${num(nv.quantityChange)} (${text(nv.reason)})`;
    case 'STOCK_ADJUSTED':
      return sw
        ? `${name} amerekebisha stoo: ${text(nv.productName)} ${num(nv.quantityChange) > 0 ? '+' : ''}${num(nv.quantityChange)} (${text(nv.reason)})`
        : `${name} adjusted stock: ${text(nv.productName)} ${num(nv.quantityChange) > 0 ? '+' : ''}${num(nv.quantityChange)} (${text(nv.reason)})`;
    case 'DAMAGE_REPORTED': {
      const productName = text(nv.productName ?? nv.name);
      return sw
        ? `${name} ameripoti uharibifu: ${productName} ${num(nv.quantity)} (${damageTypeLabel(locale, text(nv.damageType))}), hasara ${formatCurrency(num(nv.loss))}`
        : `${name} reported damage: ${productName} ${num(nv.quantity)} (${damageTypeLabel(locale, text(nv.damageType))}), loss ${formatCurrency(num(nv.loss))}`;
    }
    case 'DAMAGE_DECIDED': {
      const productName = text(nv.productName);
      const decision = text(nv.decision);
      if (decision === 'REJECT') {
        return sw
          ? `${name} amekataa ripoti ya uharibifu: ${productName} ${num(nv.quantity)}`
          : `${name} rejected the damage report: ${productName} ${num(nv.quantity)}`;
      }
      return sw
        ? `${name} ameidhinisha ${damageDecisionLabel(locale, decision)}: ${productName} ${num(nv.quantity)}, ${formatCurrency(num(nv.loss))}`
        : `${name} approved ${damageDecisionLabel(locale, decision)}: ${productName} ${num(nv.quantity)}, ${formatCurrency(num(nv.loss))}`;
    }
    case 'CREDIT_LIMIT_OVERRIDE': {
      const approvedBy = text(nv.approvedByName) || name;
      const requestedBy = text(nv.requestedByName) || name;
      return sw
        ? `${approvedBy} ameidhinisha mauzo ya deni zaidi ya kikomo: ${customer || 'mteja'}, ${formatCurrency(num(nv.creditAmount))} (ombi la ${requestedBy})`
        : `${approvedBy} approved a credit sale above the limit: ${customer || 'customer'}, ${formatCurrency(num(nv.creditAmount))} (requested by ${requestedBy})`;
    }
    case 'EXPENSE_CATEGORY_CREATED':
      return sw
        ? `${name} ameongeza kategoria ya gharama ${text(nv.nameSw || nv.nameEn)}`
        : `${name} added expense category ${text(nv.nameEn || nv.nameSw)}`;
    default:
      return `${name} ${sw ? 'amefanya' : 'performed'} ${auditActionLabel(t, log.action)}`;
  }
}
