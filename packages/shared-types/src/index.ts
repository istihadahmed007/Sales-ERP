export type DependencyState = 'up' | 'down' | 'unconfigured';

export interface DependencyHealth {
  status: DependencyState;
  latencyMs: number | null;
  detail: string;
}

export interface HealthStatusResponse {
  status: 'ok' | 'degraded';
  service: 'salesflow-api';
  version: string;
  environment: string;
  timestamp: string;
  dependencies: {
    postgres: DependencyHealth;
    redis: DependencyHealth;
  };
}

export interface WorkerPingResponse {
  queued: boolean;
  jobId: string;
  queue: 'system-health';
  requestedAt: string;
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  requestId?: string;
  fieldErrors?: Record<string, string[]>;
}

export interface PaginatedMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: PaginatedMeta;
}

export type RoleScope = 'COMPANY' | 'BRANCH' | 'OWN';

export const SYSTEM_ROLES = [
  'Owner',
  'Admin',
  'Sales',
  'Inventory',
  'Accountant',
] as const;
export type SystemRoleName = (typeof SYSTEM_ROLES)[number];

export const ERP_MODULE_KEYS = [
  'companies',
  'auth-hr',
  'crm',
  'contacts',
  'partners',
  'sales',
  'invoicing',
  'catalog',
  'inventory',
  'automation',
  'email',
  'reports',
  'integrations',
] as const;

export type ErpModuleKey = (typeof ERP_MODULE_KEYS)[number];

// ---------------------------------------------------------------------------
// ERP Domain Enums & Contracts (Zero Demo Data)
// ---------------------------------------------------------------------------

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
  'Google Contacts',
  'CSV Import',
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

export type ContactSource =
  | 'MANUAL'
  | 'GOOGLE_CONTACTS'
  | 'CSV_IMPORT'
  | 'CRM_MIGRATION';

export interface Contact {
  id: string;
  companyId: string;
  fullName: string;
  companyName: string | null;
  jobTitle: string | null;
  email: string | null;
  emailNormalized: string | null;
  phone: string | null;
  phoneNormalized: string | null;
  address: string | null;
  notes: string | null;
  source: ContactSource;
  googleResourceName: string | null;
  manuallyEditedFields: string[];
  marketingOptIn: boolean;
  unsubscribedAt: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
  linkedCustomerId?: string | null;
  linkedLeadCount?: number;
}

export interface Lead {
  id: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  source: LeadSource;
  owner: string;
  ownerUserId?: string | null;
  contactId?: string | null;
  estimatedValue: number;
  expectedCloseDate: string; // YYYY-MM-DD
  status: LeadStage;
  notes: string;
  nextFollowUp: string; // YYYY-MM-DD or ''
  customerId: string | null;
  archived: boolean;
  marketingOptIn: boolean;
  unsubscribedAt: string | null;
  manuallyEditedFields?: string[];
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
  contactId?: string | null;
  type: CustomerType;
  name: string;
  companyName: string;
  email: string;
  phone: string;
  billingAddress: string;
  shippingAddress: string;
  paymentTerms: PaymentTerms;
  taxExempt: boolean;
  assignedRep: string;
  assignedUserId?: string | null;
  status: 'Active' | 'Inactive';
  marketingOptIn: boolean;
  unsubscribedAt: string | null;
  manuallyEditedFields?: string[];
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
  contactId?: string | null;
  leadId: string | null;
  owner: string;
  issueDate: string;
  expiryDate: string;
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
  contactId?: string | null;
  quoteId: string | null;
  quoteNumber: string | null;
  owner: string;
  orderDate: string;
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
  date: string;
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
  contactId?: string | null;
  issueDate: string;
  dueDate: string;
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
  | 'contact'
  | 'quote'
  | 'order'
  | 'inventory'
  | 'invoice'
  | 'email'
  | 'automation'
  | 'integration'
  | 'system';

export interface ActivityLogItem {
  id: string;
  entityType: ActivityEntityType;
  entityId: string;
  customerId: string | null;
  contactId?: string | null;
  title: string;
  description: string;
  actor: string;
  createdAt: string;
}

export interface AutomationConfig {
  autoSendCustomerEmailsApproved: boolean;
  approvedAt: string | null;
  enableNewLeadNotification: boolean;
  newLeadAutoEmail: boolean;
  enableOverdueFollowUpAlert: boolean;
  enableStalledOpportunityAlert: boolean;
  stalledOpportunityDays: number;
  enableRepDueTodayNotify: boolean;
  followUpAutoEmail: boolean;
  enableQuoteFollowUpAlert: boolean;
  quoteFollowUpDays: number;
  quoteFollowUpAutoEmail: boolean;
  enableHighDiscountManagerAlert: boolean;
  quoteDiscountThresholdPercent: number;
  enableLowStockAlert: boolean;
  enableCustomerReorderReminder: boolean;
  customerReorderReminderDays: number;
  reorderAutoEmail: boolean;
  enableInvoiceDueReminder: boolean;
  invoiceDueSoonDays: number;
  enableOverdueInvoiceNotification: boolean;
  invoiceOverdueAutoEmail: boolean;
  enablePaymentConfirmation: boolean;
  paymentConfirmationAutoEmail: boolean;
  lastEvaluatedAt?: string | null;
}

export interface TeamMemberSummary {
  membershipId: string;
  userId: string;
  email: string;
  fullName: string;
  roleName: SystemRoleName;
  status: 'INVITED' | 'ACTIVE' | 'SUSPENDED';
  jobTitle: string | null;
}

export interface ErpSettings {
  companyId: string;
  companyName: string;
  legalName: string;
  taxId: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  currency: string;
  timezone: string;
  defaultTaxRate: number;
  defaultPaymentTerms: PaymentTerms;
  reps: string[];
  teamMembers: TeamMemberSummary[];
  currentUser: string;
  currentUserRole: SystemRoleName;
  automation: AutomationConfig;
}

export type AutomationRuleId =
  | 'new_lead'
  | 'overdue_followup'
  | 'stalled_opportunity'
  | 'rep_due_today'
  | 'quote_followup'
  | 'quote_discount_threshold'
  | 'low_stock'
  | 'customer_reorder_reminder'
  | 'invoice_due_soon'
  | 'invoice_overdue'
  | 'payment_confirmation';

export type AlertSeverity = 'info' | 'warning' | 'critical';

export interface AutomationAlert {
  id: string;
  ruleId: AutomationRuleId;
  severity: AlertSeverity;
  audience: 'rep' | 'manager' | 'operations' | 'finance';
  targetRep?: string;
  title: string;
  description: string;
  entityType: ActivityEntityType;
  entityId: string;
  route: string;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Integrations, Email, Templates, and Automation Execution Contracts
// ---------------------------------------------------------------------------

export type IntegrationProvider = 'GOOGLE_CONTACTS' | 'GMAIL' | 'SMTP';
export type IntegrationStatus =
  | 'NOT_CONFIGURED'
  | 'DISCONNECTED'
  | 'CONNECTED'
  | 'NEEDS_REAUTH'
  | 'ERROR';

export interface IntegrationConnectionSummary {
  provider: IntegrationProvider;
  configuredInEnv: boolean;
  status: IntegrationStatus;
  accountEmail: string | null;
  displayName: string | null;
  scopes: string[];
  lastVerifiedAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  smtpConfig?: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    fromEmail: string;
    fromName: string;
    hasPassword: boolean;
  };
}

export interface SyncLogSummary {
  id: string;
  provider: 'GOOGLE_CONTACTS' | 'CSV_IMPORT';
  status: 'RUNNING' | 'SUCCEEDED' | 'FAILED';
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  conflictCount: number;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export type EmailTemplateCategory =
  | 'WELCOME'
  | 'FOLLOW_UP'
  | 'QUOTE'
  | 'ORDER'
  | 'PAYMENT'
  | 'INVOICE_OVERDUE'
  | 'REORDER'
  | 'CUSTOM';

export interface EmailTemplate {
  id: string;
  key: string;
  name: string;
  category: EmailTemplateCategory;
  subject: string;
  bodyHtml: string;
  bodyText: string;
  isSystem: boolean;
  active: boolean;
  updatedAt: string;
}

export type EmailDeliveryStatus =
  | 'DRAFT'
  | 'SCHEDULED'
  | 'QUEUED'
  | 'SENDING'
  | 'SENT'
  | 'FAILED'
  | 'CANCELLED';

export type EmailAttachmentType = 'NONE' | 'QUOTE_PDF' | 'INVOICE_PDF';

export interface EmailMessageSummary {
  id: string;
  provider: 'GMAIL' | 'SMTP';
  status: EmailDeliveryStatus;
  fromEmail: string;
  toEmail: string;
  ccEmail: string | null;
  subject: string;
  bodyText: string;
  attachmentType: EmailAttachmentType;
  attachmentFilename: string | null;
  contactId: string | null;
  customerId: string | null;
  leadId: string | null;
  quoteId: string | null;
  orderId: string | null;
  invoiceId: string | null;
  providerMessageId: string | null;
  retryCount: number;
  lastError: string | null;
  scheduledFor: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface AutomationExecutionLogSummary {
  id: string;
  ruleKey: string;
  entityType: string;
  entityId: string;
  actionType: string;
  status: 'SUCCEEDED' | 'SKIPPED' | 'FAILED';
  message: string;
  createdAt: string;
}

export interface AuthSessionBootstrap {
  user: {
    id: string;
    email: string;
    fullName: string;
  };
  activeCompanyId: string | null;
  companies: Array<{
    companyId: string;
    name: string;
    roleName: SystemRoleName;
    currency: string;
    timezone: string;
  }>;
  needsOnboarding: boolean;
}

export interface ErpWorkspaceSnapshot {
  settings: ErpSettings;
  contacts: Contact[];
  leads: Lead[];
  followUps: FollowUpTask[];
  customers: Customer[];
  products: Product[];
  stockAdjustments: StockAdjustment[];
  quotes: Quote[];
  orders: SalesOrder[];
  invoices: Invoice[];
  activities: ActivityLogItem[];
  emailTemplates: EmailTemplate[];
  recentEmails: EmailMessageSummary[];
  automationLogs: AutomationExecutionLogSummary[];
}
