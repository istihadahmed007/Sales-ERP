import {
  apiRequest,
  BranchRecord,
  CompanyRecord,
  CrmParty,
  TenantModuleInstallRecord,
} from './crm-client';
import {
  evaluateTenantModuleEntitlement,
  ResourceCollector,
  type ResourceLoadFailure,
} from './resource-loader';

export interface ProductCategoryRecord {
  id: string;
  tenantId: string;
  companyId: string;
  parentId: string | null;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  parent?: { id: string; code: string; name: string } | null;
}

export interface ProductBrandRecord {
  id: string;
  tenantId: string;
  companyId: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
}

export interface TaxRateRecord {
  id: string;
  tenantId: string;
  companyId: string;
  code: string;
  name: string;
  ratePercent: string | number;
  isCompound: boolean;
  isInclusive: boolean;
  isActive: boolean;
}

export interface ProductVariantRecord {
  id: string;
  productId: string;
  sku: string;
  barcode: string | null;
  name: string;
  attributes: Record<string, string>;
  costPrice: string | number;
  sellingPrice: string | number;
  reorderLevel: string | number;
  isActive: boolean;
}

export interface ProductRecord {
  id: string;
  tenantId: string;
  companyId: string;
  categoryId: string | null;
  brandId: string | null;
  taxRateId: string | null;
  itemType: 'STOCKED_GOOD' | 'SERVICE' | 'CONSUMABLE';
  name: string;
  sku: string;
  barcode: string | null;
  description: string | null;
  unitOfMeasure: string;
  hasVariants: boolean;
  trackInventory: boolean;
  trackLots: boolean;
  trackSerials: boolean;
  allowNegativeStock: boolean;
  reorderLevel: string | number;
  reorderQuantity: string | number;
  costPrice: string | number;
  sellingPrice: string | number;
  currency: string;
  isActive: boolean;
  category?: { id: string; code: string; name: string } | null;
  brand?: { id: string; code: string; name: string } | null;
  taxRate?: { id: string; code: string; name: string; ratePercent: string | number; isInclusive?: boolean } | null;
  variants?: ProductVariantRecord[];
}

export interface PriceListItemRecord {
  id: string;
  priceListId: string;
  productId: string;
  variantId: string | null;
  variantKey: string;
  unitPrice: string | number;
  minQuantity: string | number;
  discountPercent: string | number;
  product?: { id: string; sku: string; name: string };
  variant?: { id: string; sku: string; name: string } | null;
}

export interface PriceListRecord {
  id: string;
  companyId: string;
  code: string;
  name: string;
  currency: string;
  isDefault: boolean;
  priority: number;
  validFrom: string | null;
  validTo: string | null;
  isActive: boolean;
  items?: PriceListItemRecord[];
}

export interface ResolvedPriceResponse {
  productId: string;
  variantId: string | null;
  currency: string;
  quantity: number;
  baseSellingPrice: number;
  effectiveUnitPrice: number;
  discountPercent: number;
  taxRatePercent: number;
  taxInclusive: boolean;
  taxAmountPerUnit: number;
  finalUnitPrice: number;
  lineTotal: number;
  appliedPriceList: { id: string; code: string; name: string } | null;
}

export interface WarehouseRecord {
  id: string;
  companyId: string;
  branchId: string | null;
  code: string;
  name: string;
  warehouseType: 'MAIN' | 'BRANCH_STORE' | 'TRANSIT' | 'VIRTUAL';
  addressLine1: string | null;
  city: string | null;
  countryCode: string;
  isDefault: boolean;
  isActive: boolean;
  branch?: { id: string; code: string; name: string } | null;
  _count?: { stockBalances: number };
}

export interface StockBalanceRecord {
  id: string;
  warehouseId: string;
  productId: string;
  variantId: string | null;
  variantKey: string;
  quantityOnHand: string | number;
  quantityReserved: string | number;
  quantityIncoming: string | number;
  quantityAvailable: number;
  averageCost: string | number;
  valuation: number;
  reorderLevel: number;
  isLowStock: boolean;
  warehouse: {
    id: string;
    code: string;
    name: string;
    branchId: string | null;
    warehouseType: string;
    branch?: { id: string; code: string; name: string } | null;
  };
  product: {
    id: string;
    sku: string;
    name: string;
    itemType: string;
    unitOfMeasure: string;
    reorderLevel: string | number;
    trackLots: boolean;
    trackSerials: boolean;
    currency: string;
  };
  variant?: { id: string; sku: string; name: string; reorderLevel: string | number } | null;
}

export interface InventoryLotRecord {
  id: string;
  warehouseId: string;
  productId: string;
  variantId: string | null;
  lotNumber: string;
  expiryDate: string | null;
  quantityOnHand: string | number;
  quantityReserved: string | number;
  unitCost: string | number;
  warehouse?: { id: string; code: string; name: string };
  product?: { id: string; sku: string; name: string };
  variant?: { id: string; sku: string; name: string } | null;
}

export interface InventorySerialRecord {
  id: string;
  productId: string;
  serialNumber: string;
  status: 'IN_STOCK' | 'RESERVED' | 'IN_TRANSIT' | 'SOLD' | 'RETURNED_SUPPLIER' | 'SCRAPPED';
  unitCost: string | number;
  product?: { id: string; sku: string; name: string };
  currentWarehouse?: { id: string; code: string; name: string } | null;
  lot?: { id: string; lotNumber: string } | null;
}

export interface StockMovementRecord {
  id: string;
  warehouseId: string;
  productId: string;
  movementType: string;
  quantityDelta: string | number;
  beforeOnHand: string | number;
  afterOnHand: string | number;
  unitCost: string | number;
  totalCost: string | number;
  serialNumbers: string[];
  referenceType: string;
  referenceId: string | null;
  idempotencyKey: string;
  notes: string | null;
  occurredAt: string;
  warehouse?: { id: string; code: string; name: string };
  product?: { id: string; sku: string; name: string };
  variant?: { id: string; sku: string; name: string } | null;
  lot?: { id: string; lotNumber: string } | null;
  performedBy?: { id: string; displayName: string; email: string };
}

export interface StockReservationRecord {
  id: string;
  warehouseId: string;
  productId: string;
  variantId: string | null;
  quantity: string | number;
  status: 'ACTIVE' | 'RELEASED' | 'FULFILLED' | 'EXPIRED';
  referenceType: string;
  referenceId: string;
  createdAt: string;
  warehouse?: { id: string; code: string; name: string };
  product?: { id: string; sku: string; name: string };
  variant?: { id: string; sku: string; name: string } | null;
}

export interface StockTransferRecord {
  id: string;
  transferNumber: string;
  status: 'DRAFT' | 'IN_TRANSIT' | 'RECEIVED' | 'CANCELLED';
  notes: string | null;
  createdAt: string;
  fromWarehouse?: { id: string; code: string; name: string; branchId: string | null };
  toWarehouse?: { id: string; code: string; name: string; branchId: string | null };
  items: Array<{
    id: string;
    productId: string;
    quantity: string | number;
    serialNumbers: string[];
    product?: { id: string; sku: string; name: string };
    variant?: { id: string; sku: string; name: string } | null;
  }>;
}

export interface StockCountRecord {
  id: string;
  countNumber: string;
  status: 'DRAFT' | 'IN_PROGRESS' | 'POSTED' | 'CANCELLED';
  notes: string | null;
  createdAt: string;
  warehouse?: { id: string; code: string; name: string };
  items: Array<{
    id: string;
    productId: string;
    expectedQuantity: string | number;
    countedQuantity: string | number;
    varianceQuantity: string | number;
    product?: { id: string; sku: string; name: string };
    variant?: { id: string; sku: string; name: string } | null;
  }>;
}

export interface LowStockAlertRecord {
  id: string;
  status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
  currentAvailable: string | number;
  reorderLevel: string | number;
  updatedAt: string;
  warehouse?: { id: string; code: string; name: string; branchId: string | null };
  product?: { id: string; sku: string; name: string; reorderQuantity: string | number };
  variant?: { id: string; sku: string; name: string } | null;
}

export interface InventorySummaryReport {
  totals: {
    distinctStockRecords: number;
    totalUnitsOnHand: number;
    totalUnitsReserved: number;
    totalUnitsAvailable: number;
    totalUnitsIncoming: number;
    totalInventoryValuation: number;
    activeLowStockAlerts: number;
    inTransitTransfers: number;
  };
  warehouseBreakdown: Array<{
    warehouseId: string;
    code: string;
    name: string;
    skuCount: number;
    onHand: number;
    valuation: number;
  }>;
  recentMovementSummary: Record<string, { count: number; totalCost: number }>;
}

export interface DomainEventRecord {
  id: string;
  eventName: string;
  aggregateType: string;
  aggregateId: string;
  status: 'PENDING' | 'PUBLISHED' | 'PROCESSED';
  occurredAt: string;
  payload: Record<string, unknown>;
}

export interface PurchaseRequestRecord {
  id: string;
  requestNumber: string;
  warehouseId: string;
  preferredSupplierId: string | null;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CONVERTED';
  notes: string | null;
  rejectionReason: string | null;
  createdAt: string;
  warehouse?: { id: string; code: string; name: string };
  preferredSupplier?: { id: string; code: string; name: string } | null;
  requestedBy?: { id: string; displayName: string; email: string };
  approvedBy?: { id: string; displayName: string } | null;
  items: Array<{
    id: string;
    productId: string;
    variantId: string | null;
    requestedQuantity: string | number;
    estimatedUnitCost: string | number;
    product?: { id: string; sku: string; name: string };
  }>;
}

export interface PurchaseOrderRecord {
  id: string;
  poNumber: string;
  warehouseId: string;
  supplierId: string;
  purchaseRequestId: string | null;
  status: 'DRAFT' | 'APPROVED' | 'ISSUED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CANCELLED';
  currency: string;
  subtotal: string | number;
  taxTotal: string | number;
  grandTotal: string | number;
  createdAt: string;
  warehouse?: { id: string; code: string; name: string };
  supplier?: { id: string; code: string; name: string };
  purchaseRequest?: { id: string; requestNumber: string } | null;
  items: Array<{
    id: string;
    productId: string;
    variantId: string | null;
    quantityOrdered: string | number;
    quantityReceived: string | number;
    quantityReturned: string | number;
    unitCost: string | number;
    taxRatePercent: string | number;
    lineTotal: string | number;
    product?: { id: string; sku: string; name: string; trackLots: boolean; trackSerials: boolean };
  }>;
  goodsReceipts?: Array<{ id: string; grnNumber: string; receivedAt: string; supplierInvoiceNo: string | null }>;
}

export interface GoodsReceiptRecord {
  id: string;
  grnNumber: string;
  supplierInvoiceNo: string | null;
  receivedAt: string;
  warehouse?: { id: string; code: string; name: string };
  supplier?: { id: string; code: string; name: string };
  purchaseOrder?: { id: string; poNumber: string; status: string };
  receivedBy?: { id: string; displayName: string };
  items: Array<{
    id: string;
    productId: string;
    receivedQuantity: string | number;
    unitCost: string | number;
    serialNumbers: string[];
    product?: { id: string; sku: string; name: string };
    lot?: { id: string; lotNumber: string; expiryDate: string | null } | null;
  }>;
}

export interface PurchaseReturnRecord {
  id: string;
  returnNumber: string;
  reason: string;
  returnedAt: string;
  purchaseOrder?: { id: string; poNumber: string };
  supplier?: { id: string; code: string; name: string };
  warehouse?: { id: string; code: string; name: string };
  items: Array<{
    id: string;
    productId: string;
    returnedQuantity: string | number;
    unitCost: string | number;
    product?: { id: string; sku: string; name: string };
  }>;
}

export interface SupplierRecord extends Omit<CrmParty, '_count'> {
  _count?: { purchaseOrders: number; goodsReceipts: number };
}

export interface OperationsWorkspaceSnapshot {
  companies: CompanyRecord[];
  branches: BranchRecord[];
  tenantModules: TenantModuleInstallRecord[];
  inventoryEnabled: boolean;
  moduleCheckKnown: boolean;
  moduleError: ResourceLoadFailure | null;
  resourceErrors: ResourceLoadFailure[];
  categories: ProductCategoryRecord[];
  brands: ProductBrandRecord[];
  taxRates: TaxRateRecord[];
  products: ProductRecord[];
  priceLists: PriceListRecord[];
  warehouses: WarehouseRecord[];
  stockBalances: StockBalanceRecord[];
  lots: InventoryLotRecord[];
  serials: InventorySerialRecord[];
  movements: StockMovementRecord[];
  reservations: StockReservationRecord[];
  transfers: StockTransferRecord[];
  counts: StockCountRecord[];
  alerts: LowStockAlertRecord[];
  summary: InventorySummaryReport | null;
  domainEvents: DomainEventRecord[];
  suppliers: SupplierRecord[];
  purchaseRequests: PurchaseRequestRecord[];
  purchaseOrders: PurchaseOrderRecord[];
  goodsReceipts: GoodsReceiptRecord[];
  purchaseReturns: PurchaseReturnRecord[];
}

export async function fetchOperationsWorkspaceSnapshot(
  accessToken: string,
  tenantId: string,
  companyId: string,
): Promise<OperationsWorkspaceSnapshot> {
  const collector = new ResourceCollector();
  const [companies, tenantModulesOutcome] = await Promise.all([
    apiRequest<CompanyRecord[]>(accessToken, `/tenants/${tenantId}/companies?limit=100`),
    collector.settle(
      'tenantModules',
      'Business Modules',
      apiRequest<TenantModuleInstallRecord[]>(accessToken, `/business-modules/tenants/${tenantId}`),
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

  const entitlement = evaluateTenantModuleEntitlement('INVENTORY', tenantModulesOutcome);

  if (!entitlement.enabled) {
    return {
      companies,
      branches,
      tenantModules,
      inventoryEnabled: false,
      moduleCheckKnown: entitlement.known,
      moduleError: entitlement.error,
      resourceErrors: collector.getErrors(),
      categories: [],
      brands: [],
      taxRates: [],
      products: [],
      priceLists: [],
      warehouses: [],
      stockBalances: [],
      lots: [],
      serials: [],
      movements: [],
      reservations: [],
      transfers: [],
      counts: [],
      alerts: [],
      summary: null,
      domainEvents: [],
      suppliers: [],
      purchaseRequests: [],
      purchaseOrders: [],
      goodsReceipts: [],
      purchaseReturns: [],
    };
  }

  const [
    categories,
    brands,
    taxRates,
    products,
    priceLists,
    warehouses,
    stockBalances,
    lots,
    serials,
    movements,
    reservations,
    transfers,
    counts,
    alerts,
    summary,
    domainEvents,
    suppliers,
    purchaseRequests,
    purchaseOrders,
    goodsReceipts,
    purchaseReturns,
  ] = await Promise.all([
    collector.load('categories', 'Product Categories', apiRequest<ProductCategoryRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/catalog/categories`)), []),
    collector.load('brands', 'Brands', apiRequest<ProductBrandRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/catalog/brands`)), []),
    collector.load('taxRates', 'Tax Rates', apiRequest<TaxRateRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/catalog/tax-rates`)), []),
    collector.load('products', 'Products', apiRequest<ProductRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/catalog/products?limit=100`)), []),
    collector.load('priceLists', 'Price Lists', apiRequest<PriceListRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/catalog/price-lists`)), []),
    collector.load('warehouses', 'Warehouses', apiRequest<WarehouseRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/inventory/warehouses`)), []),
    collector.load('stockBalances', 'Stock Balances', apiRequest<StockBalanceRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/inventory/stock?limit=100`)), []),
    collector.load('lots', 'Inventory Lots', apiRequest<InventoryLotRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/inventory/lots`)), []),
    collector.load('serials', 'Inventory Serials', apiRequest<InventorySerialRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/inventory/serials`)), []),
    collector.load('movements', 'Stock Movements', apiRequest<StockMovementRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/inventory/movements?limit=100`)), []),
    collector.load('reservations', 'Stock Reservations', apiRequest<StockReservationRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/inventory/reservations`)), []),
    collector.load('transfers', 'Stock Transfers', apiRequest<StockTransferRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/inventory/transfers`)), []),
    collector.load('counts', 'Stock Counts', apiRequest<StockCountRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/inventory/counts`)), []),
    collector.load('alerts', 'Low Stock Alerts', apiRequest<LowStockAlertRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/inventory/alerts`)), []),
    collector.load('summary', 'Inventory Summary', apiRequest<InventorySummaryReport>(accessToken, appendCompany(`/tenants/${tenantId}/inventory/reports/summary`)), null),
    collector.load('domainEvents', 'Domain Events', apiRequest<DomainEventRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/inventory/domain-events?limit=50`)), []),
    collector.load('suppliers', 'Suppliers', apiRequest<SupplierRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/procurement/suppliers`)), []),
    collector.load('purchaseRequests', 'Purchase Requests', apiRequest<PurchaseRequestRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/procurement/purchase-requests`)), []),
    collector.load('purchaseOrders', 'Purchase Orders', apiRequest<PurchaseOrderRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/procurement/purchase-orders`)), []),
    collector.load('goodsReceipts', 'Goods Receipts', apiRequest<GoodsReceiptRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/procurement/goods-receipts`)), []),
    collector.load('purchaseReturns', 'Purchase Returns', apiRequest<PurchaseReturnRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/procurement/returns`)), []),
  ]);

  return {
    companies,
    branches,
    tenantModules,
    inventoryEnabled: true,
    moduleCheckKnown: true,
    moduleError: null,
    resourceErrors: collector.getErrors(),
    categories,
    brands,
    taxRates,
    products,
    priceLists,
    warehouses,
    stockBalances,
    lots,
    serials,
    movements,
    reservations,
    transfers,
    counts,
    alerts,
    summary,
    domainEvents,
    suppliers,
    purchaseRequests,
    purchaseOrders,
    goodsReceipts,
    purchaseReturns,
  };
}
