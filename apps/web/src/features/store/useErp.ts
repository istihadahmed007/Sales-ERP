'use client';

import { createContext, useContext } from 'react';
import type { Session } from '@supabase/supabase-js';
import type {
  AuthSessionBootstrap,
  AutomationAlert,
  AutomationConfig,
  Contact,
  DeliveryStatus,
  EmailAttachmentType,
  EmailMessageSummary,
  EmailTemplate,
  ErpWorkspaceSnapshot,
  LeadStage,
  OrderStatus,
  PaymentMethod,
  PaymentTerms,
  QuoteStatus,
  StockAdjustmentType,
  SystemRoleName,
  TaskPriority,
} from '@salesflow/shared-types';
import type { FilteredLegacyPayload } from '@/lib/legacy-migration';
import type { StockConflict } from '../orders/orderService';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

export interface EmailComposerPrefill {
  toEmail: string;
  recipientLabel?: string;
  contactId?: string | null;
  customerId?: string | null;
  leadId?: string | null;
  quoteId?: string | null;
  orderId?: string | null;
  invoiceId?: string | null;
  attachmentType?: EmailAttachmentType;
  attachmentId?: string | null;
  templateKey?: string;
  subject?: string;
  bodyText?: string;
}

export interface OrderCreationResult {
  ok: boolean;
  orderId?: string;
  conflicts?: StockConflict[];
}

export interface LeadInput {
  name: string;
  company: string;
  email: string;
  phone: string;
  source: string;
  owner: string;
  estimatedValue: number;
  expectedCloseDate: string;
  status: LeadStage;
  notes: string;
  nextFollowUp: string;
  customerId?: string | null;
  contactId?: string | null;
  marketingOptIn?: boolean;
}

export interface CustomerInput {
  type: 'company' | 'individual';
  name: string;
  companyName: string;
  email: string;
  phone: string;
  billingAddress: string;
  shippingAddress: string;
  paymentTerms: PaymentTerms;
  taxExempt: boolean;
  assignedRep: string;
  status: 'Active' | 'Inactive';
  notes: string;
  contactId?: string | null;
  marketingOptIn?: boolean;
}

export interface ProductInput {
  sku: string;
  name: string;
  category: string;
  unit: string;
  unitPrice: number;
  cost: number;
  stockQuantity: number;
  reorderLevel: number;
  active: boolean;
}

export interface QuoteInput {
  quoteNumber?: string;
  customerId: string;
  leadId: string | null;
  owner: string;
  issueDate: string;
  expiryDate: string;
  status: QuoteStatus;
  lineItems: Array<{ productId: string; quantity: number; unitPrice: number }>;
  discountPercent: number;
  taxRate: number;
  notes: string;
}

export interface DirectOrderInput {
  customerId: string;
  owner: string;
  orderDate: string;
  lineItems: Array<{ productId: string; quantity: number; unitPrice: number }>;
  discountPercent: number;
  taxRate: number;
  notes: string;
}

export interface ErpContextValue {
  authMode: 'disabled' | 'supabase';
  loading: boolean;
  error: string | null;
  bootstrap: AuthSessionBootstrap | null;
  accessToken: string | null;
  activeCompanyId: string | null;
  db: ErpWorkspaceSnapshot;
  currency: string;
  timezone: string;
  automationAlerts: AutomationAlert[];
  toasts: ToastMessage[];
  legacyMigration: FilteredLegacyPayload | null;
  emailComposerPrefill: EmailComposerPrefill | null;

  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  refreshAll: (
    preferredCompanyId?: string | null,
  ) => Promise<AuthSessionBootstrap | null>;
  syncSession: (
    session?: Session | null,
    preferredCompanyId?: string | null,
  ) => Promise<AuthSessionBootstrap | null>;
  refreshWorkspace: () => Promise<void>;
  switchCompany: (companyId: string) => Promise<void>;
  signOut: () => Promise<void>;
  completeOnboarding: (input: {
    companyName: string;
    legalName?: string;
    taxId?: string;
    address?: string;
    phone?: string;
    email?: string;
    currency: string;
    timezone: string;
    defaultTaxRate?: number;
    defaultPaymentTerms?: string;
    fullName?: string;
  }) => Promise<void>;

  importLegacyRecords: () => Promise<void>;
  dismissLegacyMigration: () => void;

  openEmailComposer: (prefill: EmailComposerPrefill) => void;
  closeEmailComposer: () => void;

  // Contacts
  createContact: (input: {
    fullName: string;
    companyName?: string;
    jobTitle?: string;
    email?: string;
    phone?: string;
    address?: string;
    notes?: string;
    marketingOptIn?: boolean;
  }) => Promise<Contact>;
  updateContact: (
    contactId: string,
    input: Partial<{
      fullName: string;
      companyName: string;
      jobTitle: string;
      email: string;
      phone: string;
      address: string;
      notes: string;
      marketingOptIn: boolean;
      unsubscribed: boolean;
    }>,
  ) => Promise<void>;
  deleteContact: (contactId: string) => Promise<void>;
  importContactsCsv: (
    csvText: string,
    overwriteManual?: boolean,
  ) => Promise<{
    importedCount: number;
    updatedCount: number;
    skippedCount: number;
    conflictCount: number;
  }>;
  convertContact: (
    contactId: string,
    target: 'customer' | 'lead',
  ) => Promise<{ kind: 'customer' | 'lead'; id: string }>;

  // Leads & Follow-ups
  addLead: (input: LeadInput) => Promise<void>;
  updateLead: (leadId: string, input: Partial<LeadInput> & { archived?: boolean }) => Promise<void>;
  moveLeadStage: (leadId: string, stage: LeadStage) => Promise<void>;
  archiveLead: (leadId: string, archived: boolean) => Promise<void>;
  deleteLead: (leadId: string) => Promise<void>;
  addFollowUpTask: (input: {
    leadId: string;
    title: string;
    dueDate: string;
    priority: TaskPriority;
    owner: string;
  }) => Promise<void>;
  toggleFollowUpTask: (taskId: string) => Promise<void>;
  deleteFollowUpTask: (taskId: string) => Promise<void>;
  convertLeadToCustomer: (leadId: string) => Promise<string | null>;

  // Customers
  addCustomer: (input: CustomerInput) => Promise<void>;
  updateCustomer: (
    customerId: string,
    input: Partial<CustomerInput>,
  ) => Promise<void>;

  // Products & Inventory
  addProduct: (input: ProductInput) => Promise<void>;
  updateProduct: (
    productId: string,
    input: Partial<Omit<ProductInput, 'stockQuantity'>>,
  ) => Promise<void>;
  adjustProductStock: (input: {
    productId: string;
    type: StockAdjustmentType;
    quantityChange: number;
    reason: string;
    referenceId?: string | null;
  }) => Promise<boolean>;

  // Quotes & Orders
  addQuote: (input: QuoteInput) => Promise<void>;
  updateQuote: (quoteId: string, input: Partial<QuoteInput>) => Promise<void>;
  setQuoteStatus: (quoteId: string, status: QuoteStatus) => Promise<void>;
  deleteQuote: (quoteId: string) => Promise<void>;
  convertQuoteToOrder: (quoteId: string) => Promise<OrderCreationResult>;
  createDirectOrder: (input: DirectOrderInput) => Promise<OrderCreationResult>;
  updateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  updateOrderDeliveryStatus: (
    orderId: string,
    deliveryStatus: DeliveryStatus,
  ) => Promise<void>;

  // Invoices & Payments
  createInvoiceFromOrder: (input: {
    orderId: string;
    issueDate: string;
    dueDate: string;
    notes: string;
  }) => Promise<{ ok: boolean; invoiceId?: string; error?: string }>;
  recordInvoicePayment: (
    invoiceId: string,
    input: {
      amount: number;
      date: string;
      method: PaymentMethod;
      reference: string;
      notes: string;
      idempotencyKey?: string;
    },
  ) => Promise<{ ok: boolean; error?: string }>;
  downloadQuotePdf: (quoteId: string, quoteNumber: string) => Promise<void>;
  downloadInvoicePdf: (
    invoiceId: string,
    invoiceNumber: string,
  ) => Promise<void>;

  // Email & Templates
  sendEmail: (input: {
    toEmail: string;
    ccEmail?: string;
    subject: string;
    bodyText: string;
    bodyHtml?: string;
    provider?: 'GMAIL' | 'SMTP';
    templateId?: string;
    contactId?: string | null;
    customerId?: string | null;
    leadId?: string | null;
    quoteId?: string | null;
    orderId?: string | null;
    invoiceId?: string | null;
    attachmentType?: EmailAttachmentType;
    attachmentId?: string | null;
    scheduledFor?: string;
  }) => Promise<EmailMessageSummary>;
  retryEmail: (emailId: string) => Promise<void>;
  saveEmailTemplate: (input: {
    id?: string;
    key?: string;
    name: string;
    category: EmailTemplate['category'];
    subject: string;
    bodyText: string;
    active?: boolean;
  }) => Promise<void>;

  // Settings, Team & Automation
  updateCompanySettings: (input: {
    companyName?: string;
    legalName?: string;
    taxId?: string;
    companyAddress?: string;
    companyPhone?: string;
    companyEmail?: string;
    currency?: string;
    timezone?: string;
    defaultTaxRate?: number;
    defaultPaymentTerms?: PaymentTerms;
  }) => Promise<void>;
  updateAutomationConfig: (
    input: Partial<AutomationConfig> & { confirmAutoEmailConsent?: boolean },
  ) => Promise<void>;
  runAutomationNow: () => Promise<void>;
  inviteTeamMember: (input: {
    email: string;
    fullName?: string;
    roleName: SystemRoleName;
  }) => Promise<void>;
  updateTeamMemberRole: (
    membershipId: string,
    roleName: SystemRoleName,
  ) => Promise<void>;
  removeTeamMember: (membershipId: string) => Promise<void>;
}

export const ErpContext = createContext<ErpContextValue | null>(null);

export function useErp(): ErpContextValue {
  const ctx = useContext(ErpContext);
  if (!ctx) {
    throw new Error('useErp must be used within an ErpProvider.');
  }
  return ctx;
}
