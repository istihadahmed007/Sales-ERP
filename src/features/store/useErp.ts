import { createContext, useContext } from 'react';
import type {
  AutomationAlert,
  Customer,
  DeliveryStatus,
  DocumentLineItem,
  ErpDatabase,
  ErpSettings,
  FollowUpTask,
  Invoice,
  Lead,
  LeadStage,
  OrderStatus,
  Product,
  Quote,
  QuoteStatus,
  SalesOrder,
  StockAdjustmentType,
  TaskPriority,
} from '../../types/erp';
import type { PaymentInput } from '../invoices/invoiceService';
import type { StockConflict } from '../orders/orderService';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

export interface LeadInput {
  name: string;
  company: string;
  email: string;
  phone: string;
  source: Lead['source'];
  owner: string;
  estimatedValue: number;
  expectedCloseDate: string;
  status: LeadStage;
  notes: string;
  nextFollowUp: string;
  customerId?: string | null;
}

export interface CustomerInput {
  type: Customer['type'];
  name: string;
  companyName: string;
  email: string;
  phone: string;
  billingAddress: string;
  shippingAddress: string;
  paymentTerms: Customer['paymentTerms'];
  taxExempt: boolean;
  assignedRep: string;
  status: Customer['status'];
  notes: string;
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
  quoteNumber: string;
  customerId: string;
  leadId?: string | null;
  owner: string;
  issueDate: string;
  expiryDate: string;
  status: QuoteStatus;
  lineItems: DocumentLineItem[];
  discountPercent: number;
  taxRate: number;
  notes: string;
}

export interface DirectOrderInput {
  customerId: string;
  owner: string;
  orderDate: string;
  lineItems: DocumentLineItem[];
  discountPercent: number;
  taxRate: number;
  notes: string;
}

export type OrderCreationResult =
  | { ok: true; order: SalesOrder }
  | { ok: false; conflicts: StockConflict[]; error?: string };

export interface ErpContextValue {
  db: ErpDatabase;
  automationAlerts: AutomationAlert[];
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;

  addLead: (input: LeadInput) => Lead;
  updateLead: (leadId: string, input: Partial<LeadInput>) => void;
  moveLeadStage: (leadId: string, stage: LeadStage) => void;
  toggleArchiveLead: (leadId: string, archived: boolean) => void;
  convertLeadToCustomer: (leadId: string) => Customer | null;
  addFollowUpTask: (input: {
    leadId: string;
    title: string;
    dueDate: string;
    priority: TaskPriority;
    owner: string;
  }) => FollowUpTask;
  toggleFollowUpTask: (taskId: string) => void;
  deleteFollowUpTask: (taskId: string) => void;

  addCustomer: (input: CustomerInput) => Customer;
  updateCustomer: (customerId: string, input: CustomerInput) => void;

  addProduct: (input: ProductInput) => Product;
  updateProduct: (productId: string, input: ProductInput) => void;
  adjustStock: (input: {
    productId: string;
    quantityChange: number;
    type: StockAdjustmentType;
    reason: string;
    referenceId?: string | null;
  }) => { ok: boolean; error?: string };

  addQuote: (input: QuoteInput) => Quote;
  updateQuote: (quoteId: string, input: QuoteInput) => void;
  updateQuoteStatus: (quoteId: string, status: QuoteStatus) => void;
  convertQuoteToOrder: (quoteId: string) => OrderCreationResult;
  createDirectOrder: (input: DirectOrderInput) => OrderCreationResult;
  updateOrderStatus: (orderId: string, status: OrderStatus) => void;
  updateOrderDeliveryStatus: (orderId: string, deliveryStatus: DeliveryStatus) => void;
  cancelOrder: (orderId: string) => void;

  createInvoiceFromOrder: (input: {
    orderId: string;
    issueDate: string;
    dueDate: string;
    initialStatus: 'Draft' | 'Unpaid';
    notes?: string;
  }) => { ok: boolean; invoice?: Invoice; error?: string };
  issueDraftInvoice: (invoiceId: string) => void;
  recordInvoicePayment: (
    invoiceId: string,
    input: PaymentInput,
  ) => { ok: boolean; error?: string };

  updateSettings: (nextSettings: ErpSettings) => void;
  resetDemoData: () => void;
}

export const ErpContext = createContext<ErpContextValue | null>(null);

export function useErp(): ErpContextValue {
  const ctx = useContext(ErpContext);
  if (!ctx) {
    throw new Error('useErp must be used inside an ErpProvider');
  }
  return ctx;
}
