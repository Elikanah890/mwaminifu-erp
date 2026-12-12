export interface User {
  id: string;
  username?: string;
  phone?: string;
  name: string;
  email?: string;
  role: 'SYSTEM_OWNER' | 'AGENT' | 'BUSINESS_OWNER' | 'EMPLOYEE';
}

export interface Agent {
  id: string;
  username: string;
  name: string;
  phone?: string;
  email?: string;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  _count?: { onboardedUsers: number };
  commissionEarned?: number;
  commissionPaid?: number;
  commissionPending?: number;
}

export interface PlatformStats {
  totalBusinesses: number;
  activeBusinessOwners: number;
  totalAgents: number;
  activeAgents: number;
  deactivatedAgents: number;
  totalShops: number;
  totalSubscriptions: number;
  activeSubscriptions: number;
  totalSubscriptionRevenue: number;
  monthlySubscriptionRevenue: number;
  pendingTickets: number;
}

export type RevenueGranularity = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface AdminDashboard {
  platform: {
    totalBusinessOwners: number;
    activeBusinessOwners: number;
    totalAgents: number;
    activeAgents: number;
    deactivatedAgents: number;
    totalShops: number;
    activeSubscriptions: number;
    totalSubscriptions: number;
  };
  money: {
    totalRevenue: number;
    monthlyRevenue: number;
    commissionsPaid: number;
    netIncome: number;
  };
  revenueTrend: { granularity: RevenueGranularity; points: Array<{ date: string; revenue: number }> };
  actionRequired: {
    expiringSoon: number;
    gracePeriod: number;
    pendingPaymentShops: number;
    pendingPayouts: number;
    failedPayments: number;
  };
  breakdown: { basic: number; premium: number; monthly: number; weekly: number; daily: number; yearly: number };
  health: { active: number; grace: number; lapsed: number; pendingPayment: number; total: number; churnRate: number };
  recentActivity: Array<{ id: string; type: string; title: string; subtitle: string; at: string }>;
  generatedAt: string;
}

export interface AgentStats {
  totalBusinesses: number;
  activeBusinesses: number;
  inactiveBusinesses: number;
  pendingBusinesses: number;
  lapsedBusinesses: number;
  totalShops: number;
  totalCustomers: number;
  businessesThisMonth: number;
  businessesThisYear: number;
  shopsThisMonth: number;
  shopsThisYear: number;
  commissionEarned?: number;
  commissionPaid?: number;
  commissionPending?: number;
  commissionThisMonth?: number;
  agentCode?: string;
}

export interface AgentBusiness {
  id: string;
  name: string;
  // Spec 12.2 — Agents never receive owner phone/email.
  isActive: boolean;
  isPinSet: boolean;
  billingStatus?: 'PENDING_PAYMENT' | 'ACTIVE' | 'GRACE' | 'LAPSED';
  createdAt: string;
  agentId: string;
  ownedShops: Array<{
    id: string;
    name: string;
    address: string | null;
    isArchived: boolean;
    createdAt: string;
    _count?: { employees: number; products: number; sales: number };
    subscriptions?: Array<{ status: string; isActive: boolean; endDate: string | null; payments?: Array<{ id: string }> }>;
  }>;
  _count: {
    ownedShops: number;
    sales: number;
  };
  lastActivity?: string | null;
}

export interface AgentPortalListQuery {
  [key: string]: string | undefined;
  page?: string;
  limit?: string;
  search?: string;
  status?: string;
  sortBy?: string;
  sortOrder?: string;
  from?: string;
  to?: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  activeCount?: number;
}

export interface AgentDetail extends Agent {
  onboardedUsers: Array<{ id: string; name: string; phone: string | null; isActive: boolean; createdAt: string }>;
  commissions?: Array<{ id: string; amount: number; status: string; createdAt: string; owner?: { name: string } | null; payout?: { reference?: string | null } | null; payment?: { amount?: number; subscription?: { plan?: string } | null } | null }>;
  payouts?: Array<{ id: string; amount: number; method: string; reference?: string | null; status: string; createdAt: string }>;
  stats: { onboardedUsers: number; activeUsers: number; transactions: number; revenue: number; commissionEarned?: number; commissionPaid?: number; commissionPending?: number };
}

export interface BusinessOwner {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  isActive: boolean;
  isPinSet: boolean;
  lastLoginAt?: string | null;
  createdAt: string;
  agent?: { id: string; name: string; username: string } | null;
  _count?: { ownedShops: number; sales: number };
}

export interface ShopSummary {
  id: string;
  name: string;
  address?: string | null;
  isArchived: boolean;
  createdAt: string;
  _count?: { sales: number; products: number; employees: number };
}

export interface BusinessOwnerDetail extends BusinessOwner {
  _count: { ownedShops: number; sales: number };
  ownedShops: ShopSummary[];
  stats: { revenue: number; transactions: number; expenses: number; outstandingCredit: number; subscriptions: unknown[] };
}

export interface Business {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  isActive: boolean;
  agentName?: string | null;
  shopCount: number;
  lastLoginAt?: string | null;
  createdAt: string;
  ownedShops?: Array<{ id: string; name: string; createdAt: string }>;
}

export interface Shop {
  id: string;
  ownerId: string;
  name: string;
  address?: string | null;
  businessCategory?: string | null;
  region?: string | null;
  district?: string | null;
  ward?: string | null;
  street?: string | null;
  isArchived: boolean;
  currency: string;
  receiptHeader?: string | null;
  receiptFooter?: string | null;
  createdAt: string;
  owner?: { id: string; name: string; phone?: string; email?: string };
  _count?: { sales: number; products: number; employees: number };
}

export interface ShopDetail extends Omit<Shop, '_count'> {
  owner: { id: string; name: string; phone?: string; email?: string };
  _count: { products: number; sales: number; expenses: number; loans: number; customers: number };
  employees: Array<{ id: string; role: string; user: { id: string; name: string; phone: string | null } }>;
  stats: {
    revenue: number;
    transactions: number;
    expenses: number;
    outstandingCredit: number;
    subscription?: { id: string; plan: string; status: string; isActive: boolean; endDate?: string | null } | null;
  };
}

export interface Employee {
  id: string;
  userId: string;
  shopId: string;
  role: string;
  permissions: string[];
  isActive: boolean;
  createdAt: string;
  user?: { id: string; name: string; phone?: string; email?: string; isActive: boolean; lastLoginAt?: string | null };
  shop?: { id: string; name: string };
}

export type SaleStatus = 'COMPLETED' | 'SUSPENDED' | 'REFUNDED' | 'VOIDED';

export interface Sale {
  id: string;
  shopId: string;
  userId: string;
  customerId?: string | null;
  saleDate: string;
  totalAmount: number;
  discount: number;
  taxAmount: number;
  grandTotal: number;
  status: SaleStatus;
  paymentMethod?: string | null;
  receiptNumber?: string | null;
  shop?: { id: string; name: string };
  user?: { id: string; name: string };
  customer?: { id: string; name: string } | null;
  _count?: { items: number };
}

export interface SaleItem {
  id: string;
  productId: string;
  product: { id: string; name: string; sku?: string | null };
  quantity: number;
  unitPrice: number;
  discount: number;
  total: number;
  unit?: string | null;
}

export interface SaleDetail extends Omit<Sale, '_count'> {
  items: SaleItem[];
  paymentDetails: Array<{ method: string; amount: number }>;
  shop: { id: string; name: string; currency: string };
  user: { id: string; name: string; phone?: string };
  customer?: { id: string; name: string; phone?: string } | null;
  creditPayments: unknown[];
}

export interface RevenueData {
  summary: {
    grossRevenue: number;
    refunds: number;
    voids: number;
    netRevenue: number;
    orders: number;
    expenses: number;
    outstandingCredit: number;
  };
  byShop: Array<{ shopId: string; shopName: string; revenue: number; orders: number }>;
  byMethod: Array<{ method: string; amount: number; count: number }>;
  daily: Array<{ date: string; orders: number; revenue: number }>;
}

export interface ActivityLog {
  id: string;
  action: string;
  details: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
  saleId?: string | null;
  createdAt: string;
  user?: { id: string; name: string; username?: string | null; role: string };
  shop?: { id: string; name: string } | null;
}

export interface AdminNotification {
  id: string;
  title: string;
  body: string;
  type?: string | null;
  isRead: boolean;
  isSent: boolean;
  createdAt: string;
  user?: { id: string; name: string; phone?: string } | null;
  shop?: { id: string; name: string } | null;
}

export type TicketStatus = 'OPEN' | 'RESOLVED' | 'CLOSED';
export type TicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export interface SupportTicket {
  id: string;
  subject: string;
  message: string;
  status: TicketStatus;
  priority: TicketPriority;
  resolvedAt?: string | null;
  createdAt: string;
  user?: { id: string; name: string; phone?: string } | null;
  shop?: { id: string; name: string } | null;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  description?: string | null;
  price: number;
  billingCycle: string;
  features: string[];
  limits: Record<string, unknown>;
  isActive: boolean;
  isDefault?: boolean;
  displayOrder?: number;
  createdAt: string;
}

export interface ShopSubscription {
  id: string;
  plan: string;
  status: string;
  isActive: boolean;
  startDate: string;
  endDate?: string | null;
  shop?: { id: string; name: string; isArchived: boolean; owner: { id: string; name: string; phone?: string } };
}

export interface DemoAccounts {
  accounts: Array<{
    id: string;
    label: string;
    lastUsed: string | null;
    status: string;
  }>;
}

export interface AgentDetail extends Agent {
  onboardedUsers: Array<{
    id: string;
    name: string;
    phone: string | null;
    isActive: boolean;
    createdAt: string;
  }>;
  stats: {
    onboardedUsers: number;
    activeUsers: number;
    transactions: number;
    revenue: number;
    commissionEarned?: number;
    commissionPaid?: number;
    commissionPending?: number;
  };
}

export interface AgentProfile {
  id: string;
  username: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: { onboardedUsers: number };
  stats?: { onboardedBusinesses: number; totalShops: number };
}

export interface Subscription {
  id: string;
  shopId: string;
  plan: string;
  status: string;
  billingCycle?: string;
  planConfig?: SubscriptionPlan | null;
  payments?: Array<{ id: string; amount: number; status: string; paidAt?: string | null }>;

  startDate: string;
  endDate?: string | null;
  isActive: boolean;
  createdAt: string;
  shop?: {
    id: string;
    name: string;
    isArchived: boolean;
    owner: { id: string; name: string; phone?: string | null };
  };
}

export interface RegionRow {
  region: string;
  shops: number;
  owners: number;
  revenue: number;
  agents: number;
}

export type AdminSettings = Record<string, unknown>;

export interface OwnersReportData {
  summary: {
    totalOwners: number;
    activeOwners: number;
    totalRevenue: number;
    totalTransactions: number;
  };
  data: Array<{
    ownerId: string;
    name: string;
    phone?: string | null;
    email?: string | null;
    isActive: boolean;
    agentName?: string | null;
    shops: number;
    transactions: number;
    revenue: number;
    lastLoginAt?: string | null;
    createdAt: string;
  }>;
}

// ---------------------------------------------------------------------------
// Business Owner / Employee domain types
// ---------------------------------------------------------------------------

export interface Category {
  id: string;
  shopId: string;
  name: string;
  description?: string | null;
  icon?: string | null;
  parentId?: string | null;
  parent?: { id: string; name: string } | null;
  children?: Array<Category & { _count?: { products: number } }>;
  isDefault?: boolean;
  isArchived?: boolean;
  _count?: { products: number };
}

export interface ShopProductPrice {
  id: string;
  shopId: string;
  productId: string;
  unitKey: string;
  sellingPrice: number;
  minPrice?: number | null;
  maxPrice?: number | null;
}

export interface Product {
  id: string;
  shopId: string;
  name: string;
  sku?: string | null;
  categoryId?: string | null;
  category?: { id?: string; name: string } | null;
  supplier?: string | null;
  brand?: string | null;
  costPrice: number;
  sellingPrice: number;
  minPrice?: number | null;
  maxPrice?: number | null;
  maxDiscountPercent?: number;
  maxDiscountType?: string;
  maxDiscountValue?: number;
  hasExpiry?: boolean;
  expiryDate?: string | null;
  expiryWarnDays?: number;
  reorderLevel: number;
  stockQuantity: number;
  unit: string;
  baseUnitStock?: number;
  baseUnitName?: string;
  unitConfigs?: ProductUnitConfig[];
  shopPrices?: ShopProductPrice[];
  barcode?: string | null;
  isActive: boolean;
  isService?: boolean;
  createdAt?: string;
}

export interface Customer {
  id: string;
  shopId: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  notes?: string | null;
  outstandingBalance: number;
  totalCreditGiven: number;
  totalRepaid: number;
  creditLimit?: number;
  isBlacklisted?: boolean;
  status?: string;
  isArchived: boolean;
  createdAt: string;
}

export interface SaleListItem {
  id: string;
  shopId: string;
  saleDate: string;
  totalAmount: number;
  discount: number;
  taxAmount: number;
  grandTotal: number;
  status: 'COMPLETED' | 'SUSPENDED' | 'REFUNDED' | 'VOIDED';
  canVoid?: boolean;
  paymentMethod?: string | null;
  receiptNumber?: string | null;
  user?: { id?: string; name: string } | null;
  customer?: { id?: string; name: string } | null;
  items?: Array<{ id?: string; productId?: string; quantity: number; unitPrice: number; total: number; product?: { name: string } }>;
}

export interface ExpenseCategory {
  id: string;
  value: string;
  nameEn: string;
  nameSw: string;
  isDefault: boolean;
}

export interface Expense {
  id: string;
  shopId: string;
  category: string;
  amount: number;
  description?: string | null;
  expenseDate: string;
  receiptUrl?: string | null;
  paymentMethod?: string | null;
  approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
  user?: { name: string } | null;
}

export interface Loan {
  id: string;
  shopId: string;
  lender: string;
  amount: number;
  interestRate: number;
  dueDate?: string | null;
  remainingBalance: number;
  status: 'ACTIVE' | 'PAID' | 'DEFAULTED';
  notes?: string | null;
  createdAt: string;
  _count?: { repayments: number };
  repayments?: Array<{ id: string; amount: number; repaymentDate: string; method: string }>;
}

export interface EmployeeRow {
  id: string;
  userId: string;
  shopId: string;
  role: string;
  permissions: string[];
  isActive: boolean;
  createdAt: string;
  user?: { id: string; name: string; phone?: string | null; email?: string | null; isActive: boolean };
  shop?: { id: string; name: string };
}

export interface Shift {
  id: string;
  userId: string;
  shopId: string;
  openingCashBalance: number;
  countedCash?: number | null;
  expectedCash?: number | null;
  discrepancy?: number | null;
  discrepancyNote?: string | null;
  discrepancyDecision?: string | null;
  discrepancyDecidedBy?: string | null;
  discrepancyDecidedAt?: string | null;
  isActive: boolean;
  startedAt: string;
  closedAt?: string | null;
}

export interface TopProduct {
  productId?: string;
  name: string;
  quantity: number;
  revenue: number;
  profit: number;
  trend: number | null;
}

export interface DashboardComparisons {
  sales: { yesterday: number | null; week: number | null };
  profit: { yesterday: number | null; week: number | null };
  expenses: { yesterday: number | null; week: number | null };
  cash: { week: number | null };
  credit: { week: number | null };
  stock: { week: number | null };
  loans: { week: number | null };
}

export interface MonthGlance {
  sales: number;
  profit: number;
  topCustomer: string | null;
  topCustomerAmount: number;
  bestProduct: string | null;
  bestProductQuantity: number;
}

export interface ShopDashboard {
  monthStockLoss?: number;
  expiringSoon?: number;
  businessAssets?: number;
  todaySales: number;
  todayProfit: number;
  todayGrossProfit?: number;
  todayCogs?: number;
  todayExpenses?: number;
  transactionsToday?: number;
  cashInHand: number;
  mobileMoneyReceived: number;
  creditGivenToday: number;
  expensesToday: number;
  lowStockItems: number;
  outstandingCredit?: number;
  stockValue?: number;
  stockItems?: number;
  pendingOrders: number;
  totalCustomers: number;
  activeLoans: number;
  subscriptionStatus: string;
  lastSyncStatus: string;
  salesTrend: Array<{ date: string; total: number }>;
  topProducts: TopProduct[];
  actionItems?: Array<{ type: string; label: string; count: number; severity: string }>;
  // Spec 8.6 / 8.6a — business valuation, cash and comparisons
  cashBalance?: number;
  customerCreditReceivable?: number;
  businessLoansOutstanding?: number;
  supplierPayables?: number;
  netBusinessValue?: number;
  valuationTrend?: Array<{ date: string; total: number; iso?: string }>;
  comparisons?: DashboardComparisons;
  monthGlance?: MonthGlance;
  range?: string;
}

export interface SalesReport {
  summary: { totalSales: number; totalItems: number; averageTicket: number; totalTransactions: number };
  data: SaleListItem[];
}

export interface InventoryReport {
  summary: { totalValue: number; totalRetailValue: number; totalItems: number; totalProducts: number };
  data: Array<{ name: string; sku?: string | null; costPrice: number; sellingPrice: number; stockQuantity: number }>;
}

export interface ProfitReport {
  summary: { totalRevenue: number; totalDiscounts: number; totalExpenses: number; totalStockLosses?: number; cogs?: number; grossProfit?: number; netProfit?: number; estimatedProfit: number };
  expensesByCategory: Array<{ category: string; total: number }>;
}

export interface CreditReport {
  summary: { totalOutstanding: number; customersWithDebt: number };
  data: Customer[];
}

export interface LoansReport {
  summary: { totalBorrowed: number; totalOutstanding: number; totalRepaid: number; totalLoans: number };
  data: Loan[];
}

export interface CashFlowReport {
  summary: { totalInflow: number; totalOutflow: number; netCashFlow: number; creditCollections: number };
}

export interface PaymentMethodsReport {
  data: Record<string, number>;
}

export interface ShopSettings {
  id?: string;
  shopId: string;
  currency?: string;
  language?: string;
  receiptHeader?: string | null;
  receiptFooter?: string | null;
  taxNumber?: string | null;
  expiryAlertDays?: string | null;
}

export interface OwnerCapitalTransaction {
  id: string;
  shopId: string;
  userId: string;
  type: string;
  amount: number;
  method?: string | null;
  note?: string | null;
  transactionDate?: string;
  createdAt: string;
  user?: { name: string };
}

export interface CapitalSummary {
  openings: number;
  injections: number;
  drawings: number;
  net: number;
  hasOpening: boolean;
  openingStock?: number;
}

export interface RecurringExpense {
  id: string;
  shopId: string;
  category: string;
  amount: number;
  frequency: string;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  nextDate: string;
  isActive: boolean;
  createdAt: string;
}

export interface ProductUnitConfig {
  id: string;
  productId: string;
  unitName: string;
  baseUnits: number;
  sellingPrice: number;
  minPrice?: number | null;
  maxPrice?: number | null;
  pricingMode: string;
  isDefault: boolean;
  createdAt: string;
}

export interface DeviceUser {
  id: string;
  name: string;
  phone?: string | null;
  role: string;
}

export interface Supplier {
  id: string;
  shopId: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  notes?: string | null;
  createdAt: string;
  _count?: { products: number; purchases: number };
}

export interface Purchase {
  id: string;
  shopId: string;
  supplierId?: string | null;
  supplier?: { id: string; name: string; phone?: string | null } | null;
  date: string;
  invoiceNo?: string | null;
  items: Array<{ productId: string; quantity: number; unitCost: number; tax?: number; discount?: number; receivedQuantity?: number }>;
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
  amountPaid: number;
  returnedValue: number;
  status: 'DRAFT' | 'ORDERED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CANCELLED';
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID';
  dueDate?: string | null;
  createdAt: string;
}

export interface ReturnablePurchaseLine {
  productId: string;
  name?: string;
  unitCost: number;
  unitName?: string;
  unitConfigId?: string;
  baseUnits?: number;
  receivedQuantity: number;
  returnedQuantity: number;
  remainingQuantity: number;
  remainingBaseUnits: number;
}

export interface ReturnablePurchase {
  purchase: {
    id: string;
    invoiceNo?: string | null;
    date: string;
    status: string;
    total: number;
    amountPaid: number;
    returnedValue: number;
    supplier?: { id: string; name: string } | null;
  };
  items: ReturnablePurchaseLine[];
}

export interface SupplierReturn {
  id: string;
  reference: string;
  purchaseId: string;
  supplierId?: string | null;
  reason: string;
  totalValue: number;
  creditAmount: number;
  refundStatus: 'NONE' | 'PENDING' | 'SETTLED';
  createdAt: string;
  purchase?: { id: string; invoiceNo?: string | null } | null;
  supplier?: { id: string; name: string } | null;
  items?: Array<{ productId: string; name: string; quantity: number; baseUnits: number; unitCost: number; total: number }>;
  remainingPayable?: number;
}

export interface StockMovement {
  id: string;
  shopId: string;
  productId: string;
  product?: { id: string; name: string; sku?: string | null };
  type: string;
  quantity: number;
  balanceAfter: number;
  reference?: string | null;
  reason?: string | null;
  user?: { name: string } | null;
  createdAt: string;
}

export interface CashTransactionContext {
  kind: 'SALE' | 'SALE_VOID' | 'PURCHASE' | 'LOAN_REPAYMENT' | 'LOAN_RECEIVED' | 'CREDIT_PAYMENT' | 'OWNER';
  reference?: string | null;
  customerName?: string | null;
  supplierName?: string | null;
  lender?: string | null;
  productNames?: string[];
  ownerType?: 'OPENING' | 'INJECTION' | 'DRAWING' | string;
  method?: string | null;
  note?: string | null;
}

export interface CashTransaction {
  id: string;
  shopId: string;
  type: string;
  method?: string | null;
  amount: number;
  reference?: string | null;
  note?: string | null;
  user?: { name: string } | null;
  context?: CashTransactionContext | null;
  createdAt: string;
}

export interface CashSummary {
  openingBalance: number;
  totalIn: number;
  totalOut: number;
  closingBalance: number;
  transactionCount: number;
  accounts?: { drawer: number; mpesa: number; mixx: number; bank: number; other: number; total: number };
}

export interface ReceivablesAging {
  summary: { totalOutstanding: number; buckets: Record<string, number>; customersWithDebt: number };
  data: Array<{
    customerId: string;
    name: string;
    phone?: string | null;
    outstandingBalance: number;
    creditLimit: number;
    isBlacklisted: boolean;
    bucket: string;
  }>;
}

export interface PayablesReport {
  totalPayable: number;
  count: number;
  items: Array<{
    purchaseId: string;
    invoiceNo?: string | null;
    supplier: string;
    date: string;
    dueDate?: string | null;
    total: number;
    amountPaid: number;
    balance: number;
    status: string;
  }>;
}

export interface StockValuation {
  totalCost: number;
  totalRetail: number;
  totalItems: number;
  totalProducts: number;
  potentialProfit: number;
}

export interface EmployeeDashboard {
  shiftStatus: 'OPEN' | 'CLOSED';
  activeShift?: Shift | null;
  todaySales: number;
  transactions: number;
  itemsSold: number;
  averageSale: number;
  recentSales: Array<{
    id: string;
    saleDate: string;
    grandTotal: number;
    receiptNumber?: string | null;
    paymentMethod?: string | null;
    status?: string;
    customer?: { name: string } | null;
    items?: Array<{
      id?: string;
      quantity: number;
      unitPrice?: number;
      total?: number;
      product?: { name: string } | null;
    }>;
  }>;
}

export type ReportPeriod =
  | 'today'
  | 'yesterday'
  | 'week'
  | 'lastWeek'
  | 'last7'
  | 'last30'
  | 'month'
  | 'lastMonth'
  | 'year'
  | 'lastYear'
  | 'custom';

export interface ProductAnalysisRow {
  productId: string;
  name: string;
  category: string;
  quantity: number;
  revenue: number;
  cogs: number;
  profit: number;
  margin: number;
  share: number;
  trendPct: number;
}

export interface SalesAnalytics {
  period: ReportPeriod;
  range: { from: string; to: string };
  summary: {
    totalRevenue: number;
    totalTransactions: number;
    totalItems: number;
    averageSale: number;
    totalCustomers: number;
    totalDiscounts: number;
    netSales: number;
  };
  trend: Array<{ date: string; revenue: number }>;
  paymentMethods: Array<{ method: string; amount: number }>;
  perProduct: ProductAnalysisRow[];
  perCategory: Array<{ category: string; quantity: number; revenue: number; profit: number }>;
}

export interface InventoryAnalytics {
  summary: {
    totalProducts: number;
    totalItems: number;
    totalValue: number;
    totalRetailValue: number;
    lowStockCount: number;
    outOfStockCount: number;
  };
  perProduct: Array<{
    productId: string;
    name: string;
    sku?: string | null;
    category: string;
    stock: number;
    costPrice: number;
    sellingPrice: number;
    reorderLevel: number;
    value: number;
    status: 'GOOD' | 'LOW' | 'OUT';
  }>;
  byCategory: Array<{ category: string; value: number; items: number; products: number }>;
}

export interface ProfitAnalytics {
  period: ReportPeriod;
  summary: {
    totalRevenue: number;
    totalDiscounts: number;
    cogs: number;
    grossProfit: number;
    totalExpenses: number;
    totalStockLosses?: number;
    netProfit: number;
    grossMargin: number;
    netMargin: number;
  };
  trend: Array<{ date: string; revenue: number }>;
  perProduct: ProductAnalysisRow[];
  perCategory: Array<{ category: string; revenue: number; profit: number }>;
  expensesByCategory: Array<{ category: string; total: number }>;
}

export interface ValuationAnalytics {
  summary: {
    stockValue: number;
    cashBalance: number;
    creditReceivable: number;
    loansOutstanding: number;
    supplierPayables: number;
    totalAssets: number;
    totalLiabilities: number;
    net: number;
  };
  assets: Array<{ name: string; label: string; amount: number }>;
  liabilities: Array<{ name: string; label: string; amount: number }>;
}

export interface AuditLogEntry {
  id: string;
  shopId: string;
  action: string;
  entity?: string | null;
  entityId?: string | null;
  oldValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: string;
  user?: { name: string } | null;
}

export interface RefundItem {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
  unit?: string;
}

export interface Refund {
  id: string;
  shopId: string;
  saleId: string;
  userId: string;
  customerId?: string | null;
  refundNumber?: string | null;
  items: RefundItem[];
  amount: number;
  reason?: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'COMPLETED';
  approvedBy?: string | null;
  approvedAt?: string | null;
  notes?: string | null;
  createdAt: string;
  sale?: { receiptNumber?: string | null; grandTotal: number } | null;
  customer?: { id: string; name: string; phone?: string | null } | null;
  user?: { id?: string; name: string } | null;
}

export interface CustomerProfile {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  notes?: string | null;
  outstandingBalance: number;
  totalCreditGiven: number;
  totalRepaid: number;
  creditLimit: number;
  isBlacklisted: boolean;
  status: string;
  financialSummary: {
    totalPurchases: number;
    totalPaid: number;
    outstandingBalance: number;
    creditLimit: number;
    availableCredit: number;
    purchaseCount: number;
  };
  recentSales: Array<{
    id: string;
    receiptNumber?: string | null;
    grandTotal: number;
    paymentMethod?: string | null;
    saleDate: string;
    status: string;
    items?: Array<{
      quantity?: number | null;
      total?: number | null;
      unit?: string | null;
      unitName?: string | null;
      product?: { name?: string | null } | null;
    }>;
  }>;
  recentPayments: Array<{ id: string; amount: number; paymentDate: string; method: string; notes?: string | null; receiptNumber?: string | null; reference?: string | null }>;
  ledger: Array<{ id: string; type: string; amount: number; balanceAfter: number; description?: string | null; createdAt: string; receiptNumber?: string | null; reference?: string | null }>;
}

export interface EmployeeActivitySummary {
  totalSales: number;
  transactions: number;
  itemsSold: number;
  shifts: number;
  totalDiscrepancy: number;
}

export interface EmployeeActivityResult {
  period: ReportPeriod;
  range: { from: string; to: string };
  summary: EmployeeActivitySummary;
  sales: SaleListItem[];
  shifts: Shift[];
  activeShift?: Shift | null;
  activeShiftSales?: { total: number; transactions: number } | null;
}

export interface FinanceOverview {
  period: string;
  range: { from: string; to: string };
  summary: {
    revenue: number;
    cogs?: number;
    grossProfit?: number;
    expenses: number;
    netProfit: number;
    grossMargin?: number;
    netMargin?: number;
    cashBalance: number;
    receivables: number;
    payables: number;
    outstandingLoans: number;
  };
}

export interface Contact {
  id: string;
  shopId: string;
  name: string;
  phone?: string | null;
  type: 'LENDER' | 'OTHER';
  notes?: string | null;
  isArchived?: boolean;
  createdAt?: string;
  expenseCount?: number;
  totalPaid?: number;
}

export interface LenderSummary {
  name: string;
  phone?: string | null;
  contactId?: string | null;
  loanCount: number;
  totalBorrowed: number;
  totalOutstanding: number;
  totalRepaid: number;
  lastLoanAt?: string | null;
}

export interface StockCountRow {
  id: string;
  type: 'FULL' | 'SPOT' | string;
  status: 'COUNTING' | 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  note?: string | null;
  countedBy?: string | null;
  approvedBy?: string | null;
  createdAt: string;
  submittedAt?: string | null;
  decidedAt?: string | null;
  itemCount: number;
  countedItems: number;
  shortageValue: number;
  surplusValue: number;
}

export interface StockCountItem {
  id: string;
  countId: string;
  productId: string;
  productName: string;
  systemQty: number;
  countedQty?: number | null;
  unitCost: number;
  varianceQty?: number | null;
  varianceValue?: number | null;
}

export interface StockCountDetail {
  id: string;
  shopId: string;
  type: string;
  status: string;
  note?: string | null;
  countedBy?: string | null;
  approvedBy?: string | null;
  createdAt: string;
  submittedAt?: string | null;
  decidedAt?: string | null;
  items: StockCountItem[];
}

export interface ReorderSuggestion {
  id: string;
  name: string;
  unit?: string | null;
  stock: number;
  reorderLevel: number;
  costPrice: number;
  sellingPrice: number;
  lastSupplierId?: string | null;
  lastSupplierName?: string | null;
  lastUnitCost: number;
  averageUnitCost: number;
  lastPurchaseDate?: string | null;
  suggestedQty: number;
  estimatedCost: number;
}

export interface PeopleOptions {
  employees: Array<{ id: string; name: string; role?: string }>;
  suppliers: Array<{ id: string; name: string }>;
  contacts: Array<{ id: string; name: string; type: string }>;
  customers: Array<{ id: string; name: string }>;
}
