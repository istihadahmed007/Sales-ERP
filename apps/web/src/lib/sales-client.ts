import {
  apiRequest,
  BranchRecord,
  CompanyRecord,
  CrmLead,
  CrmParty,
  TenantMemberRecord,
  TenantModuleInstallRecord,
} from './crm-client';
import { BankAccountRecord } from './accounting-client';
import {
  DomainEventRecord,
  PriceListRecord,
  ProductRecord,
  PurchaseRequestRecord,
  TaxRateRecord,
  WarehouseRecord,
} from './operations-client';

export interface AppNotificationRecord {
  id: string;
  tenantId: string;
  companyId: string | null;
  branchId: string | null;
  recipientUserId: string | null;
  category: 'SALES' | 'INVENTORY' | 'PROCUREMENT' | 'ACCOUNTING' | 'CRM' | 'SYSTEM';
  eventType: string;
  title: string;
  message: string;
  resourceType: string | null;
  resourceId: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationsFeedResponse {
  items: AppNotificationRecord[];
  unreadCount: number;
}

export interface SalesQuotationItemRecord {
  id: string;
  lineNumber: number;
  productId: string;
  variantId: string | null;
  taxRateId: string | null;
  description: string;
  quantity: string | number;
  unitPrice: string | number;
  discountPercent: string | number;
  discountAmount: string | number;
  netAmount: string | number;
  taxAmount: string | number;
  lineTotal: string | number;
  product?: { id: string; sku: string; name: string; unitOfMeasure: string };
  taxRate?: { id: string; code: string; name: string; ratePercent: string | number } | null;
}

export interface SalesQuotationRecord {
  id: string;
  companyId: string;
  branchId: string | null;
  quotationNumber: string;
  revisionNumber: number;
  parentQuotationId: string | null;
  customerId: string;
  leadId: string | null;
  salespersonUserId: string | null;
  priceListId: string | null;
  warehouseId: string | null;
  status:
    | 'DRAFT'
    | 'PENDING_APPROVAL'
    | 'APPROVED'
    | 'REJECTED'
    | 'CONVERTED'
    | 'EXPIRED'
    | 'SUPERSEDED';
  requiresApproval: boolean;
  rejectionReason: string | null;
  issueDate: string;
  validUntil: string;
  currency: string;
  exchangeRate: string | number;
  subtotal: string | number;
  discountAmount: string | number;
  taxAmount: string | number;
  totalAmount: string | number;
  baseTotalAmount: string | number;
  termsAndConditions: string | null;
  notes: string | null;
  customer?: { id: string; code: string; name: string; email: string | null };
  lead?: { id: string; code: string; fullName: string } | null;
  salesperson?: { id: string; displayName: string } | null;
  items: SalesQuotationItemRecord[];
  createdAt: string;
}

export interface SalesOrderItemRecord {
  id: string;
  lineNumber: number;
  productId: string;
  variantId: string | null;
  taxRateId: string | null;
  description: string;
  orderedQuantity: string | number;
  deliveredQuantity: string | number;
  invoicedQuantity: string | number;
  returnedQuantity: string | number;
  unitPrice: string | number;
  discountPercent: string | number;
  discountAmount: string | number;
  netAmount: string | number;
  taxAmount: string | number;
  lineTotal: string | number;
  product?: {
    id: string;
    sku: string;
    name: string;
    itemType: string;
    trackInventory: boolean;
  };
}

export interface SalesOrderRecord {
  id: string;
  companyId: string;
  branchId: string | null;
  orderNumber: string;
  quotationId: string | null;
  customerId: string;
  leadId: string | null;
  salespersonUserId: string | null;
  warehouseId: string | null;
  linkedPurchaseRequestId: string | null;
  status:
    | 'DRAFT'
    | 'CONFIRMED'
    | 'PARTIALLY_DELIVERED'
    | 'DELIVERED'
    | 'CANCELLED'
    | 'COMPLETED';
  orderDate: string;
  expectedDeliveryDate: string | null;
  currency: string;
  exchangeRate: string | number;
  subtotal: string | number;
  discountAmount: string | number;
  taxAmount: string | number;
  totalAmount: string | number;
  baseTotalAmount: string | number;
  shippingAddress: string | null;
  notes: string | null;
  cancellationReason: string | null;
  customer?: { id: string; code: string; name: string; email: string | null };
  salesperson?: { id: string; displayName: string } | null;
  warehouse?: { id: string; code: string; name: string } | null;
  linkedPurchaseRequest?: { id: string; requestNumber: string; status: string } | null;
  items: SalesOrderItemRecord[];
}

export interface SalesDeliveryRecord {
  id: string;
  companyId: string;
  branchId: string | null;
  deliveryNumber: string;
  salesOrderId: string;
  customerId: string;
  warehouseId: string;
  status: 'PENDING' | 'PICKED' | 'PACKED' | 'DISPATCHED' | 'IN_TRANSIT' | 'DELIVERED' | 'CANCELLED';
  carrierName: string | null;
  trackingNumber: string | null;
  scheduledDate: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  notes: string | null;
  customer?: { id: string; code: string; name: string };
  salesOrder?: { id: string; orderNumber: string };
  warehouse?: { id: string; code: string; name: string };
  items: Array<{
    id: string;
    salesOrderItemId: string;
    productId: string;
    quantity: string | number;
    unitCost: string | number;
    totalCost: string | number;
    product?: { id: string; sku: string; name: string };
  }>;
}

export interface SalesInvoiceItemRecord {
  id: string;
  lineNumber: number;
  productId: string;
  variantId: string | null;
  taxRateId: string | null;
  description: string;
  quantity: string | number;
  unitPrice: string | number;
  discountAmount: string | number;
  netAmount: string | number;
  taxAmount: string | number;
  lineTotal: string | number;
  cogsAmount: string | number;
  product?: { id: string; sku: string; name: string; unitOfMeasure: string };
  taxRate?: { id: string; code: string; name: string; ratePercent: string | number } | null;
}

export interface SalesInvoiceRecord {
  id: string;
  companyId: string;
  branchId: string | null;
  invoiceNumber: string;
  salesOrderId: string | null;
  customerId: string;
  status: 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE' | 'VOIDED';
  issueDate: string;
  dueDate: string;
  currency: string;
  exchangeRate: string | number;
  subtotal: string | number;
  discountAmount: string | number;
  taxAmount: string | number;
  totalAmount: string | number;
  baseTotalAmount: string | number;
  paidAmount: string | number;
  creditedAmount: string | number;
  balanceAmount: string | number;
  cogsAmount: string | number;
  arInvoiceId: string | null;
  journalEntryId: string | null;
  customer?: { id: string; code: string; name: string; email: string | null };
  salesOrder?: { id: string; orderNumber: string; salespersonUserId: string | null } | null;
  arInvoice?: { id: string; invoiceNumber: string; balanceAmount: string | number; status: string } | null;
  journalEntry?: { id: string; entryNumber: string; status: string } | null;
  items: SalesInvoiceItemRecord[];
}

export interface SalesPaymentRecord {
  id: string;
  companyId: string;
  branchId: string | null;
  receiptNumber: string;
  customerId: string;
  bankAccountId: string | null;
  paymentMethod: string;
  paymentDate: string;
  currency: string;
  exchangeRate: string | number;
  amount: string | number;
  baseAmount: string | number;
  unallocatedAmount: string | number;
  referenceNumber: string | null;
  notes: string | null;
  customer?: { id: string; code: string; name: string; email: string | null };
  bankAccount?: { id: string; code: string; name: string; currency: string } | null;
  accountingPayment?: { id: string; paymentNumber: string; journalEntryId: string | null } | null;
  allocations: Array<{
    id: string;
    salesInvoiceId: string;
    allocatedAmount: string | number;
    salesInvoice?: {
      id: string;
      invoiceNumber: string;
      issueDate?: string;
      totalAmount: string | number;
      balanceAmount: string | number;
      status?: string;
    };
  }>;
}

export interface SalesCreditNoteRecord {
  id: string;
  companyId: string;
  creditNoteNumber: string;
  customerId: string;
  salesInvoiceId: string | null;
  salesReturnId: string | null;
  issueDate: string;
  currency: string;
  subtotal: string | number;
  taxAmount: string | number;
  totalAmount: string | number;
  reason: string;
  customer?: { id: string; code: string; name: string };
  salesInvoice?: { id: string; invoiceNumber: string } | null;
  journalEntry?: { id: string; entryNumber: string; status: string } | null;
  items: Array<{
    id: string;
    description: string;
    quantity: string | number;
    unitPrice: string | number;
    netAmount: string | number;
    taxAmount: string | number;
    lineTotal: string | number;
  }>;
}

export interface SalesRefundRequestRecord {
  id: string;
  companyId: string;
  refundNumber: string;
  customerId: string;
  salesInvoiceId: string | null;
  creditNoteId: string | null;
  bankAccountId: string | null;
  refundMethod: string;
  currency: string;
  amount: string | number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'PROCESSED';
  reason: string;
  rejectionReason: string | null;
  requestedAt: string;
  processedAt: string | null;
  customer?: { id: string; code: string; name: string };
  salesInvoice?: { id: string; invoiceNumber: string } | null;
  creditNote?: { id: string; creditNoteNumber: string } | null;
  bankAccount?: { id: string; code: string; name: string } | null;
}

export interface SalesReturnRecord {
  id: string;
  companyId: string;
  returnNumber: string;
  salesOrderId: string;
  salesInvoiceId: string | null;
  customerId: string;
  warehouseId: string;
  status: 'REQUESTED' | 'RECEIVED' | 'CREDITED' | 'REJECTED';
  returnDate: string;
  receivedAt: string | null;
  reason: string;
  customer?: { id: string; code: string; name: string };
  salesOrder?: { id: string; orderNumber: string };
  warehouse?: { id: string; code: string; name: string };
  items: Array<{
    id: string;
    salesOrderItemId: string;
    productId: string;
    quantity: string | number;
    restockable: boolean;
    restockedCost: string | number;
    product?: { id: string; sku: string; name: string };
  }>;
}

export interface SalesTargetRecord {
  id: string;
  companyId: string;
  branchId: string | null;
  userId: string | null;
  name: string;
  periodStart: string;
  periodEnd: string;
  targetAmount: string | number;
  currency: string;
  notes: string | null;
  achievedAmount: number;
  remainingAmount: number;
  attainmentPercent: number;
  branch?: { id: string; code: string; name: string } | null;
  user?: { id: string; displayName: string; email: string } | null;
}

export interface SalesCommissionRuleRecord {
  id: string;
  companyId: string;
  code: string;
  name: string;
  ratePercent: string | number;
  triggerOn: 'ON_ORDER' | 'ON_INVOICE' | 'ON_PAYMENT';
  minTargetAttainmentPercent: string | number | null;
  isActive: boolean;
}

export interface SalesCommissionRecord {
  id: string;
  commissionNumber: string;
  salespersonUserId: string;
  salesOrderId: string | null;
  salesInvoiceId: string | null;
  baseAmount: string | number;
  commissionRatePercent: string | number;
  commissionAmount: string | number;
  currency: string;
  status: 'ACCRUED' | 'APPROVED' | 'PAID' | 'CANCELLED';
  calculatedAt: string;
  paidAt: string | null;
  salesperson?: { id: string; displayName: string; email: string };
  salesOrder?: { id: string; orderNumber: string } | null;
  salesInvoice?: { id: string; invoiceNumber: string; totalAmount?: string | number } | null;
}

export interface SalesSummaryReport {
  kpis: {
    quotationsCount: number;
    quotationConversionRatePercent: number;
    ordersCount: number;
    cancelledOrdersCount: number;
    orderCancellationRatePercent: number;
    deliveriesCount: number;
    deliveredCount: number;
    invoicesCount: number;
    grossInvoiced: number;
    totalCreditNotes: number;
    totalRefunds: number;
    returnsCount: number;
    netSalesRevenue: number;
    cogsTotal: number;
    grossMarginAmount: number;
    grossMarginPercent: number;
    totalPaymentsCollected: number;
    collectedOnInvoices: number;
    outstandingReceivables: number;
    totalCommissions: number;
    totalTargetAmount: number;
    targetAttainmentPercent: number;
  };
  topProducts: Array<{
    productId: string;
    sku: string;
    name: string;
    quantitySold: number;
    revenue: number;
    cogs: number;
  }>;
  salespersonPerformance: Array<{
    userId: string;
    displayName: string;
    orderCount: number;
    orderValue: number;
    invoicedRevenue: number;
    commissionEarned: number;
  }>;
  monthlyTrend: Array<{
    month: string;
    invoiced: number;
    collected: number;
    credits: number;
  }>;
}

export interface PrintableQuotationPayload {
  documentType: 'QUOTATION';
  generatedAt: string;
  quotation: SalesQuotationRecord & {
    company: CompanyRecord & { email?: string | null; phone?: string | null; taxId?: string | null };
    branch?: BranchRecord | null;
    customer: CrmParty;
  };
}

export interface PrintableInvoicePayload {
  documentType: 'INVOICE';
  generatedAt: string;
  invoice: SalesInvoiceRecord & {
    company: CompanyRecord & { email?: string | null; phone?: string | null; taxId?: string | null };
    branch?: BranchRecord | null;
    customer: CrmParty;
    allocations?: Array<{
      id: string;
      allocatedAmount: string | number;
      salesPayment?: {
        id: string;
        receiptNumber: string;
        paymentDate: string;
        paymentMethod: string;
        amount: string | number;
      };
    }>;
  };
}

export interface PrintableReceiptPayload {
  documentType: 'CUSTOMER_RECEIPT';
  generatedAt: string;
  receipt: SalesPaymentRecord & {
    company: CompanyRecord & { email?: string | null; phone?: string | null; taxId?: string | null };
    branch?: BranchRecord | null;
    customer: CrmParty;
  };
}

export type PrintableSalesDocument =
  | PrintableQuotationPayload
  | PrintableInvoicePayload
  | PrintableReceiptPayload;

export interface SalesWorkspaceSnapshot {
  companies: CompanyRecord[];
  branches: BranchRecord[];
  members: TenantMemberRecord[];
  parties: CrmParty[];
  leads: CrmLead[];
  products: ProductRecord[];
  priceLists: PriceListRecord[];
  taxRates: TaxRateRecord[];
  warehouses: WarehouseRecord[];
  bankAccounts: BankAccountRecord[];
  purchaseRequests: PurchaseRequestRecord[];
  tenantModules: TenantModuleInstallRecord[];
  salesEnabled: boolean;
  notifications: AppNotificationRecord[];
  unreadNotificationsCount: number;
  quotations: SalesQuotationRecord[];
  orders: SalesOrderRecord[];
  deliveries: SalesDeliveryRecord[];
  invoices: SalesInvoiceRecord[];
  payments: SalesPaymentRecord[];
  creditNotes: SalesCreditNoteRecord[];
  refunds: SalesRefundRequestRecord[];
  returns: SalesReturnRecord[];
  targets: SalesTargetRecord[];
  commissionRules: SalesCommissionRuleRecord[];
  commissions: SalesCommissionRecord[];
  summary: SalesSummaryReport | null;
  domainEvents: DomainEventRecord[];
}

export async function fetchSalesWorkspaceSnapshot(
  accessToken: string,
  tenantId: string,
  companyId?: string,
): Promise<SalesWorkspaceSnapshot> {
  const cq = companyId ? `companyId=${companyId}` : '';
  const appendCompany = (base: string) =>
    cq ? `${base}${base.includes('?') ? '&' : '?'}${cq}` : base;

  const [companies, branches, members, tenantModules, notifFeed] = await Promise.all([
    apiRequest<CompanyRecord[]>(accessToken, `/tenants/${tenantId}/companies?limit=100`),
    apiRequest<BranchRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/branches?limit=100`)).catch(() => []),
    apiRequest<TenantMemberRecord[]>(accessToken, `/tenants/${tenantId}/members`).catch(() => []),
    apiRequest<TenantModuleInstallRecord[]>(accessToken, `/business-modules/tenants/${tenantId}`).catch(() => []),
    apiRequest<NotificationsFeedResponse>(accessToken, appendCompany(`/tenants/${tenantId}/notifications?limit=40`)).catch(
      () => ({ items: [], unreadCount: 0 }),
    ),
  ]);

  const effectiveCompanyId = companyId || companies[0]?.id || '';
  const salesInstall = tenantModules.find((m) => m.module.key === 'SALES');
  const salesEnabled =
    tenantModules.length === 0
      ? true
      : salesInstall?.status === 'ENABLED' || salesInstall?.status === 'TRIAL';

  const appendEffectiveCompany = (base: string) =>
    effectiveCompanyId
      ? `${base}${base.includes('?') ? '&' : '?'}companyId=${effectiveCompanyId}`
      : base;

  if (!salesEnabled) {
    return {
      companies,
      branches,
      members,
      parties: [],
      leads: [],
      products: [],
      priceLists: [],
      taxRates: [],
      warehouses: [],
      bankAccounts: [],
      purchaseRequests: [],
      tenantModules,
      salesEnabled: false,
      notifications: notifFeed.items,
      unreadNotificationsCount: notifFeed.unreadCount,
      quotations: [],
      orders: [],
      deliveries: [],
      invoices: [],
      payments: [],
      creditNotes: [],
      refunds: [],
      returns: [],
      targets: [],
      commissionRules: [],
      commissions: [],
      summary: null,
      domainEvents: [],
    };
  }

  const [
    parties,
    leads,
    products,
    priceLists,
    taxRates,
    warehouses,
    bankAccounts,
    purchaseRequests,
    quotations,
    orders,
    deliveries,
    invoices,
    payments,
    creditNotes,
    refunds,
    returns,
    targets,
    commissionRules,
    commissions,
    summary,
    domainEvents,
  ] = await Promise.all([
    apiRequest<CrmParty[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/crm/parties?limit=100`)).catch(() => []),
    apiRequest<CrmLead[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/crm/leads?limit=100`)).catch(() => []),
    apiRequest<ProductRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/catalog/products?limit=100`)).catch(() => []),
    apiRequest<PriceListRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/catalog/price-lists`)).catch(() => []),
    apiRequest<TaxRateRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/catalog/tax-rates`)).catch(() => []),
    apiRequest<WarehouseRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/inventory/warehouses`)).catch(() => []),
    apiRequest<BankAccountRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/accounting/bank-accounts`)).catch(() => []),
    apiRequest<PurchaseRequestRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/procurement/purchase-requests`)).catch(() => []),
    apiRequest<SalesQuotationRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/sales/quotations`)).catch(() => []),
    apiRequest<SalesOrderRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/sales/orders`)).catch(() => []),
    apiRequest<SalesDeliveryRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/sales/deliveries`)).catch(() => []),
    apiRequest<SalesInvoiceRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/sales/invoices`)).catch(() => []),
    apiRequest<SalesPaymentRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/sales/payments`)).catch(() => []),
    apiRequest<SalesCreditNoteRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/sales/credit-notes`)).catch(() => []),
    apiRequest<SalesRefundRequestRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/sales/refund-requests`)).catch(() => []),
    apiRequest<SalesReturnRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/sales/returns`)).catch(() => []),
    apiRequest<SalesTargetRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/sales/targets`)).catch(() => []),
    apiRequest<SalesCommissionRuleRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/sales/commission-rules`)).catch(() => []),
    apiRequest<SalesCommissionRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/sales/commissions`)).catch(() => []),
    apiRequest<SalesSummaryReport>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/sales/reports/summary`)).catch(() => null),
    apiRequest<DomainEventRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/inventory/domain-events?limit=40`)).catch(() => []),
  ]);

  return {
    companies,
    branches,
    members,
    parties,
    leads,
    products,
    priceLists,
    taxRates,
    warehouses,
    bankAccounts,
    purchaseRequests,
    tenantModules,
    salesEnabled: true,
    notifications: notifFeed.items,
    unreadNotificationsCount: notifFeed.unreadCount,
    quotations,
    orders,
    deliveries,
    invoices,
    payments,
    creditNotes,
    refunds,
    returns,
    targets,
    commissionRules,
    commissions,
    summary,
    domainEvents,
  };
}
