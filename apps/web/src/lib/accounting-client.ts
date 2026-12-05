import {
  apiRequest,
  BranchRecord,
  CompanyRecord,
  CrmParty,
  TenantMemberRecord,
  TenantModuleInstallRecord,
} from './crm-client';
import {
  evaluateTenantModuleEntitlement,
  ResourceCollector,
  type ResourceLoadFailure,
} from './resource-loader';
import { DomainEventRecord, TaxRateRecord } from './operations-client';

export function formatMoney(value: string | number | null | undefined, currency = 'USD'): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return `0.00 ${currency}`;
  return `${num.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}

export function todayDateInput(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface GlAccountRecord {
  id: string;
  companyId: string;
  parentId: string | null;
  code: string;
  name: string;
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
  accountSubType: string;
  normalBalance: 'DEBIT' | 'CREDIT';
  cashFlowCategory: 'OPERATING' | 'INVESTING' | 'FINANCING' | 'CASH_EQUIVALENT' | 'NONE';
  currency: string | null;
  allowPosting: boolean;
  isSystem: boolean;
  isActive: boolean;
  description: string | null;
  parent?: { id: string; code: string; name: string } | null;
}

export interface ExchangeRateRecord {
  id: string;
  fromCurrency: string;
  toCurrency: string;
  rate: string | number;
  effectiveDate: string;
}

export interface FiscalPeriodRecord {
  id: string;
  code: string;
  name: string;
  periodNumber: number;
  startDate: string;
  endDate: string;
  status: 'OPEN' | 'CLOSING' | 'CLOSED' | 'LOCKED';
  closingJournalId: string | null;
  fiscalYear?: { id: string; code: string; name: string; status: string };
}

export interface PostingRuleRecord {
  id: string;
  code: string;
  name: string;
  eventType: string;
  requireApproval: boolean;
  autoPost: boolean;
  isActive: boolean;
  debitAccount?: { id: string; code: string; name: string };
  creditAccount?: { id: string; code: string; name: string };
  taxAccount?: { id: string; code: string; name: string } | null;
}

export interface JournalLineRecord {
  id: string;
  lineNumber: number;
  accountId: string;
  description: string | null;
  debitAmount: string | number;
  creditAmount: string | number;
  baseDebitAmount: string | number;
  baseCreditAmount: string | number;
  account?: { id: string; code: string; name: string; accountType: string };
  party?: { id: string; code: string; name: string } | null;
}

export interface JournalEntryRecord {
  id: string;
  entryNumber: string;
  entryDate: string;
  postingDate: string | null;
  sourceType: string;
  referenceNumber: string | null;
  description: string;
  currency: string;
  exchangeRate: string | number;
  totalDebit: string | number;
  totalCredit: string | number;
  baseTotalDebit: string | number;
  baseTotalCredit: string | number;
  requiresApproval: boolean;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'POSTED' | 'REVERSED' | 'VOIDED';
  isReversal: boolean;
  reversedEntryId: string | null;
  fiscalPeriod?: { id: string; code: string; status: string };
  createdBy?: { id: string; displayName: string; email: string };
  lines: JournalLineRecord[];
}

export interface ArInvoiceRecord {
  id: string;
  documentType: string;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  currency: string;
  exchangeRate: string | number;
  subtotal: string | number;
  taxAmount: string | number;
  totalAmount: string | number;
  baseTotalAmount: string | number;
  paidAmount: string | number;
  balanceAmount: string | number;
  status: 'DRAFT' | 'OPEN' | 'PARTIALLY_PAID' | 'PAID' | 'VOIDED';
  party?: { id: string; code: string; name: string };
  journalEntry?: { id: string; entryNumber: string; status: string } | null;
}

export interface ApBillRecord {
  id: string;
  documentType: string;
  billNumber: string;
  vendorInvoiceNo: string | null;
  issueDate: string;
  dueDate: string;
  currency: string;
  exchangeRate: string | number;
  subtotal: string | number;
  taxAmount: string | number;
  totalAmount: string | number;
  paidAmount: string | number;
  balanceAmount: string | number;
  status: 'DRAFT' | 'OPEN' | 'PARTIALLY_PAID' | 'PAID' | 'VOIDED';
  party?: { id: string; code: string; name: string } | null;
  journalEntry?: { id: string; entryNumber: string; status: string } | null;
}

export interface BankAccountRecord {
  id: string;
  code: string;
  name: string;
  bankName: string;
  accountNumberLast4: string;
  currency: string;
  glAccountId: string;
  bookBalance: number;
  lastReconciledBalance: string | number;
  lastReconciledAt: string | null;
  glAccount?: { id: string; code: string; name: string };
}

export interface PaymentRecord {
  id: string;
  paymentNumber: string;
  direction: 'INBOUND' | 'OUTBOUND';
  paymentType: string;
  paymentDate: string;
  currency: string;
  exchangeRate: string | number;
  amount: string | number;
  baseAmount: string | number;
  unallocatedAmount: string | number;
  status: string;
  party?: { id: string; code: string; name: string } | null;
  bankAccount?: { id: string; code: string; name: string; currency: string };
  allocations: Array<{
    id: string;
    allocatedAmount: string | number;
    fxGainLoss: string | number;
    arInvoice?: { id: string; invoiceNumber: string } | null;
    apBill?: { id: string; billNumber: string } | null;
  }>;
}

export interface ExpenseRecord {
  id: string;
  expenseNumber: string;
  expenseDate: string;
  currency: string;
  netAmount: string | number;
  taxAmount: string | number;
  totalAmount: string | number;
  description: string;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'POSTED' | 'REJECTED';
  expenseAccount?: { id: string; code: string; name: string };
  paymentBankAccount?: { id: string; code: string; name: string } | null;
  submittedBy?: { id: string; displayName: string };
  journalEntry?: { id: string; entryNumber: string; status: string } | null;
}

export interface CommissionRecordItem {
  id: string;
  commissionNumber: string;
  sourceRef: string;
  baseSalesAmount: string | number;
  commissionRatePercent: string | number;
  commissionAmount: string | number;
  currency: string;
  status: string;
  salesperson?: { id: string; displayName: string; email: string };
  accrualJournal?: { id: string; entryNumber: string } | null;
}

export interface BankStatementRecord {
  id: string;
  statementNumber: string;
  statementDate: string;
  openingBalance: string | number;
  closingBalance: string | number;
  status: 'OPEN' | 'RECONCILED';
  bankAccount?: { id: string; code: string; name: string; currency: string };
  lines: Array<{
    id: string;
    lineDate: string;
    description: string;
    amount: string | number;
    status: 'UNMATCHED' | 'MATCHED' | 'ADJUSTED';
  }>;
}

export interface TrialBalanceReport {
  rows: Array<{
    accountId: string;
    code: string;
    name: string;
    accountType: string;
    periodDebit: number;
    periodCredit: number;
    debitBalance: number;
    creditBalance: number;
  }>;
  totalDebitBalance: number;
  totalCreditBalance: number;
  isBalanced: boolean;
}

export interface ProfitAndLossReport {
  revenueAccounts: Array<{ accountId: string; code: string; name: string; amount: number }>;
  cogsAccounts: Array<{ accountId: string; code: string; name: string; amount: number }>;
  operatingExpenseAccounts: Array<{ accountId: string; code: string; name: string; amount: number }>;
  totalRevenue: number;
  totalCogs: number;
  grossProfit: number;
  totalOperatingExpenses: number;
  netIncome: number;
}

export interface BalanceSheetReport {
  assets: Array<{ accountId: string; code: string; name: string; balance: number }>;
  liabilities: Array<{ accountId: string; code: string; name: string; balance: number }>;
  equity: Array<{ accountId: string; code: string; name: string; balance: number }>;
  currentPeriodNetIncome: number;
  totalAssets: number;
  totalLiabilities: number;
  totalEquity: number;
  totalLiabilitiesAndEquity: number;
  isBalanced: boolean;
  balanceDifference: number;
}

export interface CashFlowReport {
  operatingActivities: {
    netIncome: number;
    workingCapitalAdjustments: number;
    netCashFromOperating: number;
  };
  investingActivities: { netCashFromInvesting: number };
  financingActivities: { netCashFromFinancing: number };
  openingCashBalance: number;
  netCashChange: number;
  closingCashBalance: number;
  reconcilesWithCashLedger: boolean;
}

export interface GeneralLedgerRow {
  id: string;
  entryNumber: string;
  postingDate: string;
  sourceType: string;
  description: string | null;
  currency: string;
  baseDebitAmount: number;
  baseCreditAmount: number;
  runningBalance: number;
  account: { id: string; code: string; name: string; accountType: string };
}

export interface AgingReport {
  receivables: {
    count: number;
    buckets: Record<'CURRENT' | 'DAYS_1_30' | 'DAYS_31_60' | 'DAYS_61_90' | 'DAYS_90_PLUS' | 'TOTAL', number>;
  };
  payables: {
    count: number;
    buckets: Record<'CURRENT' | 'DAYS_1_30' | 'DAYS_31_60' | 'DAYS_61_90' | 'DAYS_90_PLUS' | 'TOTAL', number>;
  };
}

export interface FinancialAuditLogRecord {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  afterState: Record<string, unknown> | null;
  actor?: { id: string; displayName: string; email: string } | null;
}

export interface AccountingWorkspaceSnapshot {
  companies: CompanyRecord[];
  branches: BranchRecord[];
  members: TenantMemberRecord[];
  parties: CrmParty[];
  taxRates: TaxRateRecord[];
  tenantModules: TenantModuleInstallRecord[];
  accountingEnabled: boolean;
  moduleCheckKnown: boolean;
  moduleError: ResourceLoadFailure | null;
  resourceErrors: ResourceLoadFailure[];
  accounts: GlAccountRecord[];
  exchangeRates: ExchangeRateRecord[];
  fiscalPeriods: FiscalPeriodRecord[];
  postingRules: PostingRuleRecord[];
  journals: JournalEntryRecord[];
  arInvoices: ArInvoiceRecord[];
  apBills: ApBillRecord[];
  bankAccounts: BankAccountRecord[];
  payments: PaymentRecord[];
  expenses: ExpenseRecord[];
  commissions: CommissionRecordItem[];
  bankStatements: BankStatementRecord[];
  trialBalance: TrialBalanceReport | null;
  profitAndLoss: ProfitAndLossReport | null;
  balanceSheet: BalanceSheetReport | null;
  cashFlow: CashFlowReport | null;
  generalLedger: GeneralLedgerRow[];
  aging: AgingReport | null;
  auditLogs: FinancialAuditLogRecord[];
  domainEvents: DomainEventRecord[];
}

export async function fetchAccountingWorkspaceSnapshot(
  accessToken: string,
  tenantId: string,
  companyId: string,
): Promise<AccountingWorkspaceSnapshot> {
  const collector = new ResourceCollector();
  const [companies, tenantModulesOutcome, members] = await Promise.all([
    apiRequest<CompanyRecord[]>(accessToken, `/tenants/${tenantId}/companies?limit=100`),
    collector.settle(
      'tenantModules',
      'Business Modules',
      apiRequest<TenantModuleInstallRecord[]>(accessToken, `/business-modules/tenants/${tenantId}`),
      [],
    ),
    collector.load(
      'members',
      'Tenant Members',
      apiRequest<TenantMemberRecord[]>(accessToken, `/tenants/${tenantId}/members`),
      [],
    ),
  ]);

  const tenantModules = tenantModulesOutcome.data;
  const effectiveCompanyId = companyId || companies[0]?.id || '';
  const cq = effectiveCompanyId ? `companyId=${effectiveCompanyId}` : '';
  const appendCompany = (base: string) =>
    cq ? `${base}${base.includes('?') ? '&' : '?'}${cq}` : base;

  const branches = effectiveCompanyId
    ? await collector.load(
        'branches',
        'Branches',
        apiRequest<BranchRecord[]>(
          accessToken,
          `/tenants/${tenantId}/companies/${effectiveCompanyId}/branches?limit=100`,
        ),
        [],
      )
    : [];

  const entitlement = evaluateTenantModuleEntitlement('ACCOUNTING', tenantModulesOutcome);

  if (!entitlement.enabled) {
    return {
      companies,
      branches,
      members,
      parties: [],
      taxRates: [],
      tenantModules,
      accountingEnabled: false,
      moduleCheckKnown: entitlement.known,
      moduleError: entitlement.error,
      resourceErrors: collector.getErrors(),
      accounts: [],
      exchangeRates: [],
      fiscalPeriods: [],
      postingRules: [],
      journals: [],
      arInvoices: [],
      apBills: [],
      bankAccounts: [],
      payments: [],
      expenses: [],
      commissions: [],
      bankStatements: [],
      trialBalance: null,
      profitAndLoss: null,
      balanceSheet: null,
      cashFlow: null,
      generalLedger: [],
      aging: null,
      auditLogs: [],
      domainEvents: [],
    };
  }

  const [
    parties,
    taxRates,
    accounts,
    exchangeRates,
    fiscalPeriods,
    postingRules,
    journals,
    arInvoices,
    apBills,
    bankAccounts,
    payments,
    expenses,
    commissions,
    bankStatements,
    trialBalance,
    profitAndLoss,
    balanceSheet,
    cashFlow,
    generalLedger,
    aging,
    auditLogs,
    domainEvents,
  ] = await Promise.all([
    collector.load('parties', 'Customers & Parties', apiRequest<CrmParty[]>(accessToken, appendCompany(`/tenants/${tenantId}/crm/parties?limit=100`)), []),
    collector.load('taxRates', 'Tax Rates', apiRequest<TaxRateRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/catalog/tax-rates`)), []),
    collector.load('accounts', 'Chart of Accounts', apiRequest<GlAccountRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/accounts`)), []),
    collector.load('exchangeRates', 'Exchange Rates', apiRequest<ExchangeRateRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/exchange-rates`)), []),
    collector.load('fiscalPeriods', 'Fiscal Periods', apiRequest<FiscalPeriodRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/fiscal-periods`)), []),
    collector.load('postingRules', 'Posting Rules', apiRequest<PostingRuleRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/posting-rules`)), []),
    collector.load('journals', 'Journal Entries', apiRequest<JournalEntryRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/journals?limit=50`)), []),
    collector.load('arInvoices', 'AR Invoices', apiRequest<ArInvoiceRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/ar-invoices`)), []),
    collector.load('apBills', 'AP Bills', apiRequest<ApBillRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/ap-bills`)), []),
    collector.load('bankAccounts', 'Bank Accounts', apiRequest<BankAccountRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/bank-accounts`)), []),
    collector.load('payments', 'Accounting Payments', apiRequest<PaymentRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/payments`)), []),
    collector.load('expenses', 'Expenses', apiRequest<ExpenseRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/expenses`)), []),
    collector.load('commissions', 'Commissions', apiRequest<CommissionRecordItem[]>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/commissions`)), []),
    collector.load('bankStatements', 'Bank Statements', apiRequest<BankStatementRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/bank-statements`)), []),
    collector.load('trialBalance', 'Trial Balance Report', apiRequest<TrialBalanceReport>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/reports/trial-balance`)), null),
    collector.load('profitAndLoss', 'Profit & Loss Report', apiRequest<ProfitAndLossReport>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/reports/profit-and-loss`)), null),
    collector.load('balanceSheet', 'Balance Sheet Report', apiRequest<BalanceSheetReport>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/reports/balance-sheet`)), null),
    collector.load('cashFlow', 'Cash Flow Report', apiRequest<CashFlowReport>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/reports/cash-flow`)), null),
    collector.load('generalLedger', 'General Ledger Report', apiRequest<GeneralLedgerRow[]>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/reports/general-ledger`)), []),
    collector.load('aging', 'AR/AP Aging Report', apiRequest<AgingReport>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/reports/aging`)), null),
    collector.load('auditLogs', 'Financial Audit Logs', apiRequest<FinancialAuditLogRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/accounting/audit-logs?limit=40`)), []),
    collector.load('domainEvents', 'Domain Events', apiRequest<DomainEventRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/inventory/domain-events?limit=40`)), []),
  ]);

  return {
    companies,
    branches,
    members,
    parties,
    taxRates,
    tenantModules,
    accountingEnabled: true,
    moduleCheckKnown: true,
    moduleError: null,
    resourceErrors: collector.getErrors(),
    accounts,
    exchangeRates,
    fiscalPeriods,
    postingRules,
    journals,
    arInvoices,
    apBills,
    bankAccounts,
    payments,
    expenses,
    commissions,
    bankStatements,
    trialBalance,
    profitAndLoss,
    balanceSheet,
    cashFlow,
    generalLedger,
    aging,
    auditLogs,
    domainEvents,
  };
}
