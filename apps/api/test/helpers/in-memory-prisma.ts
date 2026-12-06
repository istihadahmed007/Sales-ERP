/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  AccountSubType,
  AiPromptStatus,
  AiProposalStatus,
  AiProviderKind,
  AiToolExecutionStatus,
  ArApDocumentStatus,
  ArApDocumentType,
  AuditOutcome,
  BankStatementLineStatus,
  BankStatementStatus,
  BranchStatus,
  BranchType,
  CashFlowCategory,
  CashierSessionStatus,
  CommissionStatus,
  CompanyStatus,
  DeliveryAssignmentStatus,
  DeviceType,
  DomainEventStatus,
  ExpenseStatus,
  FiscalPeriodStatus,
  InvitationStatus,
  JournalEntryStatus,
  JournalSourceType,
  LowStockAlertStatus,
  MembershipStatus,
  ModuleCategory,
  ModuleInstallStatus,
  NotificationCategory,
  OAuthProvider,
  OnlineOrderStatus,
  PaymentMethod,
  PaymentStatus,
  ProductItemType,
  PurchaseOrderStatus,
  PurchaseRequestStatus,
  RetailPaymentMethod,
  RetailPromotionType,
  RetailReturnSourceType,
  RetailReturnStatus,
  SalesCommissionStatus,
  SalesCommissionTrigger,
  SalesCreditNoteStatus,
  SalesDeliveryStatus,
  SalesInvoiceStatus,
  SalesOrderStatus,
  SalesQuotationStatus,
  SalesRefundStatus,
  SalesReturnStatus,
  SerialStatus,
  StockCountStatus,
  StockReservationStatus,
  StockTransferStatus,
  SubscriptionPlan,
  TenantStatus,
  TravelBookingStatus,
  TravelCommissionStatus,
  TravelInquiryStatus,
  TravelInstallmentStatus,
  TravelPackageCategory,
  TravelQuotationStatus,
  TravelSegmentStatus,
  TravelVisaStatus,
  UserStatus,
  WarehouseType,
  WhatsAppApprovalStatus,
  WorkflowApprovalStatus,
  WorkflowExecutionStatus,
  WorkflowStatus,
  WorkflowStepStatus,
} from '@prisma/client';
import crypto from 'node:crypto';
import { RlsExecutionContext } from '../../src/infrastructure/database/prisma.service';

type Row = Record<string, any>;

function clone<T>(value: T): T {
  return structuredClone(value);
}

function matchCondition(val: any, cond: any): boolean {
  if (cond === undefined) return true;
  if (cond === null || typeof cond !== 'object' || cond instanceof Date) {
    return val === cond;
  }
  if ('equals' in cond) {
    if (cond.mode === 'insensitive') {
      return String(val ?? '').toLowerCase() === String(cond.equals ?? '').toLowerCase();
    }
    return val === cond.equals;
  }
  if ('in' in cond && (!Array.isArray(cond.in) || !cond.in.includes(val))) return false;
  if ('notIn' in cond && Array.isArray(cond.notIn) && cond.notIn.includes(val)) return false;
  if ('gt' in cond) {
    const ok = val instanceof Date ? val.getTime() > new Date(cond.gt).getTime() : val > cond.gt;
    if (!ok) return false;
  }
  if ('gte' in cond) {
    const ok = val instanceof Date ? val.getTime() >= new Date(cond.gte).getTime() : val >= cond.gte;
    if (!ok) return false;
  }
  if ('lt' in cond) {
    const ok = val instanceof Date ? val.getTime() < new Date(cond.lt).getTime() : val < cond.lt;
    if (!ok) return false;
  }
  if ('lte' in cond) {
    const ok = val instanceof Date ? val.getTime() <= new Date(cond.lte).getTime() : val <= cond.lte;
    if (!ok) return false;
  }
  if ('contains' in cond) {
    const s = String(val ?? '');
    const target = String(cond.contains ?? '');
    return cond.mode === 'insensitive'
      ? s.toLowerCase().includes(target.toLowerCase())
      : s.includes(target);
  }
  if ('not' in cond) {
    return val !== cond.not;
  }
  return true;
}

function compareSortValues(a: any, b: any, dir: 'asc' | 'desc'): number {
  if (a == null && b == null) return 0;
  if (a == null) return dir === 'asc' ? 1 : -1;
  if (b == null) return dir === 'asc' ? -1 : 1;
  const va = a instanceof Date ? a.getTime() : a;
  const vb = b instanceof Date ? b.getTime() : b;
  if (va < vb) return dir === 'asc' ? -1 : 1;
  if (va > vb) return dir === 'asc' ? 1 : -1;
  return 0;
}

function sortRows(rows: Row[], orderBy?: Row | Row[]): Row[] {
  if (!orderBy) return rows;
  const specs = Array.isArray(orderBy) ? orderBy : [orderBy];
  return [...rows].sort((a, b) => {
    for (const spec of specs) {
      for (const [key, dir] of Object.entries(spec)) {
        if (dir === 'asc' || dir === 'desc') {
          const cmp = compareSortValues(a[key], b[key], dir);
          if (cmp !== 0) return cmp;
        }
      }
    }
    return 0;
  });
}

export class InMemoryPrismaService {
  readonly state = {
    users: [] as Row[],
    userOAuthIdentities: [] as Row[],
    userSessions: [] as Row[],
    authTokens: [] as Row[],
    tenants: [] as Row[],
    companies: [] as Row[],
    branches: [] as Row[],
    businessModules: [
      {
        id: crypto.randomUUID(),
        key: 'CORE_PLATFORM',
        name: 'Core Platform',
        description: 'Core platform',
        category: ModuleCategory.PLATFORM,
        version: '1.0.0',
        isCore: true,
        isActive: true,
        dependsOnKeys: [],
        defaultConfig: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: crypto.randomUUID(),
        key: 'RETAIL_POS',
        name: 'Retail & Point of Sale',
        description: 'Retail POS module',
        category: ModuleCategory.COMMERCE,
        version: '1.0.0',
        isCore: false,
        isActive: true,
        dependsOnKeys: ['CORE_PLATFORM'],
        defaultConfig: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: crypto.randomUUID(),
        key: 'CRM',
        name: 'Customer Relationship Management',
        description: 'Leads, pipelines, customer/supplier masters, and follow-ups',
        category: ModuleCategory.GROWTH,
        version: '1.0.0',
        isCore: false,
        isActive: true,
        dependsOnKeys: ['CORE_PLATFORM'],
        defaultConfig: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: crypto.randomUUID(),
        key: 'INVENTORY',
        name: 'Products, Inventory & Procurement',
        description:
          'Multi-warehouse stock ledger, lots/serials, transfers, counts, reservations, and purchase orders/GRNs',
        category: ModuleCategory.OPERATIONS,
        version: '1.0.0',
        isCore: false,
        isActive: true,
        dependsOnKeys: ['CORE_PLATFORM'],
        defaultConfig: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: crypto.randomUUID(),
        key: 'ACCOUNTING',
        name: 'Accounting & General Ledger',
        description:
          'Double-entry general ledger, chart of accounts, fiscal period closing, AR/AP, banking reconciliation, expenses, multi-currency, posting rules, and financial reports.',
        category: ModuleCategory.FINANCE,
        version: '1.0.0',
        isCore: false,
        isActive: true,
        dependsOnKeys: ['CORE_PLATFORM'],
        defaultConfig: { doubleEntryEnforced: true },
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: crypto.randomUUID(),
        key: 'SALES',
        name: 'Sales Management & Invoicing',
        description:
          'Quotations, approvals, sales orders, deliveries, invoicing, partial payments, credit notes, refunds, sales returns, targets, commissions, printable documents, and notifications.',
        category: ModuleCategory.COMMERCE,
        version: '1.0.0',
        isCore: false,
        isActive: true,
        dependsOnKeys: ['CORE_PLATFORM'],
        defaultConfig: { autoPostAccountingOnInvoice: true },
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: crypto.randomUUID(),
        key: 'WORKFLOW_AUTOMATION',
        name: 'Business Workflow Automation Engine',
        description:
          'Visual rule/DAG builder, event and scheduled triggers, delayed actions, approval gates, retries, templates, Email, approved WhatsApp, and signed webhooks.',
        category: ModuleCategory.PLATFORM,
        version: '1.0.0',
        isCore: false,
        isActive: true,
        dependsOnKeys: ['CORE_PLATFORM'],
        defaultConfig: { enforceApprovalForSensitiveActions: true },
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: crypto.randomUUID(),
        key: 'TRAVEL_OPERATIONS',
        name: 'Travel Agency & Tour Operations',
        description:
          'Travel inquiries, packages, quotations, bookings, passengers, flight/hotel segments, visa cases, document vault, supplier reservations, itineraries, costing, commissions, and installment collection.',
        category: ModuleCategory.OPERATIONS,
        version: '1.0.0',
        isCore: false,
        isActive: true,
        dependsOnKeys: ['CORE_PLATFORM'],
        defaultConfig: { gdsIntegrationEnabled: false },
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: crypto.randomUUID(),
        key: 'AI_COPILOT',
        name: 'AI Business Intelligence & Automation Copilot',
        description:
          'Provider-independent AI gateway, permission-checked tool registry, BI Q&A, forecasting, anomaly detection, prompt versions, usage controls, PII redaction, and approval-gated proposals.',
        category: ModuleCategory.INTELLIGENCE,
        version: '1.0.0',
        isCore: false,
        isActive: true,
        dependsOnKeys: ['CORE_PLATFORM'],
        defaultConfig: { requireHumanApprovalForWrites: true },
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ] as Row[],
    tenantModules: [] as Row[],
    companyModules: [] as Row[],
    permissions: [] as Row[],
    roles: [] as Row[],
    rolePermissions: [] as Row[],
    tenantMemberships: [] as Row[],
    membershipRoleAssignments: [] as Row[],
    invitations: [] as Row[],
    auditLogs: [] as Row[],
    crmParties: [] as Row[],
    crmSegments: [] as Row[],
    crmPartySegments: [] as Row[],
    crmLeadSources: [] as Row[],
    crmLostReasons: [] as Row[],
    crmPipelines: [] as Row[],
    crmPipelineStages: [] as Row[],
    crmImportBatches: [] as Row[],
    crmLeads: [] as Row[],
    crmActivities: [] as Row[],
    crmTasks: [] as Row[],
    crmNotes: [] as Row[],
    crmAttachments: [] as Row[],
    productCategories: [] as Row[],
    productBrands: [] as Row[],
    taxRates: [] as Row[],
    products: [] as Row[],
    productVariants: [] as Row[],
    priceLists: [] as Row[],
    priceListItems: [] as Row[],
    warehouses: [] as Row[],
    stockBalances: [] as Row[],
    inventoryLots: [] as Row[],
    inventorySerials: [] as Row[],
    stockMovements: [] as Row[],
    stockReservations: [] as Row[],
    stockTransfers: [] as Row[],
    stockTransferItems: [] as Row[],
    stockAdjustments: [] as Row[],
    stockAdjustmentItems: [] as Row[],
    stockCounts: [] as Row[],
    stockCountItems: [] as Row[],
    lowStockAlerts: [] as Row[],
    purchaseRequests: [] as Row[],
    purchaseRequestItems: [] as Row[],
    purchaseOrders: [] as Row[],
    purchaseOrderItems: [] as Row[],
    goodsReceipts: [] as Row[],
    goodsReceiptItems: [] as Row[],
    purchaseReturns: [] as Row[],
    purchaseReturnItems: [] as Row[],
    domainEvents: [] as Row[],
    accounts: [] as Row[],
    currencyExchangeRates: [] as Row[],
    fiscalYears: [] as Row[],
    fiscalPeriods: [] as Row[],
    journalEntries: [] as Row[],
    journalLines: [] as Row[],
    generalLedgerEntries: [] as Row[],
    accountingPostingRules: [] as Row[],
    arInvoices: [] as Row[],
    apBills: [] as Row[],
    bankAccounts: [] as Row[],
    payments: [] as Row[],
    paymentAllocations: [] as Row[],
    bankStatements: [] as Row[],
    bankStatementLines: [] as Row[],
    expenses: [] as Row[],
    commissionRecords: [] as Row[],
    financialAuditLogs: [] as Row[],
    salesQuotations: [] as Row[],
    salesQuotationItems: [] as Row[],
    salesOrders: [] as Row[],
    salesOrderItems: [] as Row[],
    salesDeliveries: [] as Row[],
    salesDeliveryItems: [] as Row[],
    salesInvoices: [] as Row[],
    salesInvoiceItems: [] as Row[],
    salesPayments: [] as Row[],
    salesPaymentAllocations: [] as Row[],
    salesCreditNotes: [] as Row[],
    salesCreditNoteItems: [] as Row[],
    salesRefundRequests: [] as Row[],
    salesReturns: [] as Row[],
    salesReturnItems: [] as Row[],
    salesTargets: [] as Row[],
    salesCommissionRules: [] as Row[],
    salesCommissions: [] as Row[],
    appNotifications: [] as Row[],
    notificationTemplates: [] as Row[],
    webhookEndpoints: [] as Row[],
    workflowDefinitions: [] as Row[],
    workflowExecutions: [] as Row[],
    workflowStepExecutions: [] as Row[],
    workflowApprovalRequests: [] as Row[],
    communicationDeliveryLogs: [] as Row[],
    posTerminals: [] as Row[],
    cashierSessions: [] as Row[],
    retailPromotions: [] as Row[],
    loyaltyPrograms: [] as Row[],
    loyaltyAccounts: [] as Row[],
    loyaltyTransactions: [] as Row[],
    posSales: [] as Row[],
    posSaleItems: [] as Row[],
    onlineOrders: [] as Row[],
    onlineOrderItems: [] as Row[],
    retailReturns: [] as Row[],
    retailReturnItems: [] as Row[],
    travelInquiries: [] as Row[],
    travelPackages: [] as Row[],
    travelQuotations: [] as Row[],
    travelBookings: [] as Row[],
    travelBookingPassengers: [] as Row[],
    travelFlightSegments: [] as Row[],
    travelHotelReservations: [] as Row[],
    travelSupplierBookings: [] as Row[],
    travelVisaCases: [] as Row[],
    travelDocuments: [] as Row[],
    travelItineraryItems: [] as Row[],
    travelCostLines: [] as Row[],
    travelAgentCommissions: [] as Row[],
    travelPaymentInstallments: [] as Row[],
    aiPromptTemplates: [] as Row[],
    aiUsagePolicies: [] as Row[],
    aiInteractionLogs: [] as Row[],
    aiToolExecutionLogs: [] as Row[],
    aiActionProposals: [] as Row[],
  };

  private txDepth = 0;

  async $connect() {}
  async $disconnect() {}
  async ping() {
    return true;
  }

  async withSystemContext<T>(fn: (tx: any) => Promise<T>, _options?: unknown): Promise<T> {
    return this.withRlsContext({ bypass: true }, fn);
  }

  async withRlsContext<T>(
    ctx: RlsExecutionContext,
    fn: (tx: any) => Promise<T>,
    _options?: unknown,
  ): Promise<T> {
    const tx = this.createTx(ctx);
    const isOuter = this.txDepth === 0;
    const snapshot = isOuter ? clone(this.state) : null;
    this.txDepth++;
    try {
      return await fn(tx);
    } catch (err) {
      if (isOuter && snapshot) {
        for (const key of Object.keys(snapshot) as Array<keyof typeof this.state>) {
          (this.state as Row)[key] = snapshot[key];
        }
      }
      throw err;
    } finally {
      this.txDepth--;
    }
  }

  async $transaction<T>(arg: ((tx: any) => Promise<T>) | Promise<any>[]): Promise<T | any[]> {
    if (Array.isArray(arg)) {
      return Promise.all(arg);
    }
    return this.withRlsContext({ bypass: true }, arg);
  }

  private createTx(ctx: RlsExecutionContext) {
    const bypass = Boolean(ctx.bypass);
    const matchesRow = (row: Row, where: Row = {}): boolean => {
      for (const [k, v] of Object.entries(where)) {
        if (v === undefined) continue;
        if (k === 'OR' && Array.isArray(v)) {
          if (!v.some((sub) => matchesRow(row, sub))) return false;
          continue;
        }
        if (k === 'AND' && Array.isArray(v)) {
          if (!v.every((sub) => matchesRow(row, sub))) return false;
          continue;
        }
        if (k === 'NOT') {
          const arr = Array.isArray(v) ? v : [v];
          if (arr.some((sub) => matchesRow(row, sub))) return false;
          continue;
        }
        if (k === 'segments' && v && typeof v === 'object' && v.some) {
          const links = this.state.crmPartySegments.filter((ps) => ps.partyId === row.id);
          if (!links.some((ps) => matchesRow(ps, v.some))) return false;
          continue;
        }
        if (k === 'tenant' && v && typeof v === 'object') {
          const t = this.state.tenants.find((x) => x.id === row.tenantId);
          if (!t || !matchesRow(t, v)) return false;
          continue;
        }
        if (k === 'user' && v && typeof v === 'object') {
          const u = this.state.users.find((x) => x.id === row.userId);
          if (!u || !matchesRow(u, v)) return false;
          continue;
        }
        if (k === 'actor' && v && typeof v === 'object') {
          const u = this.state.users.find((x) => x.id === row.actorUserId);
          if (!u || !matchesRow(u, v)) return false;
          continue;
        }
        if (k === 'role' && v && typeof v === 'object') {
          const r = this.state.roles.find((x) => x.id === row.roleId);
          if (!r || !matchesRow(r, v)) return false;
          continue;
        }
        if (k === 'module' && v && typeof v === 'object') {
          const m = this.state.businessModules.find((x) => x.id === row.moduleId);
          if (!m || !matchesRow(m, v)) return false;
          continue;
        }
        if (k === 'memberships' && v && typeof v === 'object' && v.some) {
          const mems = this.state.tenantMemberships.filter((m) => m.tenantId === row.id);
          if (!mems.some((m) => matchesRow(m, v.some))) return false;
          continue;
        }
        if (k === 'warehouse' && v && typeof v === 'object') {
          const w = this.state.warehouses.find((x) => x.id === row.warehouseId);
          if (!w || !matchesRow(w, v)) return false;
          continue;
        }
        if (k === 'priceList' && v && typeof v === 'object') {
          const pl = this.state.priceLists.find((x) => x.id === row.priceListId);
          if (!pl || !matchesRow(pl, v)) return false;
          continue;
        }
        if (k === 'product' && v && typeof v === 'object') {
          const pr = this.state.products.find((x) => x.id === row.productId);
          if (!pr || !matchesRow(pr, v)) return false;
          continue;
        }
        if (k === 'purchaseOrder' && v && typeof v === 'object') {
          const po = this.state.purchaseOrders.find((x) => x.id === row.purchaseOrderId);
          if (!po || !matchesRow(po, v)) return false;
          continue;
        }
        if (k === 'account' && v && typeof v === 'object') {
          const acc = this.state.accounts.find((x) => x.id === row.accountId);
          if (!acc || !matchesRow(acc, v)) return false;
          continue;
        }
        if (k === 'salesOrder' && v && typeof v === 'object') {
          const so = this.state.salesOrders.find((x) => x.id === row.salesOrderId);
          if (!so || !matchesRow(so, v)) return false;
          continue;
        }
        if (k === 'salesInvoice' && v && typeof v === 'object') {
          const si = this.state.salesInvoices.find((x) => x.id === row.salesInvoiceId);
          if (!si || !matchesRow(si, v)) return false;
          continue;
        }
        if (!matchCondition(row[k], v)) return false;
      }
      return true;
    };

    const enforceRls = (table: string, row: Row): boolean => {
      if (bypass) return true;
      if (table === 'tenants') {
        if (ctx.tenantId && row.id === ctx.tenantId) return true;
        if (
          ctx.userId &&
          this.state.tenantMemberships.some(
            (m) => m.tenantId === row.id && m.userId === ctx.userId && m.status === MembershipStatus.ACTIVE,
          )
        ) {
          return true;
        }
        return false;
      }
      if (table === 'tenantMemberships') {
        return row.tenantId === ctx.tenantId || row.userId === ctx.userId;
      }
      if (table === 'companies') {
        if (row.tenantId !== ctx.tenantId) return false;
        if (ctx.companyId && row.id !== ctx.companyId) return false;
        return true;
      }
      if (table === 'branches') {
        if (row.tenantId !== ctx.tenantId) return false;
        if (ctx.companyId && row.companyId !== ctx.companyId) return false;
        if (ctx.branchId && row.id !== ctx.branchId) return false;
        return true;
      }
      if (table === 'auditLogs') {
        if (!row.tenantId || row.tenantId !== ctx.tenantId) return false;
        if (ctx.companyId && row.companyId !== ctx.companyId) return false;
        return true;
      }
      if (
        [
          'roles',
          'rolePermissions',
          'membershipRoleAssignments',
          'invitations',
          'tenantModules',
          'companyModules',
          'crmLeadSources',
          'crmLostReasons',
          'crmPipelines',
          'crmPipelineStages',
          'crmPartySegments',
        ].includes(table)
      ) {
        return row.tenantId === ctx.tenantId;
      }
      if (['crmSegments', 'crmNotes', 'crmAttachments'].includes(table)) {
        if (row.tenantId !== ctx.tenantId) return false;
        if (ctx.companyId && row.companyId !== ctx.companyId) return false;
        return true;
      }
      if (
        ['crmParties', 'crmLeads', 'crmImportBatches', 'crmActivities', 'crmTasks'].includes(table)
      ) {
        if (row.tenantId !== ctx.tenantId) return false;
        if (ctx.companyId && row.companyId !== ctx.companyId) return false;
        if (ctx.branchId && row.branchId && row.branchId !== ctx.branchId) return false;
        return true;
      }
      if (
        [
          'productCategories',
          'productBrands',
          'taxRates',
          'products',
          'productVariants',
          'priceLists',
          'stockBalances',
          'inventoryLots',
          'inventorySerials',
          'stockReservations',
          'stockAdjustments',
          'stockCounts',
          'lowStockAlerts',
          'domainEvents',
        ].includes(table)
      ) {
        if (row.tenantId !== ctx.tenantId) return false;
        if (ctx.companyId && row.companyId && row.companyId !== ctx.companyId) return false;
        return true;
      }
      if (
        [
          'priceListItems',
          'stockTransferItems',
          'stockAdjustmentItems',
          'stockCountItems',
          'purchaseRequestItems',
          'purchaseOrderItems',
          'goodsReceiptItems',
          'purchaseReturnItems',
        ].includes(table)
      ) {
        const company = this.state.companies.find((c) => c.id === row.companyId);
        if (!company || company.tenantId !== ctx.tenantId) return false;
        if (ctx.companyId && row.companyId !== ctx.companyId) return false;
        return true;
      }
      if (
        [
          'warehouses',
          'stockMovements',
          'purchaseRequests',
          'purchaseOrders',
          'goodsReceipts',
          'purchaseReturns',
        ].includes(table)
      ) {
        if (row.tenantId !== ctx.tenantId) return false;
        if (ctx.companyId && row.companyId !== ctx.companyId) return false;
        if (ctx.branchId && row.branchId !== ctx.branchId) return false;
        return true;
      }
      if (table === 'stockTransfers') {
        if (row.tenantId !== ctx.tenantId) return false;
        if (ctx.companyId && row.companyId !== ctx.companyId) return false;
        if (ctx.branchId && row.fromBranchId !== ctx.branchId && row.toBranchId !== ctx.branchId) {
          return false;
        }
        return true;
      }
      if (
        [
          'accounts',
          'currencyExchangeRates',
          'fiscalYears',
          'fiscalPeriods',
          'accountingPostingRules',
          'bankStatements',
          'financialAuditLogs',
        ].includes(table)
      ) {
        if (row.tenantId !== ctx.tenantId) return false;
        if (ctx.companyId && row.companyId !== ctx.companyId) return false;
        return true;
      }
      if (
        [
          'journalEntries',
          'generalLedgerEntries',
          'arInvoices',
          'apBills',
          'bankAccounts',
          'payments',
          'expenses',
          'commissionRecords',
          'salesQuotations',
          'salesOrders',
          'salesDeliveries',
          'salesInvoices',
          'salesPayments',
          'salesCreditNotes',
          'salesRefundRequests',
          'salesReturns',
          'salesTargets',
          'salesCommissions',
          'appNotifications',
          'workflowDefinitions',
          'workflowExecutions',
          'workflowApprovalRequests',
          'posTerminals',
          'cashierSessions',
          'posSales',
          'onlineOrders',
          'retailReturns',
          'travelInquiries',
          'travelQuotations',
          'travelBookings',
          'travelVisaCases',
          'travelDocuments',
          'travelAgentCommissions',
          'travelPaymentInstallments',
          'aiInteractionLogs',
          'aiToolExecutionLogs',
          'aiActionProposals',
        ].includes(table)
      ) {
        if (row.tenantId !== ctx.tenantId) return false;
        if (ctx.companyId && row.companyId && row.companyId !== ctx.companyId) return false;
        if (ctx.branchId && row.branchId && row.branchId !== ctx.branchId) return false;
        return true;
      }
      if (
        [
          'notificationTemplates',
          'webhookEndpoints',
          'workflowStepExecutions',
          'communicationDeliveryLogs',
          'retailPromotions',
          'loyaltyPrograms',
          'loyaltyAccounts',
          'loyaltyTransactions',
          'travelPackages',
          'travelSupplierBookings',
          'travelCostLines',
          'aiPromptTemplates',
          'aiUsagePolicies',
        ].includes(table)
      ) {
        if (row.tenantId !== ctx.tenantId) return false;
        if (ctx.companyId && row.companyId && row.companyId !== ctx.companyId) return false;
        return true;
      }
      if (table === 'salesCommissionRules') {
        if (row.tenantId !== ctx.tenantId) return false;
        if (ctx.companyId && row.companyId !== ctx.companyId) return false;
        return true;
      }
      if (
        [
          'journalLines',
          'paymentAllocations',
          'bankStatementLines',
          'salesQuotationItems',
          'salesOrderItems',
          'salesDeliveryItems',
          'salesInvoiceItems',
          'salesPaymentAllocations',
          'salesCreditNoteItems',
          'salesReturnItems',
          'posSaleItems',
          'onlineOrderItems',
          'retailReturnItems',
          'travelBookingPassengers',
          'travelFlightSegments',
          'travelHotelReservations',
          'travelItineraryItems',
        ].includes(table)
      ) {
        const company = this.state.companies.find((c) => c.id === row.companyId);
        if (!company || company.tenantId !== ctx.tenantId) return false;
        if (ctx.companyId && row.companyId !== ctx.companyId) return false;
        return true;
      }
      return true;
    };

    const hydrate = (table: string, row: Row, include?: Row, select?: Row): any => {
      const out: Row = clone(row);
      if (include) {
        if (table === 'userSessions' && include.user) {
          const u = this.state.users.find((x) => x.id === row.userId);
          out.user = u ? hydrate('users', u, undefined, include.user.select) : null;
        }
        if (table === 'userOAuthIdentities' && include.user) {
          const u = this.state.users.find((x) => x.id === row.userId);
          out.user = u ? clone(u) : null;
        }
        if (table === 'authTokens' && include.user) {
          const u = this.state.users.find((x) => x.id === row.userId);
          out.user = u ? clone(u) : null;
        }
        if (table === 'tenants') {
          if (include.companies) {
            out.companies = this.state.companies
              .filter((c) => c.tenantId === row.id && !c.deletedAt)
              .map(clone);
          }
          if (include.tenantModules) {
            out.tenantModules = this.state.tenantModules
              .filter((tm) => tm.tenantId === row.id)
              .map((tm) => ({
                ...clone(tm),
                module: clone(this.state.businessModules.find((m) => m.id === tm.moduleId)),
              }));
          }
          if (include._count) {
            out._count = {
              companies: this.state.companies.filter((c) => c.tenantId === row.id && !c.deletedAt).length,
              branches: this.state.branches.filter((b) => b.tenantId === row.id && !b.deletedAt).length,
              tenantModules: this.state.tenantModules.filter((tm) => tm.tenantId === row.id).length,
            };
          }
        }
        if (table === 'companies') {
          if (include.branches) {
            out.branches = this.state.branches
              .filter((b) => b.companyId === row.id && !b.deletedAt)
              .map(clone);
          }
          if (include._count) {
            out._count = {
              branches: this.state.branches.filter((b) => b.companyId === row.id && !b.deletedAt).length,
            };
          }
        }
        if (table === 'tenantMemberships') {
          if (include.tenant) {
            out.tenant = clone(this.state.tenants.find((t) => t.id === row.tenantId));
          }
          if (include.user) {
            const u = this.state.users.find((x) => x.id === row.userId);
            out.user = u ? hydrate('users', u, undefined, include.user.select) : null;
          }
          if (include.roleAssignments) {
            const whereRa = include.roleAssignments.where ?? {};
            const ras = this.state.membershipRoleAssignments
              .filter((ra) => ra.membershipId === row.id && matchesRow(ra, whereRa))
              .map((ra) => {
                const cloned = clone(ra);
                if (include.roleAssignments.include?.role) {
                  const r = this.state.roles.find((x) => x.id === ra.roleId);
                  cloned.role = r ? hydrate('roles', r, include.roleAssignments.include.role.include) : null;
                }
                if (include.roleAssignments.include?.company) {
                  const c = this.state.companies.find((x) => x.id === ra.companyId);
                  cloned.company = c ? clone(c) : null;
                }
                if (include.roleAssignments.include?.branch) {
                  const b = this.state.branches.find((x) => x.id === ra.branchId);
                  cloned.branch = b ? clone(b) : null;
                }
                return cloned;
              });
            out.roleAssignments = ras;
          }
        }
        if (table === 'roles') {
          if (include.rolePermissions) {
            out.rolePermissions = this.state.rolePermissions
              .filter((rp) => rp.roleId === row.id)
              .map((rp) => ({
                ...clone(rp),
                permission: clone(this.state.permissions.find((p) => p.id === rp.permissionId)),
              }));
          }
          if (include._count) {
            out._count = {
              assignments: this.state.membershipRoleAssignments.filter((a) => a.roleId === row.id).length,
            };
          }
        }
        if (table === 'membershipRoleAssignments') {
          if (include.role) out.role = clone(this.state.roles.find((r) => r.id === row.roleId));
          if (include.company) out.company = clone(this.state.companies.find((c) => c.id === row.companyId) ?? null);
          if (include.branch) out.branch = clone(this.state.branches.find((b) => b.id === row.branchId) ?? null);
          if (include.membership) out.membership = clone(this.state.tenantMemberships.find((m) => m.id === row.membershipId));
        }
        if (table === 'invitations') {
          if (include.role) out.role = clone(this.state.roles.find((r) => r.id === row.roleId));
          if (include.company) out.company = clone(this.state.companies.find((c) => c.id === row.companyId) ?? null);
          if (include.branch) out.branch = clone(this.state.branches.find((b) => b.id === row.branchId) ?? null);
        }
        if (table === 'tenantModules' || table === 'companyModules') {
          if (include.module) out.module = clone(this.state.businessModules.find((m) => m.id === row.moduleId));
        }
        if (table === 'auditLogs' && include.actor) {
          const u = this.state.users.find((x) => x.id === row.actorUserId);
          out.actor = u ? hydrate('users', u, undefined, include.actor.select) : null;
        }
        if (table === 'crmPipelines' && include.stages) {
          const stages = this.state.crmPipelineStages.filter((s) => s.pipelineId === row.id);
          out.stages = sortRows(stages, include.stages.orderBy).map((s) => clone(s));
        }
        if (table === 'crmSegments' && include._count) {
          out._count = {
            parties: this.state.crmPartySegments.filter((ps) => ps.segmentId === row.id).length,
          };
        }
        if (table === 'crmParties') {
          if (include.owner) {
            const u = this.state.users.find((x) => x.id === row.ownerUserId);
            out.owner = u ? hydrate('users', u, undefined, include.owner.select) : null;
          }
          if (include.branch) {
            const b = this.state.branches.find((x) => x.id === row.branchId);
            out.branch = b ? hydrate('branches', b, undefined, include.branch.select) : null;
          }
          if (include.segments) {
            out.segments = this.state.crmPartySegments
              .filter((ps) => ps.partyId === row.id)
              .map((ps) => ({
                ...clone(ps),
                segment: include.segments.include?.segment
                  ? clone(this.state.crmSegments.find((s) => s.id === ps.segmentId) ?? null)
                  : undefined,
              }));
          }
          if (include.notes) {
            out.notes = sortRows(
              this.state.crmNotes.filter((n) => n.partyId === row.id),
              include.notes.orderBy,
            ).map((n) => hydrate('crmNotes', n, { author: { select: { id: true, displayName: true, email: true } } }));
          }
          if (include.attachments) {
            out.attachments = sortRows(
              this.state.crmAttachments.filter((a) => a.partyId === row.id),
              include.attachments.orderBy,
            ).map((a) => hydrate('crmAttachments', a, include.attachments.include, include.attachments.select));
          }
          if (include.activities) {
            out.activities = sortRows(
              this.state.crmActivities.filter((a) => a.partyId === row.id),
              include.activities.orderBy,
            ).map((a) => hydrate('crmActivities', a, { createdBy: { select: { id: true, displayName: true, email: true } } }));
          }
          if (include.tasks) {
            out.tasks = sortRows(
              this.state.crmTasks.filter((t) => t.partyId === row.id),
              include.tasks.orderBy,
            ).map((t) => hydrate('crmTasks', t, { assignedTo: { select: { id: true, displayName: true, email: true } } }));
          }
          if (include._count) {
            out._count = {
              notes: this.state.crmNotes.filter((n) => n.partyId === row.id).length,
              attachments: this.state.crmAttachments.filter((a) => a.partyId === row.id).length,
              tasks: this.state.crmTasks.filter((t) => t.partyId === row.id).length,
              purchaseOrders: this.state.purchaseOrders.filter((po) => po.supplierId === row.id).length,
              goodsReceipts: this.state.goodsReceipts.filter((grn) => grn.supplierId === row.id).length,
            };
          }
        }
        if (table === 'crmLeads') {
          if (include.pipeline) {
            const p = this.state.crmPipelines.find((x) => x.id === row.pipelineId);
            out.pipeline = p
              ? hydrate('crmPipelines', p, include.pipeline.include, include.pipeline.select)
              : null;
          }
          if (include.stage) {
            const s = this.state.crmPipelineStages.find((x) => x.id === row.stageId);
            out.stage = s ? hydrate('crmPipelineStages', s, undefined, include.stage.select) : null;
          }
          if (include.source) {
            const src = this.state.crmLeadSources.find((x) => x.id === row.sourceId);
            out.source = src ? hydrate('crmLeadSources', src, undefined, include.source.select) : null;
          }
          if (include.lostReason) {
            const r = this.state.crmLostReasons.find((x) => x.id === row.lostReasonId);
            out.lostReason = r ? hydrate('crmLostReasons', r, undefined, include.lostReason.select) : null;
          }
          if (include.owner) {
            const u = this.state.users.find((x) => x.id === row.ownerUserId);
            out.owner = u ? hydrate('users', u, undefined, include.owner.select) : null;
          }
          if (include.assignedBy) {
            const u = this.state.users.find((x) => x.id === row.assignedByUserId);
            out.assignedBy = u ? hydrate('users', u, undefined, include.assignedBy.select) : null;
          }
          if (include.convertedBy) {
            const u = this.state.users.find((x) => x.id === row.convertedByUserId);
            out.convertedBy = u ? hydrate('users', u, undefined, include.convertedBy.select) : null;
          }
          if (include.convertedParty) {
            const p = this.state.crmParties.find((x) => x.id === row.convertedPartyId);
            out.convertedParty = p
              ? hydrate('crmParties', p, undefined, include.convertedParty.select)
              : null;
          }
          if (include.importBatch) {
            const b = this.state.crmImportBatches.find((x) => x.id === row.importBatchId);
            out.importBatch = b
              ? hydrate('crmImportBatches', b, undefined, include.importBatch.select)
              : null;
          }
          if (include.activities) {
            let acts = sortRows(
              this.state.crmActivities.filter((a) => a.leadId === row.id),
              include.activities.orderBy,
            );
            if (include.activities.take) acts = acts.slice(0, include.activities.take);
            out.activities = acts.map((a) => hydrate('crmActivities', a, include.activities.include));
          }
          if (include.tasks) {
            out.tasks = sortRows(
              this.state.crmTasks.filter((t) => t.leadId === row.id),
              include.tasks.orderBy,
            ).map((t) => hydrate('crmTasks', t, include.tasks.include));
          }
          if (include.notes) {
            out.notes = sortRows(
              this.state.crmNotes.filter((n) => n.leadId === row.id),
              include.notes.orderBy,
            ).map((n) => hydrate('crmNotes', n, include.notes.include));
          }
          if (include.attachments) {
            out.attachments = sortRows(
              this.state.crmAttachments.filter((a) => a.leadId === row.id),
              include.attachments.orderBy,
            ).map((a) => hydrate('crmAttachments', a, include.attachments.include, include.attachments.select));
          }
          if (include._count) {
            out._count = {
              activities: this.state.crmActivities.filter((a) => a.leadId === row.id).length,
              tasks: this.state.crmTasks.filter((t) => t.leadId === row.id).length,
              notes: this.state.crmNotes.filter((n) => n.leadId === row.id).length,
              attachments: this.state.crmAttachments.filter((a) => a.leadId === row.id).length,
            };
          }
        }
        if (table === 'crmActivities') {
          if (include.createdBy) {
            const u = this.state.users.find((x) => x.id === row.createdByUserId);
            out.createdBy = u ? hydrate('users', u, undefined, include.createdBy.select) : null;
          }
          if (include.lead) {
            const l = this.state.crmLeads.find((x) => x.id === row.leadId);
            out.lead = l ? hydrate('crmLeads', l, undefined, include.lead.select) : null;
          }
          if (include.party) {
            const p = this.state.crmParties.find((x) => x.id === row.partyId);
            out.party = p ? hydrate('crmParties', p, undefined, include.party.select) : null;
          }
        }
        if (table === 'crmTasks') {
          if (include.assignedTo) {
            const u = this.state.users.find((x) => x.id === row.assignedToUserId);
            out.assignedTo = u ? hydrate('users', u, undefined, include.assignedTo.select) : null;
          }
          if (include.createdBy) {
            const u = this.state.users.find((x) => x.id === row.createdByUserId);
            out.createdBy = u ? hydrate('users', u, undefined, include.createdBy.select) : null;
          }
          if (include.lead) {
            const l = this.state.crmLeads.find((x) => x.id === row.leadId);
            out.lead = l ? hydrate('crmLeads', l, undefined, include.lead.select) : null;
          }
          if (include.party) {
            const p = this.state.crmParties.find((x) => x.id === row.partyId);
            out.party = p ? hydrate('crmParties', p, undefined, include.party.select) : null;
          }
        }
        if (table === 'crmNotes' && include.author) {
          const u = this.state.users.find((x) => x.id === row.authorUserId);
          out.author = u ? hydrate('users', u, undefined, include.author.select) : null;
        }
        if (table === 'crmAttachments' && include.uploadedBy) {
          const u = this.state.users.find((x) => x.id === row.uploadedByUserId);
          out.uploadedBy = u ? hydrate('users', u, undefined, include.uploadedBy.select) : null;
        }
        if (table === 'productCategories' && include.parent) {
          const p = this.state.productCategories.find((x) => x.id === row.parentId);
          out.parent = p ? hydrate('productCategories', p, undefined, include.parent.select) : null;
        }
        if (table === 'products') {
          if (include.category) {
            const c = this.state.productCategories.find((x) => x.id === row.categoryId);
            out.category = c ? hydrate('productCategories', c, undefined, include.category.select) : null;
          }
          if (include.brand) {
            const b = this.state.productBrands.find((x) => x.id === row.brandId);
            out.brand = b ? hydrate('productBrands', b, undefined, include.brand.select) : null;
          }
          if (include.taxRate) {
            const tr = this.state.taxRates.find((x) => x.id === row.taxRateId);
            out.taxRate = tr ? hydrate('taxRates', tr, undefined, include.taxRate.select) : null;
          }
          if (include.variants) {
            const varWhere = typeof include.variants === 'object' ? include.variants.where ?? {} : {};
            let vars = this.state.productVariants.filter(
              (v) => v.productId === row.id && matchesRow(v, varWhere),
            );
            if (typeof include.variants === 'object' && include.variants.orderBy) {
              vars = sortRows(vars, include.variants.orderBy);
            }
            out.variants = vars.map((v) =>
              hydrate('productVariants', v, include.variants.include, include.variants.select),
            );
          }
          if (include.priceListItems) {
            out.priceListItems = this.state.priceListItems
              .filter((i) => i.productId === row.id)
              .map((i) =>
                hydrate('priceListItems', i, include.priceListItems.include, include.priceListItems.select),
              );
          }
        }
        if (table === 'priceLists' && include.items) {
          const itemWhere = typeof include.items === 'object' ? include.items.where ?? {} : {};
          let items = this.state.priceListItems.filter(
            (i) => i.priceListId === row.id && matchesRow(i, itemWhere),
          );
          if (typeof include.items === 'object' && include.items.orderBy) {
            items = sortRows(items, include.items.orderBy);
          }
          out.items = items.map((i) =>
            hydrate('priceListItems', i, include.items.include, include.items.select),
          );
        }
        if (table === 'priceListItems') {
          if (include.priceList) {
            const pl = this.state.priceLists.find((x) => x.id === row.priceListId);
            out.priceList = pl ? hydrate('priceLists', pl, undefined, include.priceList.select) : null;
          }
          if (include.product) {
            const p = this.state.products.find((x) => x.id === row.productId);
            out.product = p ? hydrate('products', p, undefined, include.product.select) : null;
          }
          if (include.variant) {
            const v = this.state.productVariants.find((x) => x.id === row.variantId);
            out.variant = v ? hydrate('productVariants', v, undefined, include.variant.select) : null;
          }
        }
        if (table === 'warehouses') {
          if (include.branch) {
            const b = this.state.branches.find((x) => x.id === row.branchId);
            out.branch = b ? hydrate('branches', b, undefined, include.branch.select) : null;
          }
          if (include._count) {
            out._count = {
              stockBalances: this.state.stockBalances.filter((sb) => sb.warehouseId === row.id).length,
            };
          }
        }
        if (['stockBalances', 'inventoryLots', 'stockMovements', 'stockReservations', 'lowStockAlerts'].includes(table)) {
          if (include.warehouse) {
            const w = this.state.warehouses.find((x) => x.id === row.warehouseId);
            out.warehouse = w
              ? hydrate('warehouses', w, include.warehouse.include ?? (include.warehouse.select?.branch ? { branch: include.warehouse.select.branch } : undefined), include.warehouse.select)
              : null;
          }
          if (include.product) {
            const p = this.state.products.find((x) => x.id === row.productId);
            out.product = p ? hydrate('products', p, include.product.include, include.product.select) : null;
          }
          if (include.variant) {
            const v = this.state.productVariants.find((x) => x.id === row.variantId);
            out.variant = v ? hydrate('productVariants', v, include.variant.include, include.variant.select) : null;
          }
          if (include.lot) {
            const l = this.state.inventoryLots.find((x) => x.id === row.lotId);
            out.lot = l ? hydrate('inventoryLots', l, undefined, include.lot.select) : null;
          }
          if (include.performedBy) {
            const u = this.state.users.find((x) => x.id === row.performedByUserId);
            out.performedBy = u ? hydrate('users', u, undefined, include.performedBy.select) : null;
          }
          if (include.createdBy) {
            const u = this.state.users.find((x) => x.id === row.createdByUserId);
            out.createdBy = u ? hydrate('users', u, undefined, include.createdBy.select) : null;
          }
        }
        if (table === 'inventorySerials') {
          if (include.product) {
            const p = this.state.products.find((x) => x.id === row.productId);
            out.product = p ? hydrate('products', p, undefined, include.product.select) : null;
          }
          if (include.currentWarehouse) {
            const w = this.state.warehouses.find((x) => x.id === row.currentWarehouseId);
            out.currentWarehouse = w
              ? hydrate('warehouses', w, undefined, include.currentWarehouse.select)
              : null;
          }
          if (include.lot) {
            const l = this.state.inventoryLots.find((x) => x.id === row.lotId);
            out.lot = l ? hydrate('inventoryLots', l, undefined, include.lot.select) : null;
          }
        }
        if (table === 'stockTransfers') {
          if (include.fromWarehouse) {
            const w = this.state.warehouses.find((x) => x.id === row.fromWarehouseId);
            out.fromWarehouse = w ? hydrate('warehouses', w, undefined, include.fromWarehouse.select) : null;
          }
          if (include.toWarehouse) {
            const w = this.state.warehouses.find((x) => x.id === row.toWarehouseId);
            out.toWarehouse = w ? hydrate('warehouses', w, undefined, include.toWarehouse.select) : null;
          }
          if (include.items) {
            out.items = this.state.stockTransferItems
              .filter((i) => i.transferId === row.id)
              .map((i) => hydrate('stockTransferItems', i, include.items.include, include.items.select));
          }
        }
        if (['stockTransferItems', 'stockAdjustmentItems', 'stockCountItems', 'purchaseRequestItems', 'purchaseOrderItems', 'goodsReceiptItems', 'purchaseReturnItems'].includes(table)) {
          if (include.product) {
            const p = this.state.products.find((x) => x.id === row.productId);
            out.product = p ? hydrate('products', p, include.product.include, include.product.select) : null;
          }
          if (include.variant) {
            const v = this.state.productVariants.find((x) => x.id === row.variantId);
            out.variant = v ? hydrate('productVariants', v, undefined, include.variant.select) : null;
          }
          if (include.lot) {
            const l = this.state.inventoryLots.find((x) => x.id === row.lotId);
            out.lot = l ? hydrate('inventoryLots', l, undefined, include.lot.select) : null;
          }
        }
        if (table === 'stockAdjustments') {
          if (include.warehouse) {
            const w = this.state.warehouses.find((x) => x.id === row.warehouseId);
            out.warehouse = w ? hydrate('warehouses', w, undefined, include.warehouse.select) : null;
          }
          if (include.createdBy) {
            const u = this.state.users.find((x) => x.id === row.createdByUserId);
            out.createdBy = u ? hydrate('users', u, undefined, include.createdBy.select) : null;
          }
          if (include.items) {
            out.items = this.state.stockAdjustmentItems
              .filter((i) => i.adjustmentId === row.id)
              .map((i) => hydrate('stockAdjustmentItems', i, include.items.include, include.items.select));
          }
        }
        if (table === 'stockCounts') {
          if (include.warehouse) {
            const w = this.state.warehouses.find((x) => x.id === row.warehouseId);
            out.warehouse = w ? hydrate('warehouses', w, undefined, include.warehouse.select) : null;
          }
          if (include.items) {
            out.items = this.state.stockCountItems
              .filter((i) => i.stockCountId === row.id)
              .map((i) => hydrate('stockCountItems', i, include.items.include, include.items.select));
          }
        }
        if (table === 'purchaseRequests') {
          if (include.warehouse) {
            const w = this.state.warehouses.find((x) => x.id === row.warehouseId);
            out.warehouse = w ? hydrate('warehouses', w, undefined, include.warehouse.select) : null;
          }
          if (include.preferredSupplier) {
            const s = this.state.crmParties.find((x) => x.id === row.preferredSupplierId);
            out.preferredSupplier = s ? hydrate('crmParties', s, undefined, include.preferredSupplier.select) : null;
          }
          if (include.requestedBy) {
            const u = this.state.users.find((x) => x.id === row.requestedByUserId);
            out.requestedBy = u ? hydrate('users', u, undefined, include.requestedBy.select) : null;
          }
          if (include.approvedBy) {
            const u = this.state.users.find((x) => x.id === row.approvedByUserId);
            out.approvedBy = u ? hydrate('users', u, undefined, include.approvedBy.select) : null;
          }
          if (include.items) {
            out.items = this.state.purchaseRequestItems
              .filter((i) => i.purchaseRequestId === row.id)
              .map((i) => hydrate('purchaseRequestItems', i, include.items.include, include.items.select));
          }
        }
        if (table === 'purchaseOrders') {
          if (include.warehouse) {
            const w = this.state.warehouses.find((x) => x.id === row.warehouseId);
            out.warehouse = w ? hydrate('warehouses', w, undefined, include.warehouse.select) : null;
          }
          if (include.supplier) {
            const s = this.state.crmParties.find((x) => x.id === row.supplierId);
            out.supplier = s ? hydrate('crmParties', s, undefined, include.supplier.select) : null;
          }
          if (include.purchaseRequest) {
            const pr = this.state.purchaseRequests.find((x) => x.id === row.purchaseRequestId);
            out.purchaseRequest = pr
              ? hydrate('purchaseRequests', pr, undefined, include.purchaseRequest.select)
              : null;
          }
          if (include.items) {
            out.items = this.state.purchaseOrderItems
              .filter((i) => i.purchaseOrderId === row.id)
              .map((i) => hydrate('purchaseOrderItems', i, include.items.include, include.items.select));
          }
          if (include.goodsReceipts) {
            out.goodsReceipts = this.state.goodsReceipts
              .filter((g) => g.purchaseOrderId === row.id)
              .map((g) => hydrate('goodsReceipts', g, include.goodsReceipts.include, include.goodsReceipts.select));
          }
        }
        if (table === 'goodsReceipts') {
          if (include.warehouse) {
            const w = this.state.warehouses.find((x) => x.id === row.warehouseId);
            out.warehouse = w ? hydrate('warehouses', w, undefined, include.warehouse.select) : null;
          }
          if (include.supplier) {
            const s = this.state.crmParties.find((x) => x.id === row.supplierId);
            out.supplier = s ? hydrate('crmParties', s, undefined, include.supplier.select) : null;
          }
          if (include.purchaseOrder) {
            const po = this.state.purchaseOrders.find((x) => x.id === row.purchaseOrderId);
            out.purchaseOrder = po
              ? hydrate('purchaseOrders', po, undefined, include.purchaseOrder.select)
              : null;
          }
          if (include.receivedBy) {
            const u = this.state.users.find((x) => x.id === row.receivedByUserId);
            out.receivedBy = u ? hydrate('users', u, undefined, include.receivedBy.select) : null;
          }
          if (include.items) {
            out.items = this.state.goodsReceiptItems
              .filter((i) => i.goodsReceiptId === row.id)
              .map((i) => hydrate('goodsReceiptItems', i, include.items.include, include.items.select));
          }
        }
        if (table === 'purchaseReturns') {
          if (include.purchaseOrder) {
            const po = this.state.purchaseOrders.find((x) => x.id === row.purchaseOrderId);
            out.purchaseOrder = po
              ? hydrate('purchaseOrders', po, undefined, include.purchaseOrder.select)
              : null;
          }
          if (include.supplier) {
            const s = this.state.crmParties.find((x) => x.id === row.supplierId);
            out.supplier = s ? hydrate('crmParties', s, undefined, include.supplier.select) : null;
          }
          if (include.warehouse) {
            const w = this.state.warehouses.find((x) => x.id === row.warehouseId);
            out.warehouse = w ? hydrate('warehouses', w, undefined, include.warehouse.select) : null;
          }
          if (include.items) {
            out.items = this.state.purchaseReturnItems
              .filter((i) => i.purchaseReturnId === row.id)
              .map((i) => hydrate('purchaseReturnItems', i, include.items.include, include.items.select));
          }
        }
        if (table === 'accounts' && include.parent) {
          const p = this.state.accounts.find((x) => x.id === row.parentId);
          out.parent = p ? hydrate('accounts', p, undefined, include.parent.select) : null;
        }
        if (table === 'taxRates') {
          if (include.outputAccount) {
            const a = this.state.accounts.find((x) => x.id === row.outputAccountId);
            out.outputAccount = a ? hydrate('accounts', a, undefined, include.outputAccount.select) : null;
          }
          if (include.inputAccount) {
            const a = this.state.accounts.find((x) => x.id === row.inputAccountId);
            out.inputAccount = a ? hydrate('accounts', a, undefined, include.inputAccount.select) : null;
          }
        }
        if (table === 'fiscalPeriods' && include.fiscalYear) {
          const fy = this.state.fiscalYears.find((x) => x.id === row.fiscalYearId);
          out.fiscalYear = fy ? hydrate('fiscalYears', fy, undefined, include.fiscalYear.select) : null;
        }
        if (table === 'journalEntries') {
          if (include.fiscalPeriod) {
            const fp = this.state.fiscalPeriods.find((x) => x.id === row.fiscalPeriodId);
            out.fiscalPeriod = fp ? hydrate('fiscalPeriods', fp, undefined, include.fiscalPeriod.select) : null;
          }
          if (include.createdBy) {
            const u = this.state.users.find((x) => x.id === row.createdByUserId);
            out.createdBy = u ? hydrate('users', u, undefined, include.createdBy.select) : null;
          }
          if (include.approvedBy) {
            const u = this.state.users.find((x) => x.id === row.approvedByUserId);
            out.approvedBy = u ? hydrate('users', u, undefined, include.approvedBy.select) : null;
          }
          if (include.postedBy) {
            const u = this.state.users.find((x) => x.id === row.postedByUserId);
            out.postedBy = u ? hydrate('users', u, undefined, include.postedBy.select) : null;
          }
          if (include.lines) {
            let lines = this.state.journalLines.filter((l) => l.journalEntryId === row.id);
            if (typeof include.lines === 'object' && include.lines.orderBy) {
              lines = sortRows(lines, include.lines.orderBy);
            }
            out.lines = lines.map((l) =>
              hydrate('journalLines', l, include.lines.include, include.lines.select),
            );
          }
        }
        if (table === 'journalLines' || table === 'generalLedgerEntries') {
          if (include.account) {
            const a = this.state.accounts.find((x) => x.id === row.accountId);
            out.account = a ? hydrate('accounts', a, undefined, include.account.select) : null;
          }
          if (include.party) {
            const p = this.state.crmParties.find((x) => x.id === row.partyId);
            out.party = p ? hydrate('crmParties', p, undefined, include.party.select) : null;
          }
        }
        if (table === 'accountingPostingRules') {
          if (include.debitAccount) {
            const a = this.state.accounts.find((x) => x.id === row.debitAccountId);
            out.debitAccount = a ? hydrate('accounts', a, undefined, include.debitAccount.select) : null;
          }
          if (include.creditAccount) {
            const a = this.state.accounts.find((x) => x.id === row.creditAccountId);
            out.creditAccount = a ? hydrate('accounts', a, undefined, include.creditAccount.select) : null;
          }
          if (include.taxAccount) {
            const a = this.state.accounts.find((x) => x.id === row.taxAccountId);
            out.taxAccount = a ? hydrate('accounts', a, undefined, include.taxAccount.select) : null;
          }
        }
        if (table === 'arInvoices' || table === 'apBills') {
          if (include.party) {
            const p = this.state.crmParties.find((x) => x.id === row.partyId);
            out.party = p ? hydrate('crmParties', p, undefined, include.party.select) : null;
          }
          if (include.journalEntry) {
            const je = this.state.journalEntries.find((x) => x.id === row.journalEntryId);
            out.journalEntry = je ? hydrate('journalEntries', je, undefined, include.journalEntry.select) : null;
          }
          if (include.purchaseOrder) {
            const po = this.state.purchaseOrders.find((x) => x.id === row.purchaseOrderId);
            out.purchaseOrder = po ? hydrate('purchaseOrders', po, undefined, include.purchaseOrder.select) : null;
          }
        }
        if (table === 'bankAccounts' && include.glAccount) {
          const a = this.state.accounts.find((x) => x.id === row.glAccountId);
          out.glAccount = a ? hydrate('accounts', a, undefined, include.glAccount.select) : null;
        }
        if (table === 'payments') {
          if (include.party) {
            const p = this.state.crmParties.find((x) => x.id === row.partyId);
            out.party = p ? hydrate('crmParties', p, undefined, include.party.select) : null;
          }
          if (include.bankAccount) {
            const b = this.state.bankAccounts.find((x) => x.id === row.bankAccountId);
            out.bankAccount = b ? hydrate('bankAccounts', b, undefined, include.bankAccount.select) : null;
          }
          if (include.journalEntry) {
            const je = this.state.journalEntries.find((x) => x.id === row.journalEntryId);
            out.journalEntry = je ? hydrate('journalEntries', je, undefined, include.journalEntry.select) : null;
          }
          if (include.allocations) {
            out.allocations = this.state.paymentAllocations
              .filter((a) => a.paymentId === row.id)
              .map((a) =>
                hydrate('paymentAllocations', a, include.allocations.include, include.allocations.select),
              );
          }
        }
        if (table === 'paymentAllocations') {
          if (include.arInvoice) {
            const inv = this.state.arInvoices.find((x) => x.id === row.arInvoiceId);
            out.arInvoice = inv ? hydrate('arInvoices', inv, undefined, include.arInvoice.select) : null;
          }
          if (include.apBill) {
            const bill = this.state.apBills.find((x) => x.id === row.apBillId);
            out.apBill = bill ? hydrate('apBills', bill, undefined, include.apBill.select) : null;
          }
        }
        if (table === 'bankStatements') {
          if (include.bankAccount) {
            const b = this.state.bankAccounts.find((x) => x.id === row.bankAccountId);
            out.bankAccount = b ? hydrate('bankAccounts', b, undefined, include.bankAccount.select) : null;
          }
          if (include.lines) {
            out.lines = this.state.bankStatementLines
              .filter((l) => l.bankStatementId === row.id)
              .map(clone);
          }
        }
        if (table === 'expenses') {
          if (include.expenseAccount) {
            const a = this.state.accounts.find((x) => x.id === row.expenseAccountId);
            out.expenseAccount = a ? hydrate('accounts', a, undefined, include.expenseAccount.select) : null;
          }
          if (include.paymentBankAccount) {
            const b = this.state.bankAccounts.find((x) => x.id === row.paymentBankAccountId);
            out.paymentBankAccount = b ? hydrate('bankAccounts', b, undefined, include.paymentBankAccount.select) : null;
          }
          if (include.submittedBy) {
            const u = this.state.users.find((x) => x.id === row.submittedByUserId);
            out.submittedBy = u ? hydrate('users', u, undefined, include.submittedBy.select) : null;
          }
          if (include.approvedBy) {
            const u = this.state.users.find((x) => x.id === row.approvedByUserId);
            out.approvedBy = u ? hydrate('users', u, undefined, include.approvedBy.select) : null;
          }
          if (include.journalEntry) {
            const je = this.state.journalEntries.find((x) => x.id === row.journalEntryId);
            out.journalEntry = je ? hydrate('journalEntries', je, undefined, include.journalEntry.select) : null;
          }
        }
        if (table === 'commissionRecords') {
          if (include.salesperson) {
            const u = this.state.users.find((x) => x.id === row.salespersonUserId);
            out.salesperson = u ? hydrate('users', u, undefined, include.salesperson.select) : null;
          }
          if (include.accrualJournal) {
            const je = this.state.journalEntries.find((x) => x.id === row.accrualJournalId);
            out.accrualJournal = je ? hydrate('journalEntries', je, undefined, include.accrualJournal.select) : null;
          }
        }
        if (table === 'financialAuditLogs' && include.actor) {
          const u = this.state.users.find((x) => x.id === row.actorUserId);
          out.actor = u ? hydrate('users', u, undefined, include.actor.select) : null;
        }
        const hydrateSimpleRef = (
          key: string,
          targetTable: keyof InMemoryPrismaService['state'],
          idField: string,
        ) => {
          if (!include[key]) return;
          const found = (this.state[targetTable] as Row[]).find((x) => x.id === row[idField]);
          out[key] = found ? hydrate(targetTable, found, include[key]?.include, include[key]?.select) : null;
        };
        if (table === 'salesQuotations') {
          hydrateSimpleRef('company', 'companies', 'companyId');
          hydrateSimpleRef('branch', 'branches', 'branchId');
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          hydrateSimpleRef('lead', 'crmLeads', 'leadId');
          hydrateSimpleRef('salesperson', 'users', 'salespersonUserId');
          if (include.items) {
            out.items = sortRows(
              this.state.salesQuotationItems.filter((x) => x.quotationId === row.id),
              include.items.orderBy,
            ).map((x) => hydrate('salesQuotationItems', x, include.items.include, include.items.select));
          }
        }
        if (table === 'salesQuotationItems' || table === 'salesInvoiceItems' || table === 'salesCreditNoteItems') {
          hydrateSimpleRef('product', 'products', 'productId');
          hydrateSimpleRef('variant', 'productVariants', 'variantId');
          hydrateSimpleRef('taxRate', 'taxRates', 'taxRateId');
        }
        if (table === 'salesOrders') {
          hydrateSimpleRef('company', 'companies', 'companyId');
          hydrateSimpleRef('branch', 'branches', 'branchId');
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          hydrateSimpleRef('quotation', 'salesQuotations', 'quotationId');
          hydrateSimpleRef('salesperson', 'users', 'salespersonUserId');
          hydrateSimpleRef('warehouse', 'warehouses', 'warehouseId');
          hydrateSimpleRef('linkedPurchaseRequest', 'purchaseRequests', 'linkedPurchaseRequestId');
          if (include.items) {
            out.items = sortRows(
              this.state.salesOrderItems.filter((x) => x.salesOrderId === row.id),
              include.items.orderBy,
            ).map((x) => hydrate('salesOrderItems', x, include.items.include, include.items.select));
          }
        }
        if (table === 'salesOrderItems') {
          hydrateSimpleRef('product', 'products', 'productId');
          hydrateSimpleRef('variant', 'productVariants', 'variantId');
          hydrateSimpleRef('taxRate', 'taxRates', 'taxRateId');
          if (include.deliveryItems) {
            out.deliveryItems = this.state.salesDeliveryItems
              .filter((x) => x.salesOrderItemId === row.id)
              .map(clone);
          }
        }
        if (table === 'salesDeliveries') {
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          hydrateSimpleRef('salesOrder', 'salesOrders', 'salesOrderId');
          hydrateSimpleRef('warehouse', 'warehouses', 'warehouseId');
          if (include.items) {
            out.items = this.state.salesDeliveryItems
              .filter((x) => x.deliveryId === row.id)
              .map((x) => hydrate('salesDeliveryItems', x, include.items.include, include.items.select));
          }
        }
        if (table === 'salesDeliveryItems') {
          hydrateSimpleRef('product', 'products', 'productId');
          hydrateSimpleRef('salesOrderItem', 'salesOrderItems', 'salesOrderItemId');
        }
        if (table === 'salesInvoices') {
          hydrateSimpleRef('company', 'companies', 'companyId');
          hydrateSimpleRef('branch', 'branches', 'branchId');
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          hydrateSimpleRef('salesOrder', 'salesOrders', 'salesOrderId');
          hydrateSimpleRef('arInvoice', 'arInvoices', 'arInvoiceId');
          hydrateSimpleRef('journalEntry', 'journalEntries', 'journalEntryId');
          if (include.allocations) {
            out.allocations = this.state.salesPaymentAllocations
              .filter((x) => x.salesInvoiceId === row.id)
              .map((x) => hydrate('salesPaymentAllocations', x, include.allocations.include, include.allocations.select));
          }
          if (include.items) {
            out.items = sortRows(
              this.state.salesInvoiceItems.filter((x) => x.salesInvoiceId === row.id),
              include.items.orderBy,
            ).map((x) => hydrate('salesInvoiceItems', x, include.items.include, include.items.select));
          }
        }
        if (table === 'salesPayments') {
          hydrateSimpleRef('company', 'companies', 'companyId');
          hydrateSimpleRef('branch', 'branches', 'branchId');
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          hydrateSimpleRef('bankAccount', 'bankAccounts', 'bankAccountId');
          hydrateSimpleRef('accountingPayment', 'payments', 'accountingPaymentId');
          if (include.allocations) {
            out.allocations = this.state.salesPaymentAllocations
              .filter((x) => x.salesPaymentId === row.id)
              .map((x) => hydrate('salesPaymentAllocations', x, include.allocations.include, include.allocations.select));
          }
        }
        if (table === 'salesPaymentAllocations') {
          hydrateSimpleRef('salesInvoice', 'salesInvoices', 'salesInvoiceId');
          hydrateSimpleRef('salesPayment', 'salesPayments', 'salesPaymentId');
        }
        if (table === 'salesCreditNotes') {
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          hydrateSimpleRef('salesInvoice', 'salesInvoices', 'salesInvoiceId');
          hydrateSimpleRef('journalEntry', 'journalEntries', 'journalEntryId');
          if (include.items) {
            out.items = this.state.salesCreditNoteItems
              .filter((x) => x.creditNoteId === row.id)
              .map(clone);
          }
        }
        if (table === 'salesRefundRequests') {
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          hydrateSimpleRef('salesInvoice', 'salesInvoices', 'salesInvoiceId');
          hydrateSimpleRef('creditNote', 'salesCreditNotes', 'creditNoteId');
          hydrateSimpleRef('bankAccount', 'bankAccounts', 'bankAccountId');
        }
        if (table === 'salesReturns') {
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          hydrateSimpleRef('salesOrder', 'salesOrders', 'salesOrderId');
          hydrateSimpleRef('warehouse', 'warehouses', 'warehouseId');
          if (include.items) {
            out.items = this.state.salesReturnItems
              .filter((x) => x.salesReturnId === row.id)
              .map((x) => hydrate('salesReturnItems', x, include.items.include, include.items.select));
          }
        }
        if (table === 'salesReturnItems') {
          hydrateSimpleRef('product', 'products', 'productId');
          hydrateSimpleRef('salesOrderItem', 'salesOrderItems', 'salesOrderItemId');
        }
        if (table === 'salesTargets') {
          hydrateSimpleRef('branch', 'branches', 'branchId');
          hydrateSimpleRef('user', 'users', 'userId');
        }
        if (table === 'salesCommissions') {
          hydrateSimpleRef('salesperson', 'users', 'salespersonUserId');
          hydrateSimpleRef('salesOrder', 'salesOrders', 'salesOrderId');
          hydrateSimpleRef('salesInvoice', 'salesInvoices', 'salesInvoiceId');
        }
        if (table === 'notificationTemplates') {
          hydrateSimpleRef('approvedBy', 'users', 'approvedByUserId');
        }
        if (table === 'posTerminals') {
          hydrateSimpleRef('branch', 'branches', 'branchId');
          hydrateSimpleRef('warehouse', 'warehouses', 'warehouseId');
        }
        if (table === 'cashierSessions') {
          hydrateSimpleRef('terminal', 'posTerminals', 'terminalId');
          hydrateSimpleRef('cashier', 'users', 'cashierUserId');
          hydrateSimpleRef('closedBy', 'users', 'closedByUserId');
          if (include.sales) {
            out.sales = this.state.posSales
              .filter((x) => x.sessionId === row.id)
              .map(clone);
          }
        }
        if (table === 'loyaltyAccounts') {
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          if (include.transactions) {
            out.transactions = sortRows(
              this.state.loyaltyTransactions.filter((x) => x.loyaltyAccountId === row.id),
              include.transactions.orderBy ?? { createdAt: 'desc' },
            ).map(clone);
          }
        }
        if (table === 'posSales') {
          hydrateSimpleRef('terminal', 'posTerminals', 'terminalId');
          hydrateSimpleRef('session', 'cashierSessions', 'sessionId');
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          hydrateSimpleRef('promotion', 'retailPromotions', 'promotionId');
          hydrateSimpleRef('cashier', 'users', 'cashierUserId');
          if (include.items) {
            out.items = sortRows(
              this.state.posSaleItems.filter((x) => x.posSaleId === row.id),
              { lineNumber: 'asc' },
            ).map((x) => hydrate('posSaleItems', x, include.items.include, include.items.select));
          }
        }
        if (table === 'posSaleItems' || table === 'onlineOrderItems' || table === 'retailReturnItems') {
          hydrateSimpleRef('product', 'products', 'productId');
          hydrateSimpleRef('variant', 'productVariants', 'variantId');
        }
        if (table === 'onlineOrders') {
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          hydrateSimpleRef('warehouse', 'warehouses', 'warehouseId');
          hydrateSimpleRef('branch', 'branches', 'branchId');
          hydrateSimpleRef('promotion', 'retailPromotions', 'promotionId');
          hydrateSimpleRef('assignedDriver', 'users', 'assignedDriverUserId');
          if (include.items) {
            out.items = sortRows(
              this.state.onlineOrderItems.filter((x) => x.onlineOrderId === row.id),
              { lineNumber: 'asc' },
            ).map((x) => hydrate('onlineOrderItems', x, include.items.include, include.items.select));
          }
        }
        if (table === 'retailReturns') {
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          hydrateSimpleRef('warehouse', 'warehouses', 'warehouseId');
          hydrateSimpleRef('posSale', 'posSales', 'posSaleId');
          hydrateSimpleRef('onlineOrder', 'onlineOrders', 'onlineOrderId');
          if (include.items) {
            out.items = sortRows(
              this.state.retailReturnItems.filter((x) => x.retailReturnId === row.id),
              { lineNumber: 'asc' },
            ).map((x) => hydrate('retailReturnItems', x, include.items.include, include.items.select));
          }
        }
        if (table === 'travelInquiries') {
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          hydrateSimpleRef('crmLead', 'crmLeads', 'crmLeadId');
          hydrateSimpleRef('assignedAgent', 'users', 'assignedAgentUserId');
        }
        if (table === 'travelQuotations') {
          hydrateSimpleRef('inquiry', 'travelInquiries', 'inquiryId');
          hydrateSimpleRef('package', 'travelPackages', 'packageId');
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          hydrateSimpleRef('approvedBy', 'users', 'approvedByUserId');
        }
        if (table === 'travelBookings') {
          hydrateSimpleRef('inquiry', 'travelInquiries', 'inquiryId');
          hydrateSimpleRef('package', 'travelPackages', 'packageId');
          hydrateSimpleRef('quotation', 'travelQuotations', 'quotationId');
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          hydrateSimpleRef('agent', 'users', 'agentUserId');
          if (include.passengers) {
            out.passengers = this.state.travelBookingPassengers
              .filter((x) => x.bookingId === row.id)
              .map(clone);
          }
          if (include.flights) {
            out.flights = sortRows(
              this.state.travelFlightSegments.filter((x) => x.bookingId === row.id),
              { departureAt: 'asc' },
            ).map(clone);
          }
          if (include.hotels) {
            out.hotels = sortRows(
              this.state.travelHotelReservations.filter((x) => x.bookingId === row.id),
              { checkInDate: 'asc' },
            ).map(clone);
          }
          if (include.supplierBookings) {
            out.supplierBookings = this.state.travelSupplierBookings
              .filter((x) => x.bookingId === row.id)
              .map((x) => hydrate('travelSupplierBookings', x, include.supplierBookings.include, include.supplierBookings.select));
          }
          if (include.visaCases) {
            out.visaCases = this.state.travelVisaCases
              .filter((x) => x.bookingId === row.id)
              .map(clone);
          }
          if (include.documents) {
            out.documents = this.state.travelDocuments
              .filter((x) => x.bookingId === row.id)
              .map(clone);
          }
          if (include.itineraryItems) {
            out.itineraryItems = sortRows(
              this.state.travelItineraryItems.filter((x) => x.bookingId === row.id),
              [{ dayNumber: 'asc' }, { itemOrder: 'asc' }],
            ).map(clone);
          }
          if (include.costLines) {
            out.costLines = this.state.travelCostLines
              .filter((x) => x.bookingId === row.id)
              .map(clone);
          }
          if (include.commissions) {
            out.commissions = this.state.travelAgentCommissions
              .filter((x) => x.bookingId === row.id)
              .map((x) => hydrate('travelAgentCommissions', x, include.commissions.include, include.commissions.select));
          }
          if (include.installments) {
            out.installments = sortRows(
              this.state.travelPaymentInstallments.filter((x) => x.bookingId === row.id),
              { installmentNumber: 'asc' },
            ).map(clone);
          }
        }
        if (table === 'travelSupplierBookings') {
          hydrateSimpleRef('supplier', 'crmParties', 'supplierId');
          hydrateSimpleRef('booking', 'travelBookings', 'bookingId');
        }
        if (table === 'travelVisaCases') {
          hydrateSimpleRef('booking', 'travelBookings', 'bookingId');
          hydrateSimpleRef('passenger', 'travelBookingPassengers', 'passengerId');
          hydrateSimpleRef('customer', 'crmParties', 'customerId');
          hydrateSimpleRef('assignedAgent', 'users', 'assignedAgentUserId');
        }
        if (table === 'travelDocuments') {
          hydrateSimpleRef('booking', 'travelBookings', 'bookingId');
          hydrateSimpleRef('passenger', 'travelBookingPassengers', 'passengerId');
          hydrateSimpleRef('visaCase', 'travelVisaCases', 'visaCaseId');
          hydrateSimpleRef('uploadedBy', 'users', 'uploadedByUserId');
        }
        if (table === 'travelCostLines') {
          hydrateSimpleRef('supplier', 'crmParties', 'supplierId');
          hydrateSimpleRef('booking', 'travelBookings', 'bookingId');
        }
        if (table === 'travelAgentCommissions') {
          hydrateSimpleRef('booking', 'travelBookings', 'bookingId');
          hydrateSimpleRef('agent', 'users', 'agentUserId');
        }
        if (table === 'travelPaymentInstallments') {
          hydrateSimpleRef('booking', 'travelBookings', 'bookingId');
        }
        if (table === 'aiPromptTemplates') {
          hydrateSimpleRef('createdBy', 'users', 'createdByUserId');
          hydrateSimpleRef('activatedBy', 'users', 'activatedByUserId');
        }
        if (table === 'aiInteractionLogs') {
          hydrateSimpleRef('user', 'users', 'userId');
          hydrateSimpleRef('promptTemplate', 'aiPromptTemplates', 'promptTemplateId');
          if (include.toolExecutions) {
            out.toolExecutions = this.state.aiToolExecutionLogs
              .filter((x) => x.interactionId === row.id)
              .map(clone);
          }
          if (include.proposals) {
            out.proposals = this.state.aiActionProposals
              .filter((x) => x.interactionId === row.id)
              .map(clone);
          }
        }
        if (table === 'aiToolExecutionLogs') {
          hydrateSimpleRef('user', 'users', 'userId');
          hydrateSimpleRef('interaction', 'aiInteractionLogs', 'interactionId');
        }
        if (table === 'aiActionProposals') {
          hydrateSimpleRef('requestedBy', 'users', 'requestedByUserId');
          hydrateSimpleRef('reviewedBy', 'users', 'reviewedByUserId');
          hydrateSimpleRef('executedBy', 'users', 'executedByUserId');
          hydrateSimpleRef('interaction', 'aiInteractionLogs', 'interactionId');
        }
        if (table === 'workflowDefinitions') {
          hydrateSimpleRef('createdBy', 'users', 'createdByUserId');
          if (include.executions) {
            out.executions = sortRows(
              this.state.workflowExecutions.filter((x) => x.workflowId === row.id),
              include.executions.orderBy,
            );
          }
          if (include._count) {
            out._count = {
              executions: this.state.workflowExecutions.filter((x) => x.workflowId === row.id).length,
              approvals: this.state.workflowApprovalRequests.filter((x) => x.workflowId === row.id).length,
            };
          }
        }
        if (table === 'workflowExecutions') {
          hydrateSimpleRef('workflow', 'workflowDefinitions', 'workflowId');
          if (include.steps) {
            out.steps = sortRows(
              this.state.workflowStepExecutions.filter((x) => x.executionId === row.id),
              include.steps.orderBy,
            );
          }
          if (include.approvals) {
            out.approvals = this.state.workflowApprovalRequests.filter((x) => x.executionId === row.id);
          }
        }
        if (table === 'workflowStepExecutions') {
          if (include.execution) {
            const ex = this.state.workflowExecutions.find((x) => x.id === row.executionId);
            out.execution = ex
              ? hydrate('workflowExecutions', ex, include.execution.include, include.execution.select)
              : null;
          }
        }
        if (table === 'workflowApprovalRequests') {
          hydrateSimpleRef('workflow', 'workflowDefinitions', 'workflowId');
          hydrateSimpleRef('decidedBy', 'users', 'decidedByUserId');
          hydrateSimpleRef('stepExecution', 'workflowStepExecutions', 'stepExecutionId');
          if (include.execution) {
            const ex = this.state.workflowExecutions.find((x) => x.id === row.executionId);
            out.execution = ex
              ? hydrate('workflowExecutions', ex, include.execution.include, include.execution.select)
              : null;
          }
        }
        if (table === 'communicationDeliveryLogs') {
          hydrateSimpleRef('template', 'notificationTemplates', 'templateId');
        }
      }
      if (select) {
        if (table === 'crmLeads') {
          if (select.stage && typeof select.stage === 'object') {
            const s = this.state.crmPipelineStages.find((x) => x.id === row.stageId);
            out.stage = s ? hydrate('crmPipelineStages', s, undefined, select.stage.select) : null;
          }
          if (select.source && typeof select.source === 'object') {
            const src = this.state.crmLeadSources.find((x) => x.id === row.sourceId);
            out.source = src ? hydrate('crmLeadSources', src, undefined, select.source.select) : null;
          }
          if (select.lostReason && typeof select.lostReason === 'object') {
            const r = this.state.crmLostReasons.find((x) => x.id === row.lostReasonId);
            out.lostReason = r ? hydrate('crmLostReasons', r, undefined, select.lostReason.select) : null;
          }
          if (select.owner && typeof select.owner === 'object') {
            const u = this.state.users.find((x) => x.id === row.ownerUserId);
            out.owner = u ? hydrate('users', u, undefined, select.owner.select) : null;
          }
        }
        if (table === 'crmTasks') {
          if (select.assignedTo && typeof select.assignedTo === 'object') {
            const u = this.state.users.find((x) => x.id === row.assignedToUserId);
            out.assignedTo = u ? hydrate('users', u, undefined, select.assignedTo.select) : null;
          }
          if (select.lead && typeof select.lead === 'object') {
            const l = this.state.crmLeads.find((x) => x.id === row.leadId);
            out.lead = l ? hydrate('crmLeads', l, undefined, select.lead.select) : null;
          }
          if (select.party && typeof select.party === 'object') {
            const p = this.state.crmParties.find((x) => x.id === row.partyId);
            out.party = p ? hydrate('crmParties', p, undefined, select.party.select) : null;
          }
        }
        if (table === 'crmAttachments' && select.uploadedBy && typeof select.uploadedBy === 'object') {
          const u = this.state.users.find((x) => x.id === row.uploadedByUserId);
          out.uploadedBy = u ? hydrate('users', u, undefined, select.uploadedBy.select) : null;
        }
        const picked: Row = {};
        for (const [key, flag] of Object.entries(select)) {
          if (flag) picked[key] = out[key];
        }
        return picked;
      }
      return out;
    };

    const resolveUniqueWhere = (where: Row): Row => {
      if (where.tenantId_code) return { ...where.tenantId_code };
      if (where.companyId_code) return { ...where.companyId_code };
      if (where.companyId_key) return { ...where.companyId_key };
      if (where.pipelineId_key) return { ...where.pipelineId_key };
      if (where.partyId_segmentId) return { ...where.partyId_segmentId };
      if (where.tenantId_key) return { ...where.tenantId_key };
      if (where.tenantId_userId) return { ...where.tenantId_userId };
      if (where.tenantId_moduleId) return { ...where.tenantId_moduleId };
      if (where.companyId_moduleId) return { ...where.companyId_moduleId };
      if (where.provider_providerAccountId) return { ...where.provider_providerAccountId };
      if (where.companyId_sku) return { ...where.companyId_sku };
      if (where.companyId_idempotencyKey) return { ...where.companyId_idempotencyKey };
      if (where.companyId_requestNumber) return { ...where.companyId_requestNumber };
      if (where.companyId_poNumber) return { ...where.companyId_poNumber };
      if (where.companyId_grnNumber) return { ...where.companyId_grnNumber };
      if (where.companyId_returnNumber) return { ...where.companyId_returnNumber };
      if (where.companyId_transferNumber) return { ...where.companyId_transferNumber };
      if (where.companyId_adjustmentNumber) return { ...where.companyId_adjustmentNumber };
      if (where.companyId_countNumber) return { ...where.companyId_countNumber };
      if (where.warehouseId_productId_variantKey) return { ...where.warehouseId_productId_variantKey };
      if (where.warehouseId_productId_variantKey_lotNumber) {
        return { ...where.warehouseId_productId_variantKey_lotNumber };
      }
      if (where.companyId_productId_serialNumber) return { ...where.companyId_productId_serialNumber };
      if (where.priceListId_productId_variantKey_minQuantity) {
        return { ...where.priceListId_productId_variantKey_minQuantity };
      }
      if (where.companyId_fromCurrency_toCurrency_effectiveDate) {
        return { ...where.companyId_fromCurrency_toCurrency_effectiveDate };
      }
      if (where.companyId_entryNumber) return { ...where.companyId_entryNumber };
      if (where.companyId_invoiceNumber) return { ...where.companyId_invoiceNumber };
      if (where.companyId_billNumber) return { ...where.companyId_billNumber };
      if (where.companyId_paymentNumber) return { ...where.companyId_paymentNumber };
      if (where.companyId_statementNumber) return { ...where.companyId_statementNumber };
      if (where.companyId_expenseNumber) return { ...where.companyId_expenseNumber };
      if (where.companyId_commissionNumber) return { ...where.companyId_commissionNumber };
      if (where.companyId_quotationNumber) return { ...where.companyId_quotationNumber };
      if (where.companyId_orderNumber) return { ...where.companyId_orderNumber };
      if (where.companyId_deliveryNumber) return { ...where.companyId_deliveryNumber };
      if (where.companyId_receiptNumber) return { ...where.companyId_receiptNumber };
      if (where.companyId_creditNoteNumber) return { ...where.companyId_creditNoteNumber };
      if (where.companyId_refundNumber) return { ...where.companyId_refundNumber };
      if (where.tenantId_workflowId_idempotencyKey) return { ...where.tenantId_workflowId_idempotencyKey };
      if (where.tenantId_executionNumber) return { ...where.tenantId_executionNumber };
      if (where.executionId_nodeId_attemptNumber) return { ...where.executionId_nodeId_attemptNumber };
      if (where.companyId_sessionNumber) return { ...where.companyId_sessionNumber };
      if (where.companyId_customerId) return { ...where.companyId_customerId };
      if (where.companyId_inquiryNumber) return { ...where.companyId_inquiryNumber };
      if (where.companyId_quotationNumber_revisionNumber) {
        return { ...where.companyId_quotationNumber_revisionNumber };
      }
      if (where.companyId_bookingNumber) return { ...where.companyId_bookingNumber };
      if (where.companyId_caseNumber) return { ...where.companyId_caseNumber };
      if (where.bookingId_installmentNumber) return { ...where.bookingId_installmentNumber };
      if (where.tenantId_key_version) return { ...where.tenantId_key_version };
      if (where.companyId_proposalNumber) return { ...where.companyId_proposalNumber };
      return where;
    };

    const makeRepo = (table: keyof InMemoryPrismaService['state']) => {
      const list = () => this.state[table];
      const findMatches = (where: Row = {}) =>
        list().filter((row) => enforceRls(table, row) && matchesRow(row, resolveUniqueWhere(where)));

      return {
        findMany: async (args: Row = {}) => {
          let rows = sortRows(findMatches(args.where), args.orderBy);
          if (args.skip) rows = rows.slice(args.skip);
          if (args.take) rows = rows.slice(0, args.take);
          return rows.map((r) => hydrate(table, r, args.include, args.select));
        },
        findFirst: async (args: Row = {}) => {
          const rows = sortRows(findMatches(args.where), args.orderBy);
          const found = rows[0];
          return found ? hydrate(table, found, args.include, args.select) : null;
        },
        findUnique: async (args: Row = {}) => {
          const found = findMatches(args.where)[0];
          return found ? hydrate(table, found, args.include, args.select) : null;
        },
        count: async (args: Row = {}) => findMatches(args.where).length,
        create: async (args: Row) => {
          const now = new Date();
          const data = clone(args.data);
          // Resolve Prisma relation connect / nested create helpers
          if (data.tenant?.connect?.id) {
            data.tenantId = data.tenant.connect.id;
            delete data.tenant;
          }
          if (data.actor?.connect?.id) {
            data.actorUserId = data.actor.connect.id;
            delete data.actor;
          }
          const nestedOAuth = data.oauthIdentities?.create;
          delete data.oauthIdentities;

          const row: Row = {
            id: data.id ?? crypto.randomUUID(),
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
            ...data,
          };

          if (table === 'users') {
            row.status ??= UserStatus.PENDING_VERIFICATION;
            row.tokenVersion ??= 1;
            row.isPlatformOperator ??= false;
            row.isDemo ??= false;
            row.failedLoginCount ??= 0;
            row.emailVerifiedAt ??= null;
            row.lockedUntil ??= null;
            row.avatarUrl ??= null;
            row.phone ??= null;
          }
          if (table === 'tenants') {
            row.plan ??= SubscriptionPlan.STARTER;
            row.status ??= TenantStatus.TRIAL;
            row.defaultLocale ??= 'en-US';
            row.defaultTimezone ??= 'UTC';
            row.defaultCurrency ??= 'USD';
            row.isDemo ??= false;
            row.metadata ??= {};
          }
          if (table === 'companies') {
            row.countryCode ??= 'US';
            row.baseCurrency ??= 'USD';
            row.fiscalYearStartMonth ??= 1;
            row.timezone ??= 'UTC';
            row.status ??= CompanyStatus.ACTIVE;
            row.settings ??= {};
          }
          if (table === 'branches') {
            row.type ??= BranchType.RETAIL_STORE;
            row.status ??= BranchStatus.ACTIVE;
            row.isHeadquarters ??= false;
            row.timezone ??= 'UTC';
            row.countryCode ??= 'US';
            row.settings ??= {};
          }
          if (table === 'userSessions') {
            row.deviceType ??= DeviceType.UNKNOWN;
            row.generation ??= 1;
            row.revokedAt ??= null;
            row.revokedReason ??= null;
          }
          if (table === 'authTokens') {
            row.consumedAt ??= null;
          }
          if (table === 'invitations') {
            row.status ??= InvitationStatus.PENDING;
            row.acceptedAt ??= null;
            row.revokedAt ??= null;
            row.companyId ??= null;
            row.branchId ??= null;
          }
          if (table === 'membershipRoleAssignments') {
            row.companyId ??= null;
            row.branchId ??= null;
            row.expiresAt ??= null;
          }
          if (table === 'auditLogs') {
            row.outcome ??= AuditOutcome.SUCCESS;
            row.metadata ??= {};
          }
          if (table === 'tenantModules') {
            row.status ??= ModuleInstallStatus.ENABLED;
            row.config ??= {};
          }
          if (table === 'companyModules') {
            row.isEnabled ??= true;
            row.configOverride ??= {};
          }
          if (table === 'crmParties') {
            row.creditLimit ??= 0;
            row.paymentTermsDays ??= 0;
            row.tags ??= [];
            row.metadata ??= {};
            row.branchId ??= null;
            row.ownerUserId ??= null;
          }
          if (table === 'crmLeads') {
            row.qualificationScore ??= 0;
            row.expectedValue ??= 0;
            row.currency ??= 'USD';
            row.isDuplicateFlagged ??= false;
            row.tags ??= [];
            row.customFields ??= {};
            row.branchId ??= null;
            row.sourceId ??= null;
            row.lostReasonId ??= null;
            row.convertedPartyId ??= null;
          }
          if (table === 'crmTasks') {
            row.completedAt ??= null;
            row.branchId ??= null;
          }
          if (table === 'crmActivities') {
            row.occurredAt ??= now;
            row.attendees ??= [];
            row.metadata ??= {};
            row.branchId ??= null;
          }
          if (table === 'crmNotes') {
            row.isPinned ??= false;
          }
          if (table === 'productCategories' || table === 'productBrands' || table === 'taxRates') {
            row.isActive ??= true;
            if (table === 'taxRates') row.isInclusive ??= false;
          }
          if (table === 'products') {
            row.itemType ??= ProductItemType.STOCKED_GOOD;
            row.isActive ??= true;
            row.trackInventory ??= row.itemType !== ProductItemType.SERVICE;
            row.trackLots ??= false;
            row.trackSerials ??= false;
            row.costPrice ??= 0;
            row.sellingPrice ??= 0;
            row.reorderLevel ??= 0;
            row.reorderQuantity ??= 0;
            row.currency ??= 'USD';
          }
          if (table === 'productVariants') {
            row.isActive ??= true;
            row.costPrice ??= 0;
            row.sellingPrice ??= 0;
            row.reorderLevel ??= 0;
            row.attributes ??= {};
          }
          if (table === 'priceLists') {
            row.isActive ??= true;
            row.isDefault ??= false;
            row.priority ??= 0;
            row.currency ??= 'USD';
          }
          if (table === 'priceListItems') {
            row.variantKey ??= row.variantId ?? 'DEFAULT';
            row.minQuantity ??= 1;
            row.discountPercent ??= 0;
          }
          if (table === 'warehouses') {
            row.warehouseType ??= WarehouseType.BRANCH_STORE;
            row.isDefault ??= false;
            row.isActive ??= true;
          }
          if (table === 'stockBalances') {
            row.variantKey ??= row.variantId ?? 'DEFAULT';
            row.quantityOnHand ??= 0;
            row.quantityReserved ??= 0;
            row.quantityIncoming ??= 0;
            row.averageCost ??= 0;
            row.version ??= 1;
          }
          if (table === 'inventoryLots') {
            row.variantKey ??= row.variantId ?? 'DEFAULT';
            row.quantityOnHand ??= 0;
            row.quantityReserved ??= 0;
            row.unitCost ??= 0;
          }
          if (table === 'inventorySerials') {
            row.variantKey ??= row.variantId ?? 'DEFAULT';
            row.status ??= SerialStatus.IN_STOCK;
            row.unitCost ??= 0;
          }
          if (table === 'stockMovements') {
            row.serialNumbers ??= [];
            row.occurredAt ??= now;
            row.unitCost ??= 0;
            row.totalCost ??= 0;
          }
          if (table === 'stockReservations') {
            row.status ??= StockReservationStatus.ACTIVE;
          }
          if (table === 'stockTransfers') {
            row.status ??= StockTransferStatus.DRAFT;
          }
          if (table === 'stockTransferItems') {
            row.serialNumbers ??= [];
          }
          if (table === 'stockAdjustmentItems') {
            row.serialNumbers ??= [];
            row.unitCost ??= 0;
          }
          if (table === 'stockCounts') {
            row.status ??= StockCountStatus.IN_PROGRESS;
          }
          if (table === 'lowStockAlerts') {
            row.variantKey ??= row.variantId ?? 'DEFAULT';
            row.status ??= LowStockAlertStatus.OPEN;
            row.lastNotifiedAt ??= now;
          }
          if (table === 'purchaseRequests') {
            row.status ??= PurchaseRequestStatus.DRAFT;
          }
          if (table === 'purchaseOrders') {
            row.status ??= PurchaseOrderStatus.DRAFT;
            row.currency ??= 'USD';
            row.subtotal ??= 0;
            row.taxTotal ??= 0;
            row.grandTotal ??= 0;
          }
          if (table === 'purchaseOrderItems') {
            row.quantityReceived ??= 0;
            row.quantityReturned ??= 0;
            row.taxRatePercent ??= 0;
            row.lineTotal ??= 0;
          }
          if (table === 'goodsReceipts') {
            row.receivedAt ??= now;
          }
          if (table === 'goodsReceiptItems') {
            row.serialNumbers ??= [];
          }
          if (table === 'purchaseReturns') {
            row.returnedAt ??= now;
          }
          if (table === 'purchaseReturnItems') {
            row.serialNumbers ??= [];
          }
          if (table === 'domainEvents') {
            row.status ??= DomainEventStatus.PENDING;
            row.payload ??= {};
            row.occurredAt ??= now;
          }
          if (table === 'accounts') {
            row.accountSubType ??= AccountSubType.OTHER_ASSET;
            row.cashFlowCategory ??= CashFlowCategory.OPERATING;
            row.allowPosting ??= true;
            row.isSystem ??= false;
            row.isActive ??= true;
          }
          if (table === 'fiscalYears' || table === 'fiscalPeriods') {
            row.status ??= FiscalPeriodStatus.OPEN;
          }
          if (table === 'journalEntries') {
            row.sourceType ??= JournalSourceType.MANUAL;
            row.status ??= JournalEntryStatus.DRAFT;
            row.currency ??= 'USD';
            row.exchangeRate ??= 1;
            row.totalDebit ??= 0;
            row.totalCredit ??= 0;
            row.baseTotalDebit ??= 0;
            row.baseTotalCredit ??= 0;
            row.requiresApproval ??= false;
            row.isReversal ??= false;
            if (
              (row.status === JournalEntryStatus.POSTED || row.status === JournalEntryStatus.REVERSED) &&
              (row.totalDebit !== row.totalCredit ||
                row.baseTotalDebit !== row.baseTotalCredit ||
                row.baseTotalDebit <= 0)
            ) {
              throw new Error('CHECK constraint violated: posted journal entry must balance');
            }
          }
          if (table === 'journalLines') {
            row.currency ??= 'USD';
            row.exchangeRate ??= 1;
            row.debitAmount ??= 0;
            row.creditAmount ??= 0;
            row.baseDebitAmount ??= 0;
            row.baseCreditAmount ??= 0;
          }
          if (table === 'accountingPostingRules') {
            row.requireApproval ??= false;
            row.autoPost ??= true;
            row.isActive ??= true;
          }
          if (table === 'arInvoices' || table === 'apBills') {
            row.documentType ??= ArApDocumentType.INVOICE;
            row.currency ??= 'USD';
            row.exchangeRate ??= 1;
            row.taxAmount ??= 0;
            row.paidAmount ??= 0;
            row.status ??= ArApDocumentStatus.OPEN;
          }
          if (table === 'bankAccounts') {
            row.accountNumberLast4 ??= '0000';
            row.currency ??= 'USD';
            row.isDefault ??= false;
            row.isActive ??= true;
            row.lastReconciledBalance ??= 0;
          }
          if (table === 'payments') {
            row.paymentMethod ??= PaymentMethod.BANK_TRANSFER;
            row.currency ??= 'USD';
            row.exchangeRate ??= 1;
            row.status ??= PaymentStatus.POSTED;
          }
          if (table === 'paymentAllocations') {
            row.fxGainLoss ??= 0;
            row.allocatedAt ??= now;
          }
          if (table === 'bankStatements') {
            row.status ??= BankStatementStatus.OPEN;
          }
          if (table === 'bankStatementLines') {
            row.status ??= BankStatementLineStatus.UNMATCHED;
          }
          if (table === 'expenses') {
            row.currency ??= 'USD';
            row.exchangeRate ??= 1;
            row.taxAmount ??= 0;
            row.status ??= ExpenseStatus.SUBMITTED;
          }
          if (table === 'commissionRecords') {
            row.currency ??= 'USD';
            row.status ??= CommissionStatus.POSTED;
          }
          if (table === 'financialAuditLogs') {
            row.beforeState ??= null;
            row.afterState ??= null;
          }
          if (table === 'salesQuotations') {
            row.revisionNumber ??= 1;
            row.status ??= SalesQuotationStatus.DRAFT;
            row.currency ??= 'USD';
            row.exchangeRate ??= 1;
            row.issueDate ??= now;
          }
          if (table === 'salesOrders') {
            row.status ??= SalesOrderStatus.DRAFT;
            row.currency ??= 'USD';
            row.exchangeRate ??= 1;
            row.orderDate ??= now;
            row.invoicedAmount ??= 0;
            row.paidAmount ??= 0;
          }
          if (table === 'salesOrderItems') {
            row.reservedQuantity ??= 0;
            row.deliveredQuantity ??= 0;
            row.invoicedQuantity ??= 0;
            row.returnedQuantity ??= 0;
            row.discountPercent ??= 0;
          }
          if (table === 'notificationTemplates') {
            row.isActive ??= true;
            row.whatsappApprovalStatus ??= WhatsAppApprovalStatus.NOT_APPLICABLE;
            row.variablesSchema ??= {};
          }
          if (table === 'webhookEndpoints') {
            row.isActive ??= true;
            row.httpMethod ??= 'POST';
            row.timeoutMs ??= 5000;
            row.headers ??= {};
          }
          if (table === 'workflowDefinitions') {
            row.status ??= WorkflowStatus.DRAFT;
            row.testModeEnabled ??= false;
            row.version ??= 1;
            row.defaultMaxRetries ??= 3;
            row.defaultBackoffSeconds ??= 30;
            row.timezone ??= 'UTC';
          }
          if (table === 'workflowExecutions') {
            row.status ??= WorkflowExecutionStatus.PENDING;
            row.isTestRun ??= false;
            row.simulateOnly ??= false;
            row.retryCount ??= 0;
            row.startedAt ??= now;
          }
          if (table === 'workflowStepExecutions') {
            row.status ??= WorkflowStepStatus.PENDING;
            row.attemptNumber ??= 1;
            row.maxRetries ??= 3;
            row.backoffSeconds ??= 30;
            row.isSensitive ??= false;
          }
          if (table === 'workflowApprovalRequests') {
            row.status ??= WorkflowApprovalStatus.PENDING;
          }
          if (table === 'salesDeliveries') {
            row.status ??= SalesDeliveryStatus.PENDING;
            row.totalCostOfGoodsSold ??= 0;
          }
          if (table === 'salesDeliveryItems') {
            row.serialNumbers ??= [];
            row.unitCost ??= 0;
            row.totalCost ??= 0;
          }
          if (table === 'salesInvoices') {
            row.status ??= SalesInvoiceStatus.ISSUED;
            row.currency ??= 'USD';
            row.exchangeRate ??= 1;
            row.discountAmount ??= 0;
            row.taxAmount ??= 0;
            row.cogsAmount ??= 0;
            row.paidAmount ??= 0;
            row.creditedAmount ??= 0;
          }
          if (table === 'salesPayments') {
            row.paymentMethod ??= PaymentMethod.BANK_TRANSFER;
            row.currency ??= 'USD';
            row.exchangeRate ??= 1;
          }
          if (table === 'salesPaymentAllocations') {
            row.allocatedAt ??= now;
          }
          if (table === 'salesCreditNotes') {
            row.status ??= SalesCreditNoteStatus.ISSUED;
            row.currency ??= 'USD';
            row.exchangeRate ??= 1;
            row.taxAmount ??= 0;
          }
          if (table === 'salesRefundRequests') {
            row.status ??= SalesRefundStatus.PENDING;
            row.refundMethod ??= PaymentMethod.BANK_TRANSFER;
            row.currency ??= 'USD';
            row.exchangeRate ??= 1;
          }
          if (table === 'salesReturns') {
            row.status ??= SalesReturnStatus.REQUESTED;
            row.returnDate ??= now;
            row.totalAmount ??= 0;
            row.totalRestockCost ??= 0;
          }
          if (table === 'salesReturnItems') {
            row.restockable ??= true;
            row.unitCost ??= 0;
            row.serialNumbers ??= [];
          }
          if (table === 'salesTargets') {
            row.currency ??= 'USD';
          }
          if (table === 'salesCommissionRules') {
            row.triggerOn ??= SalesCommissionTrigger.ON_INVOICE;
            row.isActive ??= true;
          }
          if (table === 'salesCommissions') {
            row.currency ??= 'USD';
            row.status ??= SalesCommissionStatus.ACCRUED;
            row.calculatedAt ??= now;
          }
          if (table === 'appNotifications') {
            row.category ??= NotificationCategory.SALES;
            row.isRead ??= false;
          }
          if (table === 'posTerminals' || table === 'retailPromotions' || table === 'loyaltyPrograms' || table === 'travelPackages') {
            row.isActive ??= true;
          }
          if (table === 'cashierSessions') {
            row.status ??= CashierSessionStatus.OPEN;
            row.openingFloat ??= 0;
            row.expectedCash ??= row.openingFloat;
            row.totalSalesAmount ??= 0;
            row.totalRefundAmount ??= 0;
            row.openedAt ??= now;
          }
          if (table === 'retailPromotions') {
            row.promotionType ??= RetailPromotionType.PERCENTAGE;
            row.minOrderAmount ??= 0;
            row.usageCount ??= 0;
          }
          if (table === 'loyaltyPrograms') {
            row.pointsPerCurrency ??= 1;
            row.currencyPerPoint ??= 0.05;
            row.minRedeemPoints ??= 10;
          }
          if (table === 'loyaltyAccounts') {
            row.pointsBalance ??= 0;
            row.lifetimeEarned ??= 0;
            row.lifetimeRedeemed ??= 0;
            row.tier ??= 'BRONZE';
          }
          if (table === 'posSales') {
            row.currency ??= 'USD';
            row.discountAmount ??= 0;
            row.loyaltyDiscountAmount ??= 0;
            row.taxAmount ??= 0;
            row.cogsAmount ??= 0;
            row.paymentMethod ??= RetailPaymentMethod.CASH;
            row.changeAmount ??= 0;
            row.loyaltyPointsEarned ??= 0;
            row.loyaltyPointsRedeemed ??= 0;
            row.soldAt ??= now;
          }
          if (table === 'onlineOrders') {
            row.status ??= OnlineOrderStatus.PLACED;
            row.deliveryStatus ??= DeliveryAssignmentStatus.UNASSIGNED;
            row.currency ??= 'USD';
            row.discountAmount ??= 0;
            row.loyaltyDiscountAmount ??= 0;
            row.taxAmount ??= 0;
            row.cogsAmount ??= 0;
            row.paidAmount ??= 0;
            row.paymentMethod ??= RetailPaymentMethod.CARD;
            row.loyaltyPointsEarned ??= 0;
            row.loyaltyPointsRedeemed ??= 0;
            row.placedAt ??= now;
          }
          if (table === 'retailReturns') {
            row.sourceType ??= RetailReturnSourceType.POS_SALE;
            row.status ??= RetailReturnStatus.PROCESSED;
            row.restockItems ??= true;
            row.refundMethod ??= RetailPaymentMethod.CASH;
            row.taxAmount ??= 0;
            row.restockCostAmount ??= 0;
            row.returnedAt ??= now;
          }
          if (table === 'travelInquiries') {
            row.status ??= TravelInquiryStatus.NEW;
            row.adultsCount ??= 1;
            row.childrenCount ??= 0;
            row.currency ??= 'USD';
          }
          if (table === 'travelPackages') {
            row.category ??= TravelPackageCategory.LEISURE;
            row.durationDays ??= 5;
            row.currency ??= 'USD';
            row.estimatedCost ??= 0;
            row.inclusionsJson ??= [];
            row.itineraryTemplateJson ??= [];
          }
          if (table === 'travelQuotations') {
            row.revisionNumber ??= 1;
            row.status ??= TravelQuotationStatus.DRAFT;
            row.travelerCount ??= 1;
            row.currency ??= 'USD';
            row.estimatedCost ??= 0;
            row.taxAmount ??= 0;
            row.lineItemsJson ??= [];
          }
          if (table === 'travelBookings') {
            row.status ??= TravelBookingStatus.DRAFT;
            row.currency ??= 'USD';
            row.taxAmount ??= 0;
            row.totalSupplierCost ??= 0;
            row.grossMarginAmount ??= 0;
            row.paidAmount ??= 0;
            row.balanceDue ??= row.totalSellingAmount ?? 0;
          }
          if (table === 'travelBookingPassengers') {
            row.passengerType ??= 'ADULT';
            row.isLeadPassenger ??= false;
          }
          if (table === 'travelFlightSegments' || table === 'travelHotelReservations' || table === 'travelSupplierBookings') {
            row.status ??= TravelSegmentStatus.RESERVED;
            row.cabinClass ??= 'ECONOMY';
            row.roomType ??= 'STANDARD';
            row.roomCount ??= 1;
            row.currency ??= 'USD';
          }
          if (table === 'travelVisaCases') {
            row.status ??= TravelVisaStatus.DRAFT;
          }
          if (table === 'travelDocuments') {
            row.mimeType ??= 'application/pdf';
            row.fileSizeBytes ??= 0;
            row.isVerified ??= false;
          }
          if (table === 'travelCostLines') {
            row.currency ??= 'USD';
            row.incurredAt ??= now;
          }
          if (table === 'travelAgentCommissions') {
            row.currency ??= 'USD';
            row.status ??= TravelCommissionStatus.ACCRUED;
            row.calculatedAt ??= now;
          }
          if (table === 'travelPaymentInstallments') {
            row.amountPaid ??= 0;
            row.currency ??= 'USD';
            row.status ??= TravelInstallmentStatus.SCHEDULED;
          }
          if (table === 'aiPromptTemplates') {
            row.companyId ??= null;
            row.version ??= 1;
            row.status ??= AiPromptStatus.DRAFT;
            row.temperature ??= 0;
            row.isDefault ??= false;
          }
          if (table === 'aiUsagePolicies') {
            row.isEnabled ??= true;
            row.preferredProvider ??= AiProviderKind.LOCAL_DETERMINISTIC;
            row.allowExternalProvider ??= false;
            row.redactSensitiveFields ??= true;
            row.dailyRequestLimit ??= 200;
            row.dailyTokenLimit ??= 250000;
            row.monthlyCostLimitUsd ??= 50;
          }
          if (table === 'aiInteractionLogs') {
            row.provider ??= AiProviderKind.LOCAL_DETERMINISTIC;
            row.verifiedMetricsJson ??= {};
            row.redactionCount ??= 0;
            row.redactedFieldsJson ??= [];
            row.promptTokens ??= 0;
            row.completionTokens ??= 0;
            row.totalTokens ??= 0;
            row.estimatedCostUsd ??= 0;
            row.latencyMs ??= 0;
            row.blockedReason ??= null;
            row.idempotencyKey ??= null;
          }
          if (table === 'aiToolExecutionLogs') {
            row.status ??= AiToolExecutionStatus.SUCCESS;
            row.inputRedactedJson ??= {};
            row.outputSummaryJson ??= {};
            row.recordCount ??= 0;
            row.durationMs ??= 0;
            row.executedAt ??= now;
          }
          if (table === 'aiActionProposals') {
            row.status ??= AiProposalStatus.PENDING;
          }

          list().push(row);

          if (table === 'users' && nestedOAuth) {
            this.state.userOAuthIdentities.push({
              id: crypto.randomUUID(),
              userId: row.id,
              provider: nestedOAuth.provider ?? OAuthProvider.GOOGLE,
              createdAt: now,
              updatedAt: now,
              ...clone(nestedOAuth),
            });
          }

          return hydrate(table, row, args.include, args.select);
        },
        createMany: async (args: Row) => {
          const items = Array.isArray(args.data) ? args.data : [];
          for (const item of items) {
            await makeRepo(table).create({ data: item });
          }
          return { count: items.length };
        },
        update: async (args: Row) => {
          if (table === 'generalLedgerEntries' || table === 'financialAuditLogs') {
            throw new Error(`Append-only table '${table}' cannot be updated`);
          }
          const row = findMatches(args.where)[0];
          if (!row) throw new Error(`Record not found in ${table}`);
          if (table === 'journalEntries') {
            if (row.status === JournalEntryStatus.REVERSED) {
              throw new Error('Reversed journal entries cannot be modified');
            }
            if (row.status === JournalEntryStatus.POSTED && args.data.status !== JournalEntryStatus.REVERSED) {
              throw new Error('Posted journal entries are immutable');
            }
          }
          for (const [k, v] of Object.entries(args.data)) {
            if (v && typeof v === 'object' && 'increment' in v) {
              row[k] = Number(row[k] ?? 0) + Number((v as Row).increment);
            } else if (v !== undefined) {
              row[k] = clone(v);
            }
          }
          if (
            table === 'journalEntries' &&
            (row.status === JournalEntryStatus.POSTED || row.status === JournalEntryStatus.REVERSED) &&
            (row.totalDebit !== row.totalCredit ||
              row.baseTotalDebit !== row.baseTotalCredit ||
              row.baseTotalDebit <= 0)
          ) {
            throw new Error('CHECK constraint violated: posted journal entry must balance');
          }
          row.updatedAt = new Date();
          return hydrate(table, row, args.include, args.select);
        },
        updateMany: async (args: Row) => {
          const rows = findMatches(args.where);
          for (const row of rows) {
            for (const [k, v] of Object.entries(args.data)) {
              if (v && typeof v === 'object' && 'increment' in v) {
                row[k] = Number(row[k] ?? 0) + Number((v as Row).increment);
              } else if (v && typeof v === 'object' && 'decrement' in v) {
                row[k] = Number(row[k] ?? 0) - Number((v as Row).decrement);
              } else if (v !== undefined) {
                row[k] = clone(v);
              }
            }
            row.updatedAt = new Date();
          }
          return { count: rows.length };
        },
        upsert: async (args: Row) => {
          const existing = findMatches(args.where)[0];
          if (existing) {
            return makeRepo(table).update({
              where: { id: existing.id },
              data: args.update,
              include: args.include,
              select: args.select,
            });
          }
          return makeRepo(table).create({
            data: args.create,
            include: args.include,
            select: args.select,
          });
        },
        delete: async (args: Row) => {
          if (table === 'generalLedgerEntries' || table === 'financialAuditLogs') {
            throw new Error(`Append-only table '${table}' cannot be deleted`);
          }
          const idx = list().findIndex((row) => enforceRls(table, row) && matchesRow(row, resolveUniqueWhere(args.where)));
          if (idx === -1) throw new Error(`Record not found in ${table}`);
          if (
            table === 'journalEntries' &&
            (list()[idx]!.status === JournalEntryStatus.POSTED ||
              list()[idx]!.status === JournalEntryStatus.REVERSED)
          ) {
            throw new Error('Posted or reversed journal entries are immutable and cannot be deleted');
          }
          const [removed] = list().splice(idx, 1);
          return clone(removed);
        },
        deleteMany: async (args: Row = {}) => {
          const toDelete = new Set(findMatches(args.where).map((r) => r.id));
          const before = list().length;
          this.state[table] = list().filter((r) => !toDelete.has(r.id)) as any;
          return { count: before - list().length };
        },
      };
    };

    return {
      user: makeRepo('users'),
      userOAuthIdentity: makeRepo('userOAuthIdentities'),
      userSession: makeRepo('userSessions'),
      authToken: makeRepo('authTokens'),
      tenant: makeRepo('tenants'),
      company: makeRepo('companies'),
      branch: makeRepo('branches'),
      businessModule: makeRepo('businessModules'),
      tenantModule: makeRepo('tenantModules'),
      companyModule: makeRepo('companyModules'),
      permission: makeRepo('permissions'),
      role: makeRepo('roles'),
      rolePermission: makeRepo('rolePermissions'),
      tenantMembership: makeRepo('tenantMemberships'),
      membershipRoleAssignment: makeRepo('membershipRoleAssignments'),
      invitation: makeRepo('invitations'),
      auditLog: makeRepo('auditLogs'),
      crmParty: makeRepo('crmParties'),
      crmSegment: makeRepo('crmSegments'),
      crmPartySegment: makeRepo('crmPartySegments'),
      crmLeadSource: makeRepo('crmLeadSources'),
      crmLostReason: makeRepo('crmLostReasons'),
      crmPipeline: makeRepo('crmPipelines'),
      crmPipelineStage: makeRepo('crmPipelineStages'),
      crmImportBatch: makeRepo('crmImportBatches'),
      crmLead: makeRepo('crmLeads'),
      crmActivity: makeRepo('crmActivities'),
      crmTask: makeRepo('crmTasks'),
      crmNote: makeRepo('crmNotes'),
      crmAttachment: makeRepo('crmAttachments'),
      productCategory: makeRepo('productCategories'),
      productBrand: makeRepo('productBrands'),
      taxRate: makeRepo('taxRates'),
      product: makeRepo('products'),
      productVariant: makeRepo('productVariants'),
      priceList: makeRepo('priceLists'),
      priceListItem: makeRepo('priceListItems'),
      warehouse: makeRepo('warehouses'),
      stockBalance: makeRepo('stockBalances'),
      inventoryLot: makeRepo('inventoryLots'),
      inventorySerial: makeRepo('inventorySerials'),
      stockMovement: makeRepo('stockMovements'),
      stockReservation: makeRepo('stockReservations'),
      stockTransfer: makeRepo('stockTransfers'),
      stockTransferItem: makeRepo('stockTransferItems'),
      stockAdjustment: makeRepo('stockAdjustments'),
      stockAdjustmentItem: makeRepo('stockAdjustmentItems'),
      stockCount: makeRepo('stockCounts'),
      stockCountItem: makeRepo('stockCountItems'),
      lowStockAlert: makeRepo('lowStockAlerts'),
      purchaseRequest: makeRepo('purchaseRequests'),
      purchaseRequestItem: makeRepo('purchaseRequestItems'),
      purchaseOrder: makeRepo('purchaseOrders'),
      purchaseOrderItem: makeRepo('purchaseOrderItems'),
      goodsReceipt: makeRepo('goodsReceipts'),
      goodsReceiptItem: makeRepo('goodsReceiptItems'),
      purchaseReturn: makeRepo('purchaseReturns'),
      purchaseReturnItem: makeRepo('purchaseReturnItems'),
      domainEvent: makeRepo('domainEvents'),
      account: makeRepo('accounts'),
      currencyExchangeRate: makeRepo('currencyExchangeRates'),
      fiscalYear: makeRepo('fiscalYears'),
      fiscalPeriod: makeRepo('fiscalPeriods'),
      journalEntry: makeRepo('journalEntries'),
      journalLine: makeRepo('journalLines'),
      generalLedgerEntry: makeRepo('generalLedgerEntries'),
      accountingPostingRule: makeRepo('accountingPostingRules'),
      arInvoice: makeRepo('arInvoices'),
      apBill: makeRepo('apBills'),
      bankAccount: makeRepo('bankAccounts'),
      payment: makeRepo('payments'),
      paymentAllocation: makeRepo('paymentAllocations'),
      bankStatement: makeRepo('bankStatements'),
      bankStatementLine: makeRepo('bankStatementLines'),
      expense: makeRepo('expenses'),
      commissionRecord: makeRepo('commissionRecords'),
      financialAuditLog: makeRepo('financialAuditLogs'),
      salesQuotation: makeRepo('salesQuotations'),
      salesQuotationItem: makeRepo('salesQuotationItems'),
      salesOrder: makeRepo('salesOrders'),
      salesOrderItem: makeRepo('salesOrderItems'),
      salesDelivery: makeRepo('salesDeliveries'),
      salesDeliveryItem: makeRepo('salesDeliveryItems'),
      salesInvoice: makeRepo('salesInvoices'),
      salesInvoiceItem: makeRepo('salesInvoiceItems'),
      salesPayment: makeRepo('salesPayments'),
      salesPaymentAllocation: makeRepo('salesPaymentAllocations'),
      salesCreditNote: makeRepo('salesCreditNotes'),
      salesCreditNoteItem: makeRepo('salesCreditNoteItems'),
      salesRefundRequest: makeRepo('salesRefundRequests'),
      salesReturn: makeRepo('salesReturns'),
      salesReturnItem: makeRepo('salesReturnItems'),
      salesTarget: makeRepo('salesTargets'),
      salesCommissionRule: makeRepo('salesCommissionRules'),
      salesCommission: makeRepo('salesCommissions'),
      appNotification: makeRepo('appNotifications'),
      notificationTemplate: makeRepo('notificationTemplates'),
      webhookEndpoint: makeRepo('webhookEndpoints'),
      workflowDefinition: makeRepo('workflowDefinitions'),
      workflowExecution: makeRepo('workflowExecutions'),
      workflowStepExecution: makeRepo('workflowStepExecutions'),
      workflowApprovalRequest: makeRepo('workflowApprovalRequests'),
      communicationDeliveryLog: makeRepo('communicationDeliveryLogs'),
      posTerminal: makeRepo('posTerminals'),
      cashierSession: makeRepo('cashierSessions'),
      retailPromotion: makeRepo('retailPromotions'),
      loyaltyProgram: makeRepo('loyaltyPrograms'),
      loyaltyAccount: makeRepo('loyaltyAccounts'),
      loyaltyTransaction: makeRepo('loyaltyTransactions'),
      posSale: makeRepo('posSales'),
      posSaleItem: makeRepo('posSaleItems'),
      onlineOrder: makeRepo('onlineOrders'),
      onlineOrderItem: makeRepo('onlineOrderItems'),
      retailReturn: makeRepo('retailReturns'),
      retailReturnItem: makeRepo('retailReturnItems'),
      travelInquiry: makeRepo('travelInquiries'),
      travelPackage: makeRepo('travelPackages'),
      travelQuotation: makeRepo('travelQuotations'),
      travelBooking: makeRepo('travelBookings'),
      travelBookingPassenger: makeRepo('travelBookingPassengers'),
      travelFlightSegment: makeRepo('travelFlightSegments'),
      travelHotelReservation: makeRepo('travelHotelReservations'),
      travelSupplierBooking: makeRepo('travelSupplierBookings'),
      travelVisaCase: makeRepo('travelVisaCases'),
      travelDocument: makeRepo('travelDocuments'),
      travelItineraryItem: makeRepo('travelItineraryItems'),
      travelCostLine: makeRepo('travelCostLines'),
      travelAgentCommission: makeRepo('travelAgentCommissions'),
      travelPaymentInstallment: makeRepo('travelPaymentInstallments'),
      aiPromptTemplate: makeRepo('aiPromptTemplates'),
      aiUsagePolicy: makeRepo('aiUsagePolicies'),
      aiInteractionLog: makeRepo('aiInteractionLogs'),
      aiToolExecutionLog: makeRepo('aiToolExecutionLogs'),
      aiActionProposal: makeRepo('aiActionProposals'),
    };
  }
}
