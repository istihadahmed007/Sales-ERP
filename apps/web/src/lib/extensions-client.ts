import {
  apiRequest,
  BranchRecord,
  CompanyRecord,
  CrmParty,
  TenantMemberRecord,
  TenantModuleInstallRecord,
} from './crm-client';
import { ProductRecord, WarehouseRecord } from './operations-client';

export interface CompanyModuleOverrideRecord {
  id: string;
  tenantId: string;
  companyId: string;
  moduleId: string;
  isEnabled: boolean;
  module: { id: string; key: string; name: string; category: string };
}

export interface PosTerminalRecord {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string;
  code: string;
  name: string;
  isActive: boolean;
  branch?: { id: string; code: string; name: string };
  warehouse?: { id: string; code: string; name: string };
}

export interface CashierSessionRecord {
  id: string;
  companyId: string;
  branchId: string;
  terminalId: string;
  sessionNumber: string;
  status: 'OPEN' | 'CLOSED';
  openingFloat: string | number;
  expectedCash: string | number;
  closingCountedCash?: string | number | null;
  cashVariance?: string | number | null;
  totalSalesAmount: string | number;
  totalRefundAmount: string | number;
  openedAt: string;
  closedAt?: string | null;
  terminal?: { id: string; code: string; name: string; warehouseId: string };
  cashier?: { id: string; displayName: string; email: string };
}

export interface PosSaleRecord {
  id: string;
  companyId: string;
  receiptNumber: string;
  currency: string;
  subtotalAmount: string | number;
  discountAmount: string | number;
  loyaltyDiscountAmount: string | number;
  taxAmount: string | number;
  totalAmount: string | number;
  paymentMethod: 'CASH' | 'CARD' | 'MOBILE_WALLET' | 'BANK_TRANSFER';
  loyaltyPointsEarned: number;
  loyaltyPointsRedeemed: number;
  soldAt: string;
  customer?: { id: string; code: string; name: string } | null;
  items?: Array<{ id: string; nameSnapshot: string; skuSnapshot: string; quantity: string | number; lineTotal: string | number }>;
}

export interface OnlineOrderRecord {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string;
  orderNumber: string;
  status: 'PLACED' | 'RESERVED' | 'PICKING' | 'PACKED' | 'DISPATCHED' | 'DELIVERED' | 'CANCELLED';
  deliveryStatus: 'UNASSIGNED' | 'ASSIGNED' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED';
  shippingAddress: string;
  trackingCode?: string | null;
  vehicleInfo?: string | null;
  currency: string;
  totalAmount: string | number;
  paidAmount: string | number;
  placedAt: string;
  customer?: { id: string; code: string; name: string } | null;
  assignedDriver?: { id: string; displayName: string; email: string } | null;
}

export interface RetailReturnRecord {
  id: string;
  returnNumber: string;
  sourceType: 'POS_SALE' | 'ONLINE_ORDER';
  totalRefundAmount: string | number;
  restockItems: boolean;
  refundMethod: string;
  reason: string;
  returnedAt: string;
  customer?: { id: string; code: string; name: string } | null;
}

export interface RetailPromotionRecord {
  id: string;
  code: string;
  name: string;
  promotionType: 'PERCENTAGE' | 'FIXED_AMOUNT';
  discountValue: string | number;
  minOrderAmount: string | number;
  usageCount: number;
  isActive: boolean;
}

export interface LoyaltyProgramRecord {
  id: string;
  companyId: string;
  name: string;
  pointsPerCurrency: string | number;
  currencyPerPoint: string | number;
  minRedeemPoints: number;
  isActive: boolean;
}

export interface LoyaltyAccountRecord {
  id: string;
  customerId: string;
  pointsBalance: number;
  lifetimeEarned: number;
  lifetimeRedeemed: number;
  tier: string;
  customer?: { id: string; code: string; name: string; email?: string | null };
}

export interface RetailReportSummary {
  posSalesCount: number;
  posRevenue: number;
  onlineOrdersCount: number;
  onlineRevenue: number;
  grossRetailRevenue: number;
  returnsCount: number;
  totalRefunds: number;
  netRetailRevenue: number;
  openSessionsCount: number;
  closedSessionsCount: number;
  totalCashVariance: number;
  activePromotionsCount: number;
  loyaltyOutstandingPoints: number;
}

export interface RetailWorkspaceSnapshot {
  companies: CompanyRecord[];
  branches: BranchRecord[];
  members: TenantMemberRecord[];
  customers: CrmParty[];
  products: ProductRecord[];
  warehouses: WarehouseRecord[];
  companyModules: CompanyModuleOverrideRecord[];
  retailEnabledForCompany: boolean;
  terminals: PosTerminalRecord[];
  sessions: CashierSessionRecord[];
  posSales: PosSaleRecord[];
  onlineOrders: OnlineOrderRecord[];
  returns: RetailReturnRecord[];
  promotions: RetailPromotionRecord[];
  loyaltyPrograms: LoyaltyProgramRecord[];
  loyaltyAccounts: LoyaltyAccountRecord[];
  report: RetailReportSummary | null;
}

export interface TravelInquiryRecord {
  id: string;
  inquiryNumber: string;
  status: 'NEW' | 'QUALIFIED' | 'QUOTED' | 'BOOKED' | 'LOST';
  customerName: string;
  destination: string;
  adultsCount: number;
  childrenCount: number;
  estimatedBudget?: string | number | null;
  currency: string;
  crmLead?: { id: string; code: string; title: string } | null;
}

export interface TravelPackageRecord {
  id: string;
  code: string;
  name: string;
  category: string;
  destination: string;
  durationDays: number;
  currency: string;
  basePrice: string | number;
  estimatedCost: string | number;
  isActive: boolean;
}

export interface TravelQuotationRecord {
  id: string;
  quotationNumber: string;
  revisionNumber: number;
  status: 'DRAFT' | 'APPROVED' | 'REJECTED' | 'CONVERTED' | 'SUPERSEDED';
  destination: string;
  currency: string;
  sellingPrice: string | number;
  taxAmount: string | number;
  totalAmount: string | number;
  customer?: { id: string; code: string; name: string } | null;
}

export interface TravelBookingRecord {
  id: string;
  companyId: string;
  branchId?: string | null;
  bookingNumber: string;
  status: 'DRAFT' | 'CONFIRMED' | 'TICKETED' | 'IN_TRAVEL' | 'COMPLETED' | 'CANCELLED';
  destination: string;
  departureDate?: string | null;
  currency: string;
  totalSellingAmount: string | number;
  totalSupplierCost: string | number;
  grossMarginAmount: string | number;
  paidAmount: string | number;
  balanceDue: string | number;
  arInvoiceId?: string | null;
  customer?: { id: string; code: string; name: string; email?: string | null } | null;
  passengers?: Array<{ id: string; fullName: string; passportNumber?: string | null; passengerType: string }>;
  flights?: Array<{ id: string; airlineCode: string; flightNumber: string; originAirport: string; destinationAirport: string; pnrCode?: string | null }>;
  hotels?: Array<{ id: string; hotelName: string; city: string; confirmationNumber?: string | null; roomType: string }>;
  supplierBookings?: Array<{ id: string; supplierType: string; confirmationRef: string; costAmount: string | number; apBillId?: string | null; supplier?: { name: string } }>;
  itineraryItems?: Array<{ id: string; dayNumber: number; title: string; location?: string | null; activityTime?: string | null }>;
  costLines?: Array<{ id: string; category: string; description: string; costAmount: string | number; apBillId?: string | null }>;
  installments?: Array<{ id: string; installmentNumber: number; title: string; dueDate: string; amountDue: string | number; amountPaid: string | number; status: string; paymentId?: string | null }>;
  commissions?: Array<{ id: string; ratePercent: string | number; commissionAmount: string | number; status: string }>;
}

export interface TravelVisaCaseRecord {
  id: string;
  caseNumber: string;
  country: string;
  visaType: string;
  applicationRef?: string | null;
  status: 'DRAFT' | 'DOCUMENTS_COLLECTED' | 'SUBMITTED' | 'BIOMETRICS_DONE' | 'APPROVED' | 'REJECTED' | 'ISSUED';
  booking?: { id: string; bookingNumber: string } | null;
  passenger?: { id: string; fullName: string } | null;
}

export interface TravelDocumentRecord {
  id: string;
  documentType: string;
  title: string;
  fileName: string;
  checksumSha256: string;
  expiresAt?: string | null;
  isVerified: boolean;
  booking?: { id: string; bookingNumber: string } | null;
}

export interface TravelCommissionRecord {
  id: string;
  baseAmount: string | number;
  ratePercent: string | number;
  commissionAmount: string | number;
  currency: string;
  status: string;
  accountingCommissionId?: string | null;
  booking?: { id: string; bookingNumber: string; destination: string } | null;
  agent?: { id: string; displayName: string; email: string } | null;
}

export interface TravelReportSummary {
  inquiriesCount: number;
  bookingsCount: number;
  confirmedBookingsCount: number;
  totalSelling: number;
  totalSupplierCost: number;
  totalGrossMargin: number;
  marginPercent: number;
  totalCollected: number;
  totalReceivable: number;
  totalCommissions: number;
  pendingInstallmentsCount: number;
  visaPipeline: { total: number; submitted: number; approvedOrIssued: number };
  documentsCount: number;
  expiringDocumentsCount: number;
}

export interface TravelWorkspaceSnapshot {
  companies: CompanyRecord[];
  branches: BranchRecord[];
  members: TenantMemberRecord[];
  parties: CrmParty[];
  companyModules: CompanyModuleOverrideRecord[];
  travelEnabledForCompany: boolean;
  inquiries: TravelInquiryRecord[];
  packages: TravelPackageRecord[];
  quotations: TravelQuotationRecord[];
  bookings: TravelBookingRecord[];
  visaCases: TravelVisaCaseRecord[];
  documents: TravelDocumentRecord[];
  commissions: TravelCommissionRecord[];
  report: TravelReportSummary | null;
}

function isModuleEnabledAtTenant(
  moduleKey: string,
  tenantModules: TenantModuleInstallRecord[],
  companyOverrides: CompanyModuleOverrideRecord[],
  companyId: string,
): boolean {
  const tm = tenantModules.find((m) => m.module.key === moduleKey);
  if (!tm || (tm.status !== 'ENABLED' && tm.status !== 'TRIAL')) {
    return false;
  }
  const override = companyOverrides.find(
    (cm) => cm.companyId === companyId && cm.module.key === moduleKey,
  );
  if (override) {
    return override.isEnabled;
  }
  return true;
}

export async function toggleCompanyModuleActivation(
  accessToken: string,
  tenantId: string,
  companyId: string,
  moduleKey: string,
  isEnabled: boolean,
): Promise<void> {
  await apiRequest(accessToken, `/business-modules/tenants/${tenantId}/companies/${companyId}`, {
    method: 'PUT',
    body: JSON.stringify({ moduleKey, isEnabled }),
  });
}

export async function fetchCompanyModules(
  accessToken: string,
  tenantId: string,
  companyId: string,
): Promise<CompanyModuleOverrideRecord[]> {
  return apiRequest<CompanyModuleOverrideRecord[]>(
    accessToken,
    `/business-modules/tenants/${tenantId}/companies/${companyId}`,
  ).catch(() => []);
}

export async function fetchRetailWorkspaceSnapshot(
  accessToken: string,
  tenantId: string,
  preferredCompanyId?: string,
): Promise<RetailWorkspaceSnapshot> {
  const [companies, branches, members, tenantModules] = await Promise.all([
    apiRequest<CompanyRecord[]>(accessToken, `/tenants/${tenantId}/companies`).catch(() => []),
    apiRequest<BranchRecord[]>(accessToken, `/tenants/${tenantId}/branches`).catch(() => []),
    apiRequest<TenantMemberRecord[]>(accessToken, `/tenants/${tenantId}/members`).catch(() => []),
    apiRequest<TenantModuleInstallRecord[]>(
      accessToken,
      `/business-modules/tenants/${tenantId}`,
    ).catch(() => []),
  ]);

  const companyId =
    companies.find((c) => c.id === preferredCompanyId)?.id ?? companies[0]?.id ?? '';
  const companyModules = companyId
    ? await fetchCompanyModules(accessToken, tenantId, companyId)
    : [];
  const candidateEnabled = companyId
    ? isModuleEnabledAtTenant('RETAIL_POS', tenantModules, companyModules, companyId)
    : false;

  const [customers, products, warehouses] = companyId
    ? await Promise.all([
        apiRequest<CrmParty[]>(
          accessToken,
          `/tenants/${tenantId}/crm/parties?companyId=${companyId}&partyType=CUSTOMER`,
        ).catch(() => []),
        apiRequest<ProductRecord[]>(
          accessToken,
          `/tenants/${tenantId}/catalog/products?companyId=${companyId}`,
        ).catch(() => []),
        apiRequest<WarehouseRecord[]>(
          accessToken,
          `/tenants/${tenantId}/inventory/warehouses?companyId=${companyId}`,
        ).catch(() => []),
      ])
    : [[], [], []];

  const cq = `companyId=${companyId}`;
  let report: RetailReportSummary | null = null;
  let retailEnabledForCompany = false;
  if (companyId && candidateEnabled) {
    try {
      report = await apiRequest<RetailReportSummary>(
        accessToken,
        `/tenants/${tenantId}/retail/reports/summary?${cq}`,
      );
      retailEnabledForCompany = true;
    } catch {
      retailEnabledForCompany = false;
    }
  }

  if (!companyId || !retailEnabledForCompany) {
    return {
      companies,
      branches,
      members,
      customers,
      products,
      warehouses,
      companyModules,
      retailEnabledForCompany: false,
      terminals: [],
      sessions: [],
      posSales: [],
      onlineOrders: [],
      returns: [],
      promotions: [],
      loyaltyPrograms: [],
      loyaltyAccounts: [],
      report: null,
    };
  }

  const [terminals, sessions, posSales, onlineOrders, returns, promotions, loyalty] =
    await Promise.all([
      apiRequest<PosTerminalRecord[]>(accessToken, `/tenants/${tenantId}/retail/terminals?${cq}`).catch(() => []),
      apiRequest<CashierSessionRecord[]>(accessToken, `/tenants/${tenantId}/retail/sessions?${cq}`).catch(() => []),
      apiRequest<PosSaleRecord[]>(accessToken, `/tenants/${tenantId}/retail/pos-sales?${cq}`).catch(() => []),
      apiRequest<OnlineOrderRecord[]>(accessToken, `/tenants/${tenantId}/retail/online-orders?${cq}`).catch(() => []),
      apiRequest<RetailReturnRecord[]>(accessToken, `/tenants/${tenantId}/retail/returns?${cq}`).catch(() => []),
      apiRequest<RetailPromotionRecord[]>(accessToken, `/tenants/${tenantId}/retail/promotions?${cq}`).catch(() => []),
      apiRequest<{ programs: LoyaltyProgramRecord[]; accounts: LoyaltyAccountRecord[] }>(
        accessToken,
        `/tenants/${tenantId}/retail/loyalty?${cq}`,
      ).catch(() => ({ programs: [], accounts: [] })),
    ]);

  return {
    companies,
    branches,
    members,
    customers,
    products,
    warehouses,
    companyModules,
    retailEnabledForCompany: true,
    terminals,
    sessions,
    posSales,
    onlineOrders,
    returns,
    promotions,
    loyaltyPrograms: loyalty.programs,
    loyaltyAccounts: loyalty.accounts,
    report,
  };
}

export async function fetchTravelWorkspaceSnapshot(
  accessToken: string,
  tenantId: string,
  preferredCompanyId?: string,
): Promise<TravelWorkspaceSnapshot> {
  const [companies, branches, members, tenantModules] = await Promise.all([
    apiRequest<CompanyRecord[]>(accessToken, `/tenants/${tenantId}/companies`).catch(() => []),
    apiRequest<BranchRecord[]>(accessToken, `/tenants/${tenantId}/branches`).catch(() => []),
    apiRequest<TenantMemberRecord[]>(accessToken, `/tenants/${tenantId}/members`).catch(() => []),
    apiRequest<TenantModuleInstallRecord[]>(
      accessToken,
      `/business-modules/tenants/${tenantId}`,
    ).catch(() => []),
  ]);

  const companyId =
    companies.find((c) => c.id === preferredCompanyId)?.id ?? companies[0]?.id ?? '';
  const companyModules = companyId
    ? await fetchCompanyModules(accessToken, tenantId, companyId)
    : [];
  const candidateEnabled = companyId
    ? isModuleEnabledAtTenant('TRAVEL_OPERATIONS', tenantModules, companyModules, companyId)
    : false;

  const parties = companyId
    ? await apiRequest<CrmParty[]>(
        accessToken,
        `/tenants/${tenantId}/crm/parties?companyId=${companyId}`,
      ).catch(() => [])
    : [];

  const cq = `companyId=${companyId}`;
  let report: TravelReportSummary | null = null;
  let travelEnabledForCompany = false;
  if (companyId && candidateEnabled) {
    try {
      report = await apiRequest<TravelReportSummary>(
        accessToken,
        `/tenants/${tenantId}/travel/reports/summary?${cq}`,
      );
      travelEnabledForCompany = true;
    } catch {
      travelEnabledForCompany = false;
    }
  }

  if (!companyId || !travelEnabledForCompany) {
    return {
      companies,
      branches,
      members,
      parties,
      companyModules,
      travelEnabledForCompany: false,
      inquiries: [],
      packages: [],
      quotations: [],
      bookings: [],
      visaCases: [],
      documents: [],
      commissions: [],
      report: null,
    };
  }

  const [inquiries, packages, quotations, bookings, visaCases, documents, commissions] =
    await Promise.all([
      apiRequest<TravelInquiryRecord[]>(accessToken, `/tenants/${tenantId}/travel/inquiries?${cq}`).catch(() => []),
      apiRequest<TravelPackageRecord[]>(accessToken, `/tenants/${tenantId}/travel/packages?${cq}`).catch(() => []),
      apiRequest<TravelQuotationRecord[]>(accessToken, `/tenants/${tenantId}/travel/quotations?${cq}`).catch(() => []),
      apiRequest<TravelBookingRecord[]>(accessToken, `/tenants/${tenantId}/travel/bookings?${cq}`).catch(() => []),
      apiRequest<TravelVisaCaseRecord[]>(accessToken, `/tenants/${tenantId}/travel/visa-cases?${cq}`).catch(() => []),
      apiRequest<TravelDocumentRecord[]>(accessToken, `/tenants/${tenantId}/travel/documents?${cq}`).catch(() => []),
      apiRequest<TravelCommissionRecord[]>(accessToken, `/tenants/${tenantId}/travel/commissions?${cq}`).catch(() => []),
    ]);

  return {
    companies,
    branches,
    members,
    parties,
    companyModules,
    travelEnabledForCompany: true,
    inquiries,
    packages,
    quotations,
    bookings,
    visaCases,
    documents,
    commissions,
    report,
  };
}
