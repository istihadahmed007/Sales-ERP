# Domain Events Contract (Inventory, Procurement, Accounting & Sales)

SalesFlow ERP uses a **transactional outbox** table (`domain_events`) paired with a BullMQ queue (`domain-events`) so every inventory and procurement mutation writes its integration event inside the exact same PostgreSQL/Prisma transaction (`tx`). Downstream **Accounting** and **Sales / POS** modules consume these idempotent events without coupling to synchronous cross-module calls.

## Envelope Shape (`domain_events`)

| Field | Description |
| --- | --- |
| `id` | Unique UUID per event |
| `tenantId` / `companyId` / `branchId` | Multi-tenant & branch scope |
| `aggregateType` | `STOCK_MOVEMENT`, `STOCK_RESERVATION`, `STOCK_TRANSFER`, `STOCK_ADJUSTMENT`, `STOCK_COUNT`, `LOW_STOCK_ALERT`, `PURCHASE_REQUEST`, `PURCHASE_ORDER`, `GOODS_RECEIPT`, `PURCHASE_RETURN` |
| `aggregateId` | Entity primary ID |
| `eventName` | Canonical event name from `DOMAIN_EVENT_NAMES` |
| `eventVersion` | Schema version (`1.0`) |
| `correlationId` | HTTP `x-request-id` trace ID |
| `idempotencyKey` | Unique per `(companyId, idempotencyKey)` so Accounting/Sales consumers remain idempotent |
| `payload` | Structured JSON event payload |
| `status` | `PENDING` (stored in outbox) -> `PUBLISHED` (enqueued to BullMQ) -> `PROCESSED` |

---

## Inventory Events

### `inventory.stock.received`
- **Trigger**: Opening stock, purchase receipt (`PURCHASE_RECEIPT`), or customer return (`SALE_RETURN`).
- **Sales Consumer**: Updates real-time ATP (`quantityAvailable`).
- **Accounting Consumer**: Debits *Inventory Asset* (`valuationDelta`) and credits *GRNI / Opening Equity*.

### `inventory.stock.issued`
- **Trigger**: Sale issue (`SALE_ISSUE`) or fulfillment of stock reservation.
- **Sales Consumer**: Confirms order fulfillment.
- **Accounting Consumer**: Debits *COGS* and credits *Inventory Asset* (`totalCost`).

### `inventory.stock.reserved` & `inventory.stock.reservation_released`
- **Trigger**: Quote/order/POS cart stock reservation, manual release, or expiration.
- **Sales Consumer**: Synchronizes held quantities before invoice finalization.

### `inventory.stock.adjusted`
- **Trigger**: Manual adjustment (`DAMAGE`, `SHRINKAGE`, `FOUND`, `CORRECTION`, `OPENING_BALANCE`, `EXPIRY_WRITEOFF`).
- **Accounting Consumer**: Posts *Inventory Shrinkage / Write-Off* vs *Inventory Asset* GL entry (`netValuationDelta`, `reason`).

### `inventory.transfer.dispatched` & `inventory.transfer.received`
- **Trigger**: Inter-warehouse dispatch (`TRANSFER_OUT`) and destination receiving (`TRANSFER_IN`).
- **Accounting Consumer**: Tracks in-transit valuation when crossing branch cost centers (`fromWarehouseId`, `toWarehouseId`, `fromBranchId`, `toBranchId`, `totalCost`).

### `inventory.count.posted`
- **Trigger**: Posting a physical stock count with variances (`COUNT_VARIANCE`).
- **Accounting Consumer**: Books physical inventory variance (`netVarianceValue`).

### `inventory.customer_return.posted`
- **Trigger**: Customer return restocked into a warehouse.
- **Sales / Accounting Consumer**: Triggers credit-note / COGS reversal (`totalCost`, `referenceId`).

### `inventory.low_stock.triggered` & `inventory.low_stock.resolved`
- **Trigger**: Emitted automatically whenever stock crosses below or recovers above `reorderLevel`.
- **Procurement / Notifications Consumer**: Prompts automated replenishment purchase requests.

---

## Procurement Events

### `procurement.pr.approved`
- **Trigger**: Purchase request approved by authorized approver (`procurement:pr:approve`).
- **Procurement Consumer**: Unlocks conversion to Purchase Order.

### `procurement.po.approved` & `procurement.po.issued`
- **Trigger**: Purchase order approval and supplier dispatch (increments `quantityIncoming`).
- **Accounting Consumer**: Optional commitment / encumbrance tracking (`subtotal`, `taxTotal`, `grandTotal`).

### `procurement.grn.posted`
- **Trigger**: Partial or full Goods Receipt Note against an issued PO (`totalReceivedValue`, `taxEstimated`, `supplierId`, `poNumber`, `grnNumber`).
- **Accounting Consumer**: Debits *Inventory Asset* and credits *Goods Received Not Invoiced (GRNI) / Accounts Payable* cleanly per line/GRN idempotency key.

### `procurement.return.posted`
- **Trigger**: Return to supplier (`PURCHASE_RETURN`) reducing stock and PO received balance (`totalReturnValue`, `supplierId`, `poNumber`).
- **Accounting Consumer**: Generates *Vendor Debit Note / AP Reduction* entry (`totalReturnValue`).
