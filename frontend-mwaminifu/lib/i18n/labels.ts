type Translator = (key: string) => string;

const STATUS_KEYS: Record<string, string> = {
  COMPLETED: 'completed',
  SUSPENDED: 'suspended',
  REFUNDED: 'refunded',
  VOIDED: 'voided',
  PENDING: 'pending',
  PENDING_SETUP: 'pendingSetup',
  RESOLVED: 'resolved',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  ACTIVE: 'active',
  INACTIVE: 'inactive',
  PAID: 'paid',
  PARTIAL: 'partial',
  UNPAID: 'unpaid',
  OPEN: 'open',
  CLOSED: 'closed',
  DRAFT: 'draft',
  ORDERED: 'ordered',
  PARTIALLY_RECEIVED: 'partiallyReceived',
  RECEIVED: 'received',
  CANCELLED: 'cancelled',
  DEFAULTED: 'defaulted',
  LOW: 'lowStock',
  OUT: 'outOfStock',
  GOOD: 'goodStock',
  EXPIRED: 'expired',
  OVERDUE: 'overdue',
  GRACE: 'grace',
  LAPSED: 'lapsed',
};

const PRIORITY_KEYS: Record<string, string> = {
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  URGENT: 'urgent',
};

export function priorityLabel(t: Translator, value?: string | null): string {
  if (!value) return '-';
  return t(PRIORITY_KEYS[value] ?? value);
}

export function statusLabel(t: Translator, value?: string | null): string {
  if (!value) return '-';
  return t(STATUS_KEYS[value] ?? value);
}

const MOVEMENT_KEYS: Record<string, string> = {
  PURCHASE: 'mvPurchase',
  SALE: 'mvSale',
  ADJUSTMENT: 'mvAdjustment',
  RETURN: 'mvReturn',
  DAMAGED: 'mvDamaged',
  OPENING: 'mvOpening',
  SALE_RETURN: 'mvSaleReturn',
  REVERSAL: 'mvReversal',
  REFUND: 'mvRefund',
  PURCHASE_RETURN: 'mvPurchaseReturn',
};

export function movementTypeLabel(t: Translator, value?: string | null): string {
  if (!value) return '-';
  return t(MOVEMENT_KEYS[value] ?? value);
}

const CASH_TYPE_KEYS: Record<string, string> = {
  OPENING: 'cashOpening',
  SALE: 'cashSale',
  PURCHASE: 'cashPurchase',
  EXPENSE: 'cashExpense',
  WITHDRAWAL: 'cashWithdrawal',
  DEPOSIT: 'cashDeposit',
  REFUND: 'cashRefund',
  ADJUSTMENT: 'cashAdjustment',
  LOAN_DISBURSEMENT: 'cashLoanDisbursement',
  LOAN_REPAYMENT: 'cashLoanRepayment',
  CREDIT_COLLECTION: 'cashCreditCollection',
  OWNER_OPENING: 'ownerOpening',
  OWNER_INJECTION: 'injections',
  OWNER_DRAWING: 'drawings',
};

export function cashTypeLabel(t: Translator, value?: string | null): string {
  if (!value) return '-';
  return t(CASH_TYPE_KEYS[value] ?? value);
}

const BILLING_KEYS: Record<string, string> = {
  MONTHLY: 'monthly', YEARLY: 'yearly', WEEKLY: 'weekly', DAILY: 'daily', ONE_TIME: 'oneTime',
  month: 'monthly', year: 'yearly', week: 'weekly', day: 'daily',
};

export function billingCycleLabel(t: Translator, value?: string | null): string {
  if (!value) return '-';
  return t(BILLING_KEYS[value] ?? value);
}

const ROLE_KEYS: Record<string, string> = {
  Cashier: 'cashier',
  cashier: 'cashier',
  Manager: 'manager',
  manager: 'manager',
  BUSINESS_OWNER: 'businessOwner',
  EMPLOYEE: 'employeePortal',
  AGENT: 'agentPortal',
  SYSTEM_OWNER: 'systemOwner',
};

export function roleLabel(t: Translator, value?: string | null): string {
  if (!value) return '-';
  return t(ROLE_KEYS[value] ?? value);
}

const PAYMENT_KEYS: Record<string, string> = {
  cash: 'cash',
  mobile: 'mobileMoney',
  mpesa: 'mpesa',
  tigo: 'tigoPesa',
  airtel: 'airtelMoney',
  halopesa: 'halopesa',
  mixx: 'mixxByYas',
  card: 'card',
  bank: 'bank',
  credit: 'credit',
};

export function paymentMethodLabel(t: Translator, value?: string | null): string {
  if (!value) return '-';
  return t(PAYMENT_KEYS[value] ?? value);
}

const AUDIT_KEYS: Record<string, string> = {
  SALE_CREATED: 'auditSaleCreated',
  SALE_VOIDED: 'auditSaleVoided',
  SALE_REFUNDED: 'auditSaleRefunded',
  REFUND_CREATED: 'auditRefundCreated',
  REFUND_APPROVED: 'auditRefundApproved',
  REFUND_REJECTED: 'auditRefundRejected',
  PURCHASE_CREATED: 'auditPurchaseCreated',
  PURCHASE_RECEIVED: 'auditPurchaseReceived',
  PURCHASE_PAYMENT: 'auditPurchasePayment',
  PURCHASE_CANCELLED: 'auditPurchaseCancelled',
  CASH_TRANSACTION: 'auditCashTransaction',
  CASH_REVERSAL: 'auditCashReversal',
  EXPENSE_CREATED: 'auditExpenseCreated',
  EXPENSE_APPROVED: 'auditExpenseApproved',
  EXPENSE_REJECTED: 'auditExpenseRejected',
  PAYMENT_RECORDED: 'auditPaymentRecorded',
  CREDIT_WRITE_OFF: 'auditCreditWriteOff',
  LOAN_CREATED: 'auditLoanCreated',
  LOAN_REPAYMENT: 'auditLoanRepayment',
  CUSTOMER_CREATED: 'auditCustomerCreated',
  STOCK_ADJUSTED: 'auditStockAdjusted',
  PRODUCT_UPDATED: 'auditProductUpdated',
  EXPENSE_DELETED: 'auditExpenseDeleted',
  LOAN_DELETED: 'auditLoanDeleted',
  SALE_SUSPENDED: 'auditSaleSuspended',
  SMS_SENT: 'auditSmsSent',
  EXPENSE_CATEGORY_CREATED: 'auditExpenseCategoryCreated',
  REFUND_REQUESTED: 'auditRefundRequested',
};

export function auditActionLabel(t: Translator, value?: string | null): string {
  if (!value) return '-';
  return t(AUDIT_KEYS[value] ?? value);
}

export const ERROR_KEYS: Record<string, string> = {
  VALIDATION_ERROR: 'errorValidation',
  DUPLICATE_BARCODE: 'errorDuplicateBarcode',
  DUPLICATE_SKU: 'errorDuplicateSku',
  PRICE_BELOW_COST: 'errorPriceBelowCost',
  SHIFT_REQUIRED: 'errorShiftRequired',
  NOT_FOUND: 'errorNotFound',
  FORBIDDEN: 'errorForbidden',
  UNAUTHORIZED: 'errorUnauthorized',
  TOKEN_EXPIRED: 'errorUnauthorized',
  RATE_LIMITED: 'errorRateLimited',
  OFFLINE: 'errorOffline',
  NETWORK_ERROR: 'errorNetwork',
  BUSINESS_RULE_VIOLATION: 'errorBusinessRule',
  DUPLICATE_EXPENSE_CATEGORY: 'errorDuplicateCategory',
  CONFLICT: 'errorConflict',
  SESSION_LIMIT: 'errorSessionLimit',
  FEATURE_NOT_INCLUDED: 'errorFeatureNotIncluded',
  SMS_FAILED: 'errorSmsFailed',
};

/**
 * Localized error text for API/network failures. Known error codes map to
 * natural translations; unknown codes fall back to a safe, localized message
 * instead of leaking English backend text in Swahili mode.
 */
export function errorTranslationKey(code?: string | null): string | null {
  return code ? ERROR_KEYS[code] ?? null : null;
}

export function localizedErrorMessage(err: unknown, t: Translator): string {
  if (!err) return t('errorGeneric');
  const e = err as {
    code?: string;
    error?: { code?: string; message?: string };
    message?: string;
  };
  const code = e.code ?? e.error?.code;
  if (code && ERROR_KEYS[code]) return t(ERROR_KEYS[code]);
  if (code) return t('errorGeneric');
  const message = e.error?.message ?? e.message;
  return message || t('errorGeneric');
}


const EXPENSE_CATEGORY_SW: Record<string, string> = {
  Rent: 'Kodi',
  Wages: 'Mishahara',
  Transport: 'Usafirishaji',
  Utilities: 'Huduma (maji, umeme)',
  Restocking: 'Ununuzi wa bidhaa',
  Food: 'Chakula',
  Other: 'Nyingine',
  STOCK_COUNT: 'Upungufu wa hesabu',
};

/** Localized expense-category name for the selected locale. */
export function expenseCategoryLabel(locale: string, value?: string | null): string {
  if (!value) return '-';
  if (locale !== 'sw') return value;
  return EXPENSE_CATEGORY_SW[value] ?? value;
}

/** Localizes a cash-transaction note that starts with an expense category. */
export function localizeCashNote(locale: string, note?: string | null): string {
  if (!note) return '-';
  if (locale !== 'sw') return note;
  const [head, ...rest] = note.split(' — ');
  const translated = EXPENSE_CATEGORY_SW[head.trim()];
  if (!translated) return note;
  return rest.length ? `${translated} — ${rest.join(' — ')}` : translated;
}


/** Localized cash-transaction description with product/supplier/customer context. */
export function cashTransactionDescription(
  t: Translator,
  locale: string,
  tx: {
    type: string;
    method?: string | null;
    note?: string | null;
    context?: {
      kind?: string;
      reference?: string | null;
      customerName?: string | null;
      supplierName?: string | null;
      lender?: string | null;
      productNames?: string[];
      ownerType?: string;
      method?: string | null;
      note?: string | null;
    } | null;
  }
): string {
  const ctx = tx.context;
  const ref = ctx?.reference ? ` (${ctx.reference})` : '';
  const method = tx.method ?? ctx?.method ?? null;
  const methodLabel = method && method !== 'cash' ? paymentMethodLabel(t, method) : null;
  const withProducts = (base: string) => {
    const names = (ctx?.productNames ?? []).filter(Boolean);
    return names.length ? `${base} – ${names.join(', ')}${ref}` : `${base}${ref}`;
  };
  switch (ctx?.kind) {
    case 'SALE':
      return withProducts(
        methodLabel
          ? locale === 'sw'
            ? `${t('mvSale')} ya ${methodLabel}`
            : `${methodLabel} ${t('mvSale')}`
          : t('cashSaleDesc')
      );
    case 'SALE_VOID':
      return withProducts(methodLabel ? `${t('voidedSaleDesc')} (${methodLabel})` : t('voidedSaleDesc'));
    case 'PURCHASE': {
      const parts = [methodLabel, ctx?.supplierName, (ctx?.productNames ?? []).join(', ')].filter(Boolean).join(' – ');
      return parts ? `${t('purchasePaymentDesc')} – ${parts}${ref}` : `${t('purchasePaymentDesc')}${ref}`;
    }
    case 'LOAN_REPAYMENT': {
      const parts = [ctx?.lender, methodLabel].filter(Boolean).join(' – ');
      return `${t('loanRepaymentDesc')}${parts ? ` – ${parts}` : ''}${ref}`;
    }
    case 'LOAN_RECEIVED': {
      const parts = [ctx?.lender, methodLabel].filter(Boolean).join(' – ');
      return `${t('loanReceivedDesc')}${parts ? ` – ${parts}` : ''}${ref}`;
    }
    case 'CREDIT_PAYMENT': {
      const parts = [ctx?.customerName, methodLabel].filter(Boolean).join(' – ');
      return `${t('creditRepaymentDesc')}${parts ? ` – ${parts}` : ''}${ref}`;
    }
    case 'OWNER': {
      const label =
        ctx?.ownerType === 'OPENING'
          ? t('ownerOpening')
          : ctx?.ownerType === 'INJECTION'
            ? t('injections')
            : t('drawings');
      return ctx?.note ? `${label} – ${ctx.note}` : label;
    }
    default: {
      const note = localizeCashNote(locale, tx.note);
      return methodLabel ? `${note} – ${methodLabel}` : note;
    }
  }
}


/** Localized stock-movement reason (fallback to the stored text). */
export function stockReasonLabel(
  t: Translator,
  movement: { type: string; reason?: string | null }
): string {
  const text = (movement.reason || '').trim();
  switch (movement.type) {
    case 'SALE':
      return !text || text === 'Sale' ? t('mrSale') : text;
    case 'PURCHASE':
      return !text || text === 'Purchase received' ? t('mrPurchaseReceived') : text;
    case 'REVERSAL': {
      const detail = text.replace(/^VOID:\s*/i, '').trim();
      return detail && detail !== 'Transaction voided' ? `${t('mrVoid')} – ${detail}` : t('mrVoid');
    }
    case 'REFUND': {
      const detail = text.replace(/^REFUND:\s*/i, '').trim();
      return detail && detail !== 'Transaction voided' ? `${t('mrRefund')} – ${detail}` : t('mrRefund');
    }
    case 'PURCHASE_RETURN': {
      const detail = text.replace(/^Return to supplier:\s*/i, '').trim();
      return detail ? `${t('mrPurchaseReturn')} – ${detail}` : t('mrPurchaseReturn');
    }
    default:
      return text || '-';
  }
}


const AUDIT_ENTITY_KEYS: Record<string, string> = {
  Sale: 'sales',
  Refund: 'returns',
  Expense: 'expenses',
  ExpenseCategory: 'category',
  Customer: 'customer',
  Purchase: 'purchases',
  Product: 'products',
  StockAdjustment: 'stock',
  StockMovement: 'stockMovements',
  Loan: 'loans',
  LoanRepayment: 'loans',
  Supplier: 'suppliers',
  CreditPayment: 'payment',
  User: 'employees',
};

export function auditEntityLabel(t: Translator, value?: string | null): string {
  if (!value) return '-';
  return t(AUDIT_ENTITY_KEYS[value] ?? value);
}


const PRODUCT_CATEGORY_SW: Record<string, string> = {
  Agriculture: 'Kilimo',
  Cosmetics: 'Vipodozi',
  Drinks: 'Vinywaji',
  Food: 'Vyakula',
  Grocery: 'Mahitaji ya nyumbani',
  Hardware: 'Vifaa vya ujenzi',
  Pharmacy: 'Dawa',
  Stationery: 'Vifaa vya ofisi',
  Electronics: 'Elektroniki',
};

export function productCategoryLabel(locale: string, value?: string | null): string {
  if (!value) return '-';
  if (locale !== 'sw') return value;
  return PRODUCT_CATEGORY_SW[value] ?? value;
}


const DAMAGE_TYPE_SW: Record<string, string> = {
  Broken: 'Imevunjika',
  Wet: 'Imeloa',
  'Factory defect': 'Kasoro ya kiwandani',
  Other: 'Nyingine',
};
const DAMAGE_DECISION_SW: Record<string, string> = {
  WRITE_OFF: 'Hasara kamili',
  SELL_DAMAGED: 'Bei ya kasoro',
  RETURN_SUPPLIER: 'Imerudishwa kwa msambazaji',
  REJECT: 'Imekataliwa',
};
const DAMAGE_DECISION_EN: Record<string, string> = {
  WRITE_OFF: 'Full write-off',
  SELL_DAMAGED: 'Sell at damaged price',
  RETURN_SUPPLIER: 'Return to supplier',
  REJECT: 'Rejected',
};

export function damageTypeLabel(locale: string, value?: string | null): string {
  if (!value) return '-';
  return locale === 'sw' ? DAMAGE_TYPE_SW[value] ?? value : value;
}
export function damageDecisionLabel(locale: string, value?: string | null): string {
  if (!value) return '-';
  return locale === 'sw' ? DAMAGE_DECISION_SW[value] ?? value : DAMAGE_DECISION_EN[value] ?? value;
}
