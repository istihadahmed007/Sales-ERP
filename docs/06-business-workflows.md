# 06 — Core Business Workflows

## 1. Quote-to-Cash & Double-Entry Posting

```mermaid
sequenceDiagram
    actor Rep as Sales Rep
    actor Mgr as Branch Manager
    participant API as NestJS Sales Service
    participant Inv as Inventory Service
    participant GL as Accounting Service
    participant DB as PostgreSQL

    Rep->>API: POST /quotations (discount > threshold)
    API->>DB: Save Quotation (PENDING_APPROVAL) + enqueue approval notification
    Mgr->>API: POST /quotations/:id/approve
    API->>DB: Update Quotation (APPROVED -> SENT -> ACCEPTED)

    Rep->>API: POST /quotations/:id/convert-order (Idempotency-Key)
    API->>DB: BEGIN TRANSACTION
    API->>Inv: Lock StockBalance rows & reserve quantities
    alt Insufficient Stock
        Inv-->>API: Rollback & return 409 Conflict with SKU shortage breakdown
    else Sufficient Stock
        Inv->>DB: Increment reservedQty
        API->>DB: Create SalesOrder (CONFIRMED)
        API->>DB: COMMIT
    end

    Rep->>API: POST /invoices/:id/issue (Idempotency-Key)
    API->>DB: BEGIN TRANSACTION
    API->>Inv: Deduct onHandQty & reservedQty + insert StockMovement (SALE_ISSUE)
    API->>GL: Post JournalEntry (Dr AR, Cr Sales Revenue, Cr Tax Payable, Dr COGS, Cr Inventory)
    API->>DB: Update Invoice (ISSUED) + COMMIT

    Rep->>API: POST /payments/customer (Idempotency-Key)
    API->>DB: BEGIN TRANSACTION
    API->>GL: Post JournalEntry (Dr Bank/Cash, Cr Accounts Receivable)
    API->>DB: Create PaymentAllocation + update Invoice balanceDue & status (PARTIALLY_PAID / PAID)
    API->>DB: COMMIT
```

---

## 2. Procure-to-Pay (Purchase Request -> Goods Receipt -> Supplier Payment)

1. **Purchase Request (`DRAFT -> SUBMITTED -> APPROVED`)**: Triggered manually or suggested by low-stock automation (`onHandQty <= reorderLevel`).
2. **Purchase Order (`ISSUED -> PARTIALLY_RECEIVED -> RECEIVED`)**: Issued to core `Supplier`; tracks ordered vs received quantities per line.
3. **Goods Receipt**:
   - Validates received quantities (`<= remaining ordered`).
   - Inserts `StockMovement` (`RECEIPT`), increments `StockBalance.onHandQty` using weighted average or FIFO/standard cost, and posts `Dr Inventory Asset / Cr Accounts Payable (or GRNI)` in `JournalEntry`.
4. **Supplier Payment**: Allocates remittance to supplier liability and posts `Dr Accounts Payable / Cr Cash/Bank`.

---

## 3. Retail POS Checkout Workflow

1. Cashier opens a `PosShift` on a `PosRegister` with verified `openingFloat`.
2. Barcode scanner or search resolves `ProductVariant` (`GET /products/barcode/:code`) and evaluates active `Promotion` discounts.
3. Checkout (`POST /pos/sales` with `Idempotency-Key`) executes **one atomic database transaction**:
   - Validates `StockBalance.onHandQty >= lineQty` in the register's `Warehouse`.
   - Creates `SalesOrder` (`channel = POS`) + `Invoice` (`PAID`) + `CustomerPayment` + `PosSale`.
   - Deducts `onHandQty` and writes `StockMovement`.
   - Posts balanced `JournalEntry` (`Dr Cash/Card Clearing, Dr COGS / Cr Sales, Cr Tax Payable, Cr Inventory`).
   - Credits `LoyaltyTransaction` points if linked to a `Customer`.
4. Shift Close compares counted drawer cash against expected shift cash and posts any over/short variance to a designated `Cash Over/Short` GL expense/income account.

---

## 4. Travel Agency & Visa Workflow (Shared Core)

1. **Travel Inquiry -> Tour Package Quotation**: Captures trip dates, destination, traveler count, and package/custom segments linked to core `Customer`.
2. **Booking Confirmation**:
   - Creates `TravelBooking` + `Passenger` records + `TravelItinerarySegment` rows (`supplierId`, `netCost`, `sellPrice`).
   - Automatically generates a core `SalesOrder` (`channel = TRAVEL`) and `Invoice`, posting agency revenue and supplier payables into `JournalEntry`, and staging `AgentCommission` on confirmed margin/revenue.
3. **Visa Processing State Machine**:
   - `DRAFT -> DOCS_COLLECTED -> SUBMITTED -> BIOMETRICS -> APPROVED / REJECTED -> PASSPORT_RETURNED`.
   - Passport scans and embassy receipts upload directly to S3 (`TravelDocument` -> `FileObject`) with pre-signed private access and audit logging.

---

## 5. Workflow Automation & Retries (BullMQ)

1. **Triggers**: Domain events (`lead.created`, `quote.discount_exceeded`, `invoice.overdue`, `stock.low`) and Cron schedules (overdue follow-up scan every 15m, invoice aging check daily).
2. **Condition Evaluation**: Declarative JSON predicate evaluated against the tenant's live record inside the worker.
3. **Action Execution**:
   - In-app notifications (`Notification` table + SSE push to web + next sync to Android).
   - Email via SMTP/provider worker; WhatsApp template messages via WhatsApp Cloud API worker.
4. **Retries & DLQ**: BullMQ exponential backoff (e.g., 30s, 2m, 10m, up to 5 attempts). Permanent failures stay visible in `AutomationExecution` (`FAILED`) with manual/bulk **Retry** triggers from UI.

---

## 6. Android Offline-First Synchronization

1. Local UI reads and writes exclusively to Room (`CustomerEntity`, `LeadEntity`, `TaskEntity`, `OrderDraftEntity`, `PendingMutationEntity`).
2. When offline, mutations queue in `PendingMutationEntity` with `clientTempId`, `idempotencyKey`, and `baseVersion`.
3. `WorkManager` runs on network restoration:
   - **Push**: `POST /api/v1/sync/push` replays queued mutations in order. Server maps `clientTempId -> serverId` and rejects stale `baseVersion` conflicts cleanly (`409` returned per item for user review, never silently overwriting server data).
   - **Pull**: `GET /api/v1/sync/pull?cursor=...` retrieves incremental changes since the last watermark scoped to the user's company/branches.
