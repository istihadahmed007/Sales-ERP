export const LEAD_STAGES = [
  'New',
  'Contacted',
  'Qualified',
  'Proposal',
  'Negotiation',
  'Won',
  'Lost',
] as const;

export type LeadStage = (typeof LEAD_STAGES)[number];

export const LEAD_SOURCES = [
  'Inbound Web',
  'Trade Show',
  'Referral',
  'Cold Outreach',
  'Distributor Portal',
  'Existing Account',
] as const;

export type LeadSource = (typeof LEAD_SOURCES)[number];

export const TASK_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const CUSTOMER_TYPES = ['company', 'individual'] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export const PAYMENT_TERMS = [
  'Due on Receipt',
  'Net 15',
  'Net 30',
  'Net 45',
] as const;
export type PaymentTerms = (typeof PAYMENT_TERMS)[number];

export const QUOTE_STATUSES = [
  'Draft',
  'Sent',
  'Accepted',
  'Rejected',
  'Expired',
] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const ORDER_STATUSES = [
  'Pending',
  'Confirmed',
  'Processing',
  'Fulfilled',
  'Cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ['Unpaid', 'Partially Paid', 'Paid'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const DELIVERY_STATUSES = [
  'Not Shipped',
  'Picking & Packing',
  'In Transit',
  'Delivered',
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const INVOICE_STATUSES = [
  'Draft',
  'Unpaid',
  'Partially Paid',
  'Paid',
  'Overdue',
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const PAYMENT_METHODS = [
  'ACH / Bank Transfer',
  'Check',
  'Wire Transfer',
  'Credit Card (Offline)',
  'Cash',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface Lead {
  id: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  source: LeadSource;
  owner: string;
  estimatedValue: number;
  expectedCloseDate: string; // YYYY-MM-DD
  status: LeadStage;
  notes: string;
  nextFollowUp: string; // YYYY-MM-DD or ''
  customerId: string | null;
  archived: boolean;
  lastActivityAt: string; // ISO datetime
  createdAt: string; // ISO datetime
  updatedAt: string; // ISO datetime
}

export interface FollowUpTask {
  id: string;
  leadId: string;
  title: string;
  dueDate: string; // YYYY-MM-DD
  priority: TaskPriority;
  owner: string;
  completed: boolean;
  completedAt: string | null;
  createdAt: string;
}

export interface Customer {
  id: string;
  accountCode: string;
  type: CustomerType;
  name: string; // Primary contact name or individual name
  companyName: string; // Required for company, optional for individual
  email: string;
  phone: string;
  billingAddress: string;
  shippingAddress: string;
  paymentTerms: PaymentTerms;
  taxExempt: boolean;
  assignedRep: string;
  status: 'Active' | 'Inactive';
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  unitPrice: number;
  cost: number;
  stockQuantity: number;
  reorderLevel: number;
  active: boolean;
  updatedAt: string;
}

export type StockAdjustmentType =
  | 'Initial'
  | 'Restock'
  | 'Order Allocation'
  | 'Order Cancellation'
  | 'Manual Adjustment'
  | 'Damage / Shrinkage';

export interface StockAdjustment {
  id: string;
  productId: string;
  sku: string;
  productName: string;
  type: StockAdjustmentType;
  quantityChange: number;
  previousQuantity: number;
  newQuantity: number;
  reason: string;
  referenceId: string | null;
  performedBy: string;
  createdAt: string;
}

export interface DocumentLineItem {
  id: string;
  productId: string;
  sku: string;
  productName: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface Quote {
  id: string;
  quoteNumber: string;
  customerId: string;
  leadId: string | null;
  owner: string;
  issueDate: string; // YYYY-MM-DD
  expiryDate: string; // YYYY-MM-DD
  status: QuoteStatus;
  lineItems: DocumentLineItem[];
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  notes: string;
  convertedOrderId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SalesOrder {
  id: string;
  orderNumber: string;
  customerId: string;
  quoteId: string | null;
  quoteNumber: string | null;
  owner: string;
  orderDate: string; // YYYY-MM-DD
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  deliveryStatus: DeliveryStatus;
  lineItems: DocumentLineItem[];
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  id: string;
  invoiceId: string;
  amount: number;
  date: string; // YYYY-MM-DD
  method: PaymentMethod;
  reference: string;
  notes: string;
  recordedBy: string;
  createdAt: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  issueDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  status: InvoiceStatus;
  lineItems: DocumentLineItem[];
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  amountPaid: number;
  balanceDue: number;
  payments: PaymentRecord[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type ActivityEntityType =
  | 'lead'
  | 'customer'
  | 'quote'
  | 'order'
  | 'inventory'
  | 'invoice'
  | 'automation'
  | 'system';

export interface ActivityLogItem {
  id: string;
  entityType: ActivityEntityType;
  entityId: string;
  customerId: string | null;
  title: string;
  description: string;
  actor: string;
  createdAt: string;
}

export interface AutomationConfig {
  enableOverdueFollowUpAlert: boolean;
  enableStalledOpportunityAlert: boolean;
  stalledOpportunityDays: number;
  enableRepDueTodayNotify: boolean;
  enableHighDiscountManagerAlert: boolean;
  quoteDiscountThresholdPercent: number;
  enableLowStockAlert: boolean;
  enableCustomerReorderReminder: boolean;
  customerReorderReminderDays: number;
}

export interface ErpSettings {
  companyName: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  defaultTaxRate: number;
  reps: string[];
  currentUser: string;
  automation: AutomationConfig;
}

export interface ErpDatabase {
  version: number;
  leads: Lead[];
  followUps: FollowUpTask[];
  customers: Customer[];
  products: Product[];
  stockAdjustments: StockAdjustment[];
  quotes: Quote[];
  orders: SalesOrder[];
  invoices: Invoice[];
  activities: ActivityLogItem[];
  settings: ErpSettings;
}

export type AutomationRuleId =
  | 'overdue_followup'
  | 'stalled_opportunity'
  | 'rep_due_today'
  | 'quote_discount_threshold'
  | 'low_stock'
  | 'customer_reorder_reminder';

export type AlertSeverity = 'info' | 'warning' | 'critical';

export interface AutomationAlert {
  id: string;
  ruleId: AutomationRuleId;
  severity: AlertSeverity;
  audience: 'rep' | 'manager' | 'operations';
  targetRep?: string;
  title: string;
  description: string;
  entityType: ActivityEntityType;
  entityId: string;
  route: string;
  createdAt: string;
}
