import { z } from 'zod';
import { GRANTABLE_PERMISSIONS } from '../config/permissions';

const emailField = z.string().trim().email().max(254).transform((value) => value.toLowerCase());

const permissionName = z.string().refine((p) => GRANTABLE_PERMISSIONS.includes(p), {
  message: 'Unknown or non-grantable permission',
});

export const createShopSchema = z.object({
  name: z.string().min(2).max(100),
  address: z.string().optional(),
  businessCategory: z.string().max(100).optional(),
  region: z.string().max(100).optional(),
  district: z.string().max(100).optional(),
  ward: z.string().max(100).optional(),
  street: z.string().max(150).optional(),
  currency: z.string().optional(),
});

export const updateShopSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  address: z.string().optional(),
  businessCategory: z.string().max(100).optional(),
  region: z.string().max(100).optional(),
  district: z.string().max(100).optional(),
  ward: z.string().max(100).optional(),
  street: z.string().max(150).optional(),
  logoUrl: z.string().optional(),
  coverUrl: z.string().optional(),
  currency: z.string().optional(),
  receiptHeader: z.string().optional(),
  receiptFooter: z.string().optional(),
  taxNumber: z.string().optional(),
});

export const createSaleSchema = z.object({
  customerId: z.string().optional(),
  items: z.array(z.object({
    productId: z.string(),
    quantity: z.number().positive(),
    unit: z.string().optional(),
    unitPrice: z.number().min(0).optional(),
    baseUnits: z.number().positive().optional(),
    unitConfigId: z.string().optional(),
    unitName: z.string().optional(),
    baseUnitsPerConfig: z.number().int().positive().optional(),
    discount: z.number().min(0).optional(),
  })).min(1, 'A sale needs at least one item'),
  discount: z.number().min(0).optional(),
  tax: z.number().min(0).optional(),
  payments: z.array(z.object({
    method: z.string(),
    amount: z.number().positive(),
  })),
  suspended: z.boolean().optional(),
  notes: z.string().optional(),
  clientId: z.string().optional(),
  isOffline: z.boolean().optional(),
  allowNegativeStock: z.boolean().optional(),
  overrideCreditLimit: z.boolean().optional(),
});

export const createProductSchema = z.object({
  clientId: z.string().optional(),
  name: z.string().min(1).max(200),
  sku: z.string().optional(),
  categoryId: z.string().optional(),
  supplier: z.string().optional(),
  brand: z.string().optional(),
  costPrice: z.number().min(0).optional(),
  sellingPrice: z.number().min(0).optional(),
  minPrice: z.number().min(0).optional(),
  maxPrice: z.number().min(0).optional(),
  maxDiscountPercent: z.number().min(0).max(100).optional(),
  maxDiscountType: z.enum(['PERCENT', 'AMOUNT']).optional(),
  maxDiscountValue: z.number().min(0).optional(),
  hasExpiry: z.boolean().optional(),
  expiryDate: z.string().optional(),
  expiryWarnDays: z.number().int().min(0).optional(),
  reorderLevel: z.number().int().min(0).optional(),
  stockQuantity: z.number().int().min(0).optional(),
  unit: z.string().optional(),
  unitConversion: z.number().positive().optional(),
  baseUnitName: z.string().optional(),
  baseUnitStock: z.number().int().min(0).optional(),
  unitConfigs: z.array(z.object({
    unitName: z.string().min(1),
    baseUnits: z.number().int().positive(),
    sellingPrice: z.number().min(0),
    minPrice: z.number().min(0).optional(),
    maxPrice: z.number().min(0).optional(),
    pricingMode: z.enum(['FIXED', 'FLUCTUATING']).optional(),
    isDefault: z.boolean().optional(),
    priceOverride: z.boolean().optional(),
  })).optional(),
  images: z.array(z.string()).optional(),
  barcode: z.string().optional(),
  // Spec 8.4.1 — explicit Owner-only override when saving at/below cost.
  priceOverride: z.boolean().optional(),
});

export const adjustStockSchema = z.object({
  clientId: z.string().optional(),
  quantityChange: z.number().int(),
  reason: z.string().min(1),
  // Optional: express the adjustment in a unit configuration (e.g. +1 carton).
  unitConfigId: z.string().optional(),
  baseUnits: z.number().int().positive().optional(),
});

export const createExpenseSchema = z.object({
  clientId: z.string().optional(),
  category: z.string().min(1),
  amount: z.number().positive(),
  description: z.string().optional(),
  receiptUrl: z.string().optional(),
  expenseDate: z.string().optional(),
  paymentMethod: z.string().max(30).optional(),
  personType: z.enum(['EMPLOYEE', 'SUPPLIER', 'CUSTOMER', 'CONTACT']).optional(),
  personId: z.string().optional(),
  personName: z.string().max(200).optional(),
});

export const createExpenseCategorySchema = z.object({
  nameEn: z.string().trim().min(1).max(80),
  nameSw: z.string().trim().min(1).max(80),
});

export const createCustomerSchema = z.object({
  clientId: z.string().optional(),
  name: z.string().min(1).max(200),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  address: z.string().optional(),
  notes: z.string().optional(),
});

export const creditPaymentSchema = z.object({
  clientId: z.string().optional(),
  amount: z.number().positive(),
  paymentDate: z.string().optional(),
  method: z.string().optional(),
  reference: z.string().max(120).optional(),
  saleId: z.string().optional(),
  notes: z.string().optional(),
});

export const createLoanSchema = z.object({
  lender: z.string().min(1),
  lenderContactId: z.string().optional(),
  amount: z.number().positive(),
  interestRate: z.number().min(0).optional(),
  dueDate: z.string().optional(),
  notes: z.string().optional(),
});

export const loanRepaymentSchema = z.object({
  amount: z.number().positive(),
  repaymentDate: z.string().optional(),
  method: z.string().optional(),
  notes: z.string().optional(),
});

export const addEmployeeSchema = z.object({
  email: emailField,
  phone: z.string().min(9).max(15).optional(),
  name: z.string().min(1),
  role: z.string().optional(),
  permissions: z.array(permissionName).optional(),
});

export const updatePermissionsSchema = z.object({
  permissions: z.array(permissionName),
});

const shopLocationFields = {
  shopAddress: z.string().optional(),
  region: z.string().optional(),
  district: z.string().optional(),
  ward: z.string().optional(),
  street: z.string().optional(),
  businessCategory: z.string().optional(),
};

export const onboardBusinessSchema = z.object({
  email: emailField,
  phone: z.string().min(9).max(15).optional(),
  name: z.string().min(1),
  shopName: z.string().min(1),
  ...shopLocationFields,
});

export const createBusinessOwnerSchema = z.object({
  email: emailField,
  phone: z.string().min(9).max(15).optional(),
  name: z.string().min(1),
  shopName: z.string().min(1),
  ...shopLocationFields,
  currency: z.string().min(3).max(3).optional(),
  agentId: z.string().optional(),
});

export const createAgentSchema = z.object({
  username: z.string().min(3),
  // Password is generated server-side; accepted only for legacy clients.
  password: z.string().min(6).optional(),
  name: z.string().min(1),
  phone: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(9).max(15).optional()),
  email: emailField,
});

export const createSupplierReturnSchema = z.object({
  reason: z.string().min(3).max(500),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().positive(),
      })
    )
    .min(1),
});

export const sendSmsSchema = z.object({
  shopId: z.string(),
  phone: z.string(),
  message: z.string().min(1),
});

export const syncPushSchema = z.object({
  shopId: z.string(),
  deviceId: z.string(),
  changes: z.record(
    z.string(),
    z.array(z.object({
      clientId: z.string(),
      data: z.record(z.unknown()),
      lastModified: z.string(),
    }))
  ),
});

export const updateShopSettingsSchema = z.object({
  currency: z.string().optional(),
  language: z.string().optional(),
  receiptHeader: z.string().optional(),
  receiptFooter: z.string().optional(),
  taxNumber: z.string().optional(),
  printerSettings: z.record(z.unknown()).optional(),
  expiryAlertDays: z.string().optional(),
});

export const updateAgentSchema = z.object({
  name: z.string().min(1).optional(),
  phone: z.string().optional(),
  email: emailField.optional(),
  isActive: z.boolean().optional(),
});

export const statusUpdateSchema = z.object({
  isActive: z.boolean(),
});

export const createNotificationSchema = z.object({
  title: z.string().min(1),
  body: z.string().min(1),
  type: z.string().optional(),
  target: z.enum(['all_owners', 'all_agents', 'shop', 'user']).optional(),
  shopId: z.string().optional(),
  userId: z.string().optional(),
});

export const createSupportTicketSchema = z.object({
  subject: z.string().min(1),
  message: z.string().min(1),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  userId: z.string().optional(),
  shopId: z.string().optional(),
});

export const updateSupportTicketSchema = z.object({
  status: z.enum(['OPEN', 'RESOLVED', 'CLOSED']),
});

export const addSupportMessageSchema = z.object({
  content: z.string().min(1),
});

export const assignSupportTicketSchema = z.object({
  assignedTo: z.string().min(1),
});

export const createPlanSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  price: z.number().min(0).optional(),
  billingCycle: z.string().optional(),
  features: z.array(z.string()).optional(),
  limits: z.record(z.unknown()).optional(),
  isActive: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  displayOrder: z.number().int().optional(),
});

export const updatePlanSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  price: z.number().min(0).optional(),
  billingCycle: z.string().optional(),
  features: z.array(z.string()).optional(),
  limits: z.record(z.unknown()).optional(),
  isActive: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  displayOrder: z.number().int().optional(),
});

export const updateSubscriptionSchema = z.object({
  plan: z.string().optional(),
  status: z.string().optional(),
  endDate: z.string().optional(),
  isActive: z.boolean().optional(),
});

export const updateSettingsSchema = z.record(z.unknown());

export const createCapitalTransactionSchema = z.object({
  type: z.enum(['OPENING', 'INJECTION', 'DRAWING']),
  amount: z.number().positive(),
  method: z.enum(['cash', 'mobile', 'bank']).optional(),
  transactionDate: z.string().optional(),
  note: z.string().optional(),
});

export const createRecurringExpenseSchema = z.object({
  category: z.string().min(1),
  amount: z.number().positive(),
  frequency: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']),
  dayOfWeek: z.number().int().min(0).max(6).optional(),
  dayOfMonth: z.number().int().min(1).max(28).optional(),
  nextDate: z.string().optional(),
});

export const registerDeviceSessionSchema = z.object({
  deviceId: z.string().min(1),
});

export const createProductUnitConfigSchema = z.object({
  unitName: z.string().min(1),
  baseUnits: z.number().int().positive(),
  sellingPrice: z.number().min(0),
  minPrice: z.number().min(0).optional(),
  maxPrice: z.number().min(0).optional(),
  pricingMode: z.enum(['FIXED', 'FLUCTUATING']).optional(),
  isDefault: z.boolean().optional(),
  priceOverride: z.boolean().optional(),
});

export const createSupplierSchema = z.object({
  name: z.string().min(1).max(200),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  address: z.string().optional(),
  notes: z.string().optional(),
});

export const updateSupplierSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  address: z.string().optional(),
  notes: z.string().optional(),
});

export const createPurchaseSchema = z.object({
  supplierId: z.string().optional(),
  invoiceNo: z.string().optional(),
  items: z.array(z.object({
    productId: z.string(),
    quantity: z.number().positive(),
    unitCost: z.number().min(0),
    unitConfigId: z.string().optional(),
    baseUnits: z.number().int().positive().optional(),
    tax: z.number().min(0).optional(),
    discount: z.number().min(0).optional(),
  })).optional(),
  type: z.enum(['STOCK', 'ASSET', 'OTHER']).optional(),
  description: z.string().optional(),
  amount: z.number().min(0).optional(),
  receiveNow: z.boolean().optional(),
  paymentMethod: z.string().optional(),
  amountPaid: z.number().min(0).optional(),
  paymentDate: z.string().optional(),
  paymentReference: z.string().optional(),
  tax: z.number().min(0).optional(),
  discount: z.number().min(0).optional(),
  status: z.enum(['DRAFT', 'ORDERED']).optional(),
  dueDate: z.string().optional(),
  notes: z.string().optional(),
});

export const receivePurchaseSchema = z.object({
  items: z.array(z.object({
    productId: z.string(),
    quantity: z.number().positive(),
    unitConfigId: z.string().optional(),
    baseUnits: z.number().int().positive().optional(),
  })).optional(),
  receivedAll: z.boolean().optional(),
});

export const purchasePaymentSchema = z.object({
  amount: z.number().positive(),
  method: z.string().optional(),
  date: z.string().optional(),
  reference: z.string().optional(),
});

export const cashTransactionSchema = z.object({
  type: z.enum(['OPENING', 'SALE', 'PURCHASE', 'EXPENSE', 'WITHDRAWAL', 'DEPOSIT', 'REFUND', 'ADJUSTMENT', 'LOAN_DISBURSEMENT', 'LOAN_REPAYMENT', 'CREDIT_COLLECTION']),
  amount: z.number().positive(),
  note: z.string().optional(),
  reference: z.string().optional(),
});

export const writeOffSchema = z.object({
  amount: z.number().positive(),
  reason: z.string().optional(),
});

export const refundStatusSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED', 'COMPLETED']),
  note: z.string().optional(),
});

export const cashReversalSchema = z.object({
  reason: z.string().min(1),
});

export const auditDeleteSchema = z.object({
  reason: z.string().min(1),
});

export const auditBulkDeleteSchema = z.object({
  ids: z.array(z.string()).min(1),
  reason: z.string().min(1),
});

export const createCategorySchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().optional(),
  parentId: z.string().optional(),
});

export const updateCategorySchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().optional(),
  parentId: z.string().nullable().optional(),
});

export const bulkPriceSchema = z.object({
  scope: z.enum(['all', 'category']).optional(),
  categoryId: z.string().optional(),
  type: z.enum(['percentage', 'fixed']),
  value: z.number(),
  field: z.enum(['sellingPrice', 'costPrice']).optional(),
});

export const importProductsSchema = z.object({
  rows: z.array(z.record(z.unknown())).min(1),
});

export const uploadImageSchema = z.object({
  dataUrl: z.string().min(1),
});

export const createContactSchema = z.object({
  name: z.string().trim().min(1).max(200),
  phone: z.string().max(30).optional(),
  type: z.enum(['LENDER', 'OTHER']).optional(),
  notes: z.string().max(1000).optional(),
});
export const updateContactSchema = createContactSchema.partial();
export const createStockCountSchema = z.object({
  type: z.enum(['FULL', 'SPOT']).optional(),
  productIds: z.array(z.string()).optional(),
  note: z.string().max(1000).optional(),
});
export const updateStockCountItemsSchema = z.object({
  items: z.array(z.object({ itemId: z.string().min(1), countedQty: z.number().min(0).nullable() })).min(1),
});
