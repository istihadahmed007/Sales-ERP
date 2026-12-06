# 02 — Database ER Diagram & Schema Blueprint

All tables are persisted in **PostgreSQL** and managed exclusively via **Prisma migrations**. Every business entity carries `companyId` (and `branchId` where branch-scoped) alongside `createdAt`, `updatedAt`, and optional `deletedAt` (soft delete only for non-posted master records; posted accounting and stock ledger rows are append-only).

---

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    ACCOUNT ||--o{ COMPANY : owns
    USER ||--o{ COMPANY_MEMBERSHIP : belongs_to
    COMPANY ||--o{ COMPANY_MEMBERSHIP : has
    COMPANY ||--o{ BRANCH : has
    BRANCH ||--o{ DEPARTMENT : contains
    BRANCH ||--o{ WAREHOUSE : operates
    COMPANY ||--o{ ROLE : defines
    ROLE ||--o{ ROLE_PERMISSION : grants
    COMPANY_MEMBERSHIP }o--|| ROLE : assigned

    COMPANY ||--o{ CUSTOMER : manages
    COMPANY ||--o{ SUPPLIER : manages
    COMPANY ||--o{ LEAD : captures
    LEAD }o--o| CUSTOMER : converts_to
    CUSTOMER ||--o{ ACTIVITY : has
    CUSTOMER ||--o{ TASK : has

    COMPANY ||--o{ PRODUCT : catalogs
    PRODUCT ||--o{ PRODUCT_VARIANT : has
    PRODUCT_VARIANT ||--o{ STOCK_BALANCE : tracked_in
    WAREHOUSE ||--o{ STOCK_BALANCE : stores
    WAREHOUSE ||--o{ STOCK_MOVEMENT : logs
    COMPANY ||--o{ PURCHASE_REQUEST : initiates
    PURCHASE_REQUEST ||--o{ PURCHASE_ORDER : converts_to
    SUPPLIER ||--o{ PURCHASE_ORDER : fulfills
    PURCHASE_ORDER ||--o{ GOODS_RECEIPT : receives

    COMPANY ||--o{ QUOTATION : issues
    CUSTOMER ||--o{ QUOTATION : receives
    QUOTATION ||--o| SALES_ORDER : converts_to
    CUSTOMER ||--o{ SALES_ORDER : places
    SALES_ORDER ||--o{ INVOICE : bills
    INVOICE ||--o{ PAYMENT_ALLOCATION : settled_by
    CUSTOMER_PAYMENT ||--o{ PAYMENT_ALLOCATION : allocates
    INVOICE ||--o{ SALES_RETURN : credited_by
    SALES_RETURN ||--o| CREDIT_NOTE : generates

    COMPANY ||--o{ GL_ACCOUNT : configures
    COMPANY ||--o{ FISCAL_PERIOD : manages
    COMPANY ||--o{ JOURNAL_ENTRY : posts
    JOURNAL_ENTRY ||--|{ JOURNAL_LINE : contains
    GL_ACCOUNT ||--o{ JOURNAL_LINE : accumulates
    COMPANY ||--o{ EXPENSE : records
    COMPANY ||--o{ BANK_ACCOUNT : tracks
    BANK_ACCOUNT ||--o{ BANK_RECONCILIATION : reconciles

    COMPANY ||--o{ POS_REGISTER : operates
    POS_REGISTER ||--o{ POS_SHIFT : opens
    POS_SHIFT ||--o{ POS_SALE : records
    CUSTOMER ||--o{ LOYALTY_ACCOUNT : earns
    SALES_ORDER ||--o| ONLINE_ORDER : fulfills

    COMPANY ||--o{ TOUR_PACKAGE : offers
    CUSTOMER ||--o{ TRAVEL_INQUIRY : submits
    TRAVEL_INQUIRY ||--o| TRAVEL_BOOKING : confirms
    TRAVEL_BOOKING ||--|{ PASSENGER : includes
    PASSENGER ||--o{ VISA_APPLICATION : applies
    PASSENGER ||--o{ TRAVEL_DOCUMENT : uploads

    COMPANY ||--o{ AUTOMATION_RULE : configures
    AUTOMATION_RULE ||--o{ AUTOMATION_EXECUTION : runs
    COMPANY ||--o{ AI_CONVERSATION : hosts
    AI_CONVERSATION ||--o{ AI_ACTION_PROPOSAL : proposes
```

---

## 2. Domain Table Groups & Critical Constraints

### A. Multi-Tenancy, Auth & HR (`Modules 1, 2, 11`)
- `User`: `id`, `email` (unique), `passwordHash` (Argon2id, nullable for OAuth-only), `emailVerifiedAt`, `fullName`, `phone`, `avatarFileId`, `isActive`.
- `OAuthAccount`: `id`, `userId`, `provider` (`GOOGLE`), `providerSubjectId`, unique `(provider, providerSubjectId)`.
- `RefreshSession`: `id`, `userId`, `tokenHash`, `deviceInfo`, `ipAddress`, `expiresAt`, `revokedAt`.
- `Account` (Tenant Billing Group): `id`, `name`, `ownerUserId`, `planTier`.
- `Company`: `id`, `accountId`, `name`, `legalName`, `taxId`, `baseCurrency` (ISO-4217), `fiscalYearStartMonth`, `logoFileId`, `settingsJson`.
- `Branch`: `id`, `companyId`, `code`, `name`, `address`, `timezone`, `isHeadquarters`.
- `Department`: `id`, `companyId`, `branchId`, `name`.
- `CompanyMembership` (Employee Profile): `id`, `companyId`, `userId`, `defaultBranchId`, `departmentId`, `roleId`, `employeeCode`, `jobTitle`, `commissionRatePct`, `baseSalary`, `status` (`INVITED | ACTIVE | SUSPENDED`), unique `(companyId, userId)`.
- `BranchAccess`: `membershipId`, `branchId` (explicit branch-level restriction when not company-wide).
- `AttendanceRecord`: `id`, `companyId`, `branchId`, `membershipId`, `workDate`, `checkInAt`, `checkOutAt`, `status` (`PRESENT | LATE | LEAVE | ABSENT`), `notes`.
- `CommissionRule` & `CommissionLedger`: `id`, `companyId`, `membershipId`, `sourceType` (`SALES_ORDER | TRAVEL_BOOKING`), `sourceId`, `basisAmount`, `ratePct`, `commissionAmount`, `status` (`PENDING | APPROVED | PAID`).
- `AuditLog`: `id`, `companyId`, `branchId`, `actorUserId`, `action`, `entityType`, `entityId`, `beforeJson`, `afterJson`, `ipAddress`, `requestId`, `createdAt` (append-only).

### B. CRM, Customers & Suppliers (`Modules 3, 4`)
- `Customer`: `id`, `companyId`, `branchId`, `customerCode`, `type` (`COMPANY | INDIVIDUAL`), `displayName`, `contactName`, `email`, `phone`, `taxNumber`, `taxExempt`, `paymentTermsDays`, `creditLimit`, `segment`, `ownerMembershipId`, `loyaltyPointsBalance`, `status`.
- `Supplier`: `id`, `companyId`, `supplierCode`, `name`, `contactName`, `email`, `phone`, `taxNumber`, `paymentTermsDays`, `payableAccountId`, `status`.
- `PipelineStage`: `id`, `companyId`, `name`, `sortOrder`, `probabilityPct`, `isWon`, `isLost`.
- `Lead`: `id`, `companyId`, `branchId`, `title`, `contactName`, `companyName`, `email`, `phone`, `source`, `stageId`, `score` (0–100 computed + AI-assisted), `estimatedValue`, `expectedCloseDate`, `ownerMembershipId`, `convertedCustomerId`, `lastActivityAt`, `archivedAt`.
- `Activity`, `Task`, `CommunicationLog`: linked polymorphically (`leadId`, `customerId`, `travelInquiryId`) with `dueAt`, `priority`, `completedAt`, `channel` (`IN_APP | EMAIL | WHATSAPP | CALL | NOTE`).

### C. Products, Inventory & Procurement (`Modules 7, 8, 9`)
- `Category`: `id`, `companyId`, `parentId`, `name`.
- `Product`: `id`, `companyId`, `sku`, `name`, `type` (`GOODS | SERVICE | PACKAGE`), `categoryId`, `unitOfMeasure`, `taxRateId`, `trackInventory`, `revenueAccountId`, `cogsAccountId`, `inventoryAccountId`, `isActive`.
- `ProductVariant`: `id`, `companyId`, `productId`, `variantSku`, `barcode` (indexed per `companyId`), `attributesJson`, `sellingPrice`, `costPrice`, `reorderLevel`.
- `Warehouse`: `id`, `companyId`, `branchId`, `code`, `name`, `isDefault`.
- `StockBalance`: `id`, `companyId`, `warehouseId`, `variantId`, `onHandQty` (`Decimal(18,4)`), `reservedQty`, `version` (optimistic lock), unique `(warehouseId, variantId)`.
- `StockMovement`: `id`, `companyId`, `warehouseId`, `variantId`, `movementType` (`RECEIPT | SALE_ISSUE | TRANSFER_OUT | TRANSFER_IN | ADJUSTMENT | RETURN_IN`), `qtyDelta`, `unitCost`, `referenceType`, `referenceId`, `createdById`, `createdAt` (append-only).
- `StockTransfer` & `StockTransferLine`: `sourceWarehouseId`, `targetWarehouseId`, `status` (`DRAFT | IN_TRANSIT | RECEIVED | CANCELLED`).
- `PurchaseRequest` -> `PurchaseOrder` -> `GoodsReceipt`: full procurement workflow creating `StockMovement` (`RECEIPT`) and AP accrual `JournalEntry` upon receiving.

### D. Double-Entry Accounting & Finance (`Module 10`)
- `GlAccount` (Chart of Accounts): `id`, `companyId`, `code`, `name`, `type` (`ASSET | LIABILITY | EQUITY | REVENUE | EXPENSE`), `normalBalance` (`DEBIT | CREDIT`), `parentAccountId`, `isSystem`, `isActive`, unique `(companyId, code)`.
- `FiscalPeriod`: `id`, `companyId`, `name`, `startDate`, `endDate`, `status` (`OPEN | CLOSED`), `closedAt`, `closedById`.
- `JournalEntry`: `id`, `companyId`, `branchId`, `entryNumber`, `entryDate`, `fiscalPeriodId`, `sourceType` (`MANUAL | INVOICE | PAYMENT | EXPENSE | GOODS_RECEIPT | POS_SALE | CREDIT_NOTE | REVERSAL`), `sourceId`, `status` (`DRAFT | POSTED | REVERSED`), `reversedEntryId`, `memo`, `postedAt`, `postedById`.
- `JournalLine`: `id`, `journalEntryId`, `accountId`, `debitAmount` (`Decimal(18,2)`), `creditAmount` (`Decimal(18,2)`), `customerId`, `supplierId`, `description`.
- `TaxRate`: `id`, `companyId`, `name`, `ratePct`, `salesTaxAccountId`, `purchaseTaxAccountId`.
- `Expense`, `BankAccount`, `BankStatementLine`, `BankReconciliation`.

### E. Sales, Invoicing & Payments (`Modules 5, 6`)
- `Quotation` & `QuotationLine`: `status` (`DRAFT | PENDING_APPROVAL | APPROVED | SENT | ACCEPTED | REJECTED | EXPIRED`), `approvalRuleTriggered`, `approvedById`.
- `SalesOrder` & `SalesOrderLine`: `channel` (`B2B | POS | ECOMMERCE | TRAVEL`), `status` (`PENDING | CONFIRMED | PACKING | SHIPPED | DELIVERED | CANCELLED`), `warehouseId`.
- `Invoice` & `InvoiceLine`: `status` (`DRAFT | ISSUED | PARTIALLY_PAID | PAID | OVERDUE | VOID`), `dueDate`, `subtotal`, `discountTotal`, `taxTotal`, `grandTotal`, `amountPaid`, `balanceDue`, `journalEntryId`.
- `CustomerPayment` & `PaymentAllocation`: supports partial payments across one or multiple invoices, creating `Dr Cash/Bank, Cr Accounts Receivable` journal entry.
- `SalesReturn` & `CreditNote`: handles restocking (`RETURN_IN`) + refund approval + reversing revenue/AR journal entry.
- `SalesTarget`: `id`, `companyId`, `membershipId`, `branchId`, `periodStart`, `periodEnd`, `targetAmount`.

### F. Retail / E-commerce & Travel Extensions (`Modules 12, 13`)
- **Retail / POS**:
  - `PosRegister`, `PosShift` (opening float, expected cash, counted cash, variance posting), `PosSale` (links to `SalesOrder`, `Invoice`, `CustomerPayment`), `OnlineOrder`, `DeliveryDispatch`, `Promotion`, `LoyaltyAccount`, `LoyaltyTransaction`.
- **Travel Agency & Visa**:
  - `TravelInquiry`, `TourPackage`, `TravelQuotation` (links to core `Quotation`), `TravelBooking` (links to `SalesOrder` & `Invoice`), `TravelItinerarySegment` (flight/hotel/transfer/supplier reservation with cost vs sell price), `Passenger`, `VisaApplication` (`DRAFT | DOCS_COLLECTED | SUBMITTED | BIOMETRICS | APPROVED | REJECTED | PASSPORT_RETURNED`), `TravelDocument` (`fileId` in S3).

### G. Workflow Automation, AI & Files (`Modules 14, 15, 17`)
- `FileObject`: `id`, `companyId`, `s3Key`, `mimeType`, `sizeBytes`, `originalFilename`, `uploadedById`.
- `AutomationRule`, `AutomationExecution` (status, attempts, error, retry scheduling).
- `Notification`: `id`, `companyId`, `userId`, `channel`, `title`, `body`, `entityType`, `entityId`, `readAt`.
- `AiConversation`, `AiMessage`, `AiActionProposal` (`toolName`, `payloadJson`, `impactSummary`, `status` `PENDING_APPROVAL | APPROVED | REJECTED | EXECUTED`, `approvedById`).
- `ApiKey` & `WebhookSubscription` (Module 17 integration management).

---

## 3. Non-Negotiable Database Invariants

1. **Double-Entry Balance Check**: Every `POSTED` `JournalEntry` must satisfy `SUM(debitAmount) == SUM(creditAmount)` and `SUM(debitAmount) > 0` inside the database transaction prior to commit, and must belong to an `OPEN` `FiscalPeriod`.
2. **Inventory Non-Negativity**: `StockBalance.onHandQty` cannot drop below `0` unless explicit warehouse policy permits negative stock (disabled by default); `reservedQty <= onHandQty`.
3. **Tenant Scoping**: Every query and foreign-key relationship verifies matching `companyId` so cross-tenant references are impossible even by UUID guessing.
4. **Idempotency Uniqueness**: `IdempotencyRecord` enforces `UNIQUE(companyId, endpoint, idempotencyKey)`.
