# 03 — Module Relationships & Shared Core Contracts

SalesFlow ERP enforces a **layered domain dependency model**: core platform services sit at the bottom, operational ERP modules compose on top of them, and industry extensions (**Retail/POS** and **Travel Agency/Visa**) reuse the shared core without duplicating customers, authentication, or accounting.

---

## 1. Module Dependency Graph

```mermaid
flowchart BT
    CoreAuth["Auth, Multi-Company, Branches & RBAC"]
    CoreFiles["S3 File Storage & Audit Log"]
    CorePartner["Customers, Suppliers & CRM"]
    CoreCatalog["Products, Warehouses & Inventory"]
    CoreFinance["Double-Entry Accounting & Tax"]
    CoreSales["Sales Orders, Invoices & Payments"]
    CoreAuto["Workflow Automation & Notifications"]
    CoreAi["AI Assistant & BI Analytics"]

    ExtRetail["Retail POS & E-Commerce Extension"]
    ExtTravel["Travel Agency & Visa Extension"]
    Reports["Cross-Module Reports & OpenAPI Integrations"]

    CorePartner --> CoreAuth
    CoreCatalog --> CoreAuth
    CoreFinance --> CoreAuth
    CoreSales --> CorePartner
    CoreSales --> CoreCatalog
    CoreSales --> CoreFinance

    CoreAuto --> CoreSales
    CoreAuto --> CoreCatalog
    CoreAuto --> CorePartner

    ExtRetail --> CoreSales
    ExtRetail --> CoreCatalog
    ExtRetail --> CoreFinance
    ExtTravel --> CoreSales
    ExtTravel --> CorePartner
    ExtTravel --> CoreFinance
    ExtTravel --> CoreFiles

    CoreAi --> CoreSales
    CoreAi --> CoreCatalog
    CoreAi --> CoreFinance
    CoreAi --> CoreAuto

    Reports --> CoreFinance
    Reports --> CoreSales
    Reports --> CoreCatalog
```

---

## 2. Shared Integration Contracts

| Source Action | Consuming Modules | Transactional / Event Contract |
| --- | --- | --- |
| **Invoice Issued** | Accounting, Notifications, Commissions | Posts `Dr Accounts Receivable / Cr Revenue + Cr Sales Tax Payable`; schedules payment reminder job; snapshots commission accrual basis |
| **Customer Payment Recorded** | Accounting, Sales, CRM, Loyalty | Posts `Dr Cash/Bank / Cr Accounts Receivable`; updates `Invoice.amountPaid`, `balanceDue`, `status`; emits `payment.received` automation event |
| **Sales Order Confirmed** | Inventory, Automation | Reserves `StockBalance.reservedQty` atomically; checks `onHandQty <= reorderLevel` to trigger low-stock alert |
| **Shipment / POS Checkout** | Inventory, Accounting, Loyalty | Deducts `onHandQty` & `reservedQty`, writes `StockMovement`, posts `Dr COGS / Cr Inventory` (for tracked goods), awards loyalty points |
| **Goods Receipt Posted** | Procurement, Inventory, Accounting | Increases `StockBalance.onHandQty`, writes `StockMovement`, posts `Dr Inventory / Cr Accounts Payable (or GRNI)` |
| **Travel Booking Confirmed** | CRM, Sales, Accounting, HR | Creates core `SalesOrder` & `Invoice` using core `Customer`, posts agency revenue vs supplier payable accrual, calculates agent commission |
| **AI Action Approved** | Target Module + AuditLog | Executes domain service under the **approving user's** RBAC permissions and logs `aiProposalId` in `AuditLog` |

---

## 3. Anti-Duplication Rules

1. **Single Customer Master**: Retail loyalty members, e-commerce shoppers, wholesale accounts, and travel passengers/bookers all resolve to `Customer` (with `Passenger` linked to `Customer` for multi-traveler bookings).
2. **Single Financial Ledger**: POS cash drawers, e-commerce payments, wholesale invoices, supplier bills, travel agency bookings, and operating expenses all write `JournalEntry` rows into the company's single `GlAccount` Chart of Accounts.
3. **Single Auth & Permission Engine**: Cashiers, travel agents, warehouse staff, accountants, and mobile field reps authenticate against the same `User` + `CompanyMembership` + `RolePermission` engine.
