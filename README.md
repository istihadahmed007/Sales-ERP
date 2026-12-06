# Northstar Sales ERP — Wholesale & Distribution MVP

A responsive B2B Sales Automation ERP web application built for small-to-medium wholesale and distribution businesses to manage their full revenue lifecycle in one place:

**Leads → Customers → Quotes → Orders → Inventory Checks → Invoices & Payments**

---

## Tech Stack

- **Framework:** React 19 + TypeScript (`vite` + `react-router-dom`)
- **Styling:** Tailwind CSS v4 (`@tailwindcss/vite`)
- **Icons:** `lucide-react`
- **Testing:** Vitest

---

## Getting Started

> **Windows PowerShell note:** If PowerShell execution policy restricts `npm.ps1`, run `npm.cmd` instead of `npm`.

```bash
# 1. Install dependencies
npm install

# 2. Start development server
npm run dev

# 3. Run business-logic unit tests
npm test

# 4. Type-check & build for production
npm run build
```

---

## Implemented Modules & Capabilities

1. **Dashboard (`/`)**
   - Period selector (`Last 7 Days`, `Last 30 Days`, `Last 90 Days`, `Year to Date`, `All Time`).
   - Live KPI cards: Total Sales, Open Pipeline Value, New Leads, Quotes Awaiting Approval, Outstanding Invoices, Low-Stock Products.
   - Interactive SVG Sales Trend chart, Pipeline by Stage breakdown, actionable Follow-ups Due Today & Overdue checklist, and Recent Activity log.

2. **Leads (`/leads`) & Sales Pipeline (`/pipeline`)**
   - Full CRUD + archive/restore, search, and multi-filters (stage, owner, source, overdue/stalled flags).
   - Both **Table View** and **Kanban Board View** (drag-and-drop plus accessible per-card stage dropdown).
   - Follow-up tasks with due dates, priority, owner, and completion toggling.
   - Quick actions to convert a lead to a customer or launch a quote.

3. **Customers (`/customers` & `/customers/:id`)**
   - Supports both **Company** and **Individual** customer records with billing/shipping addresses, payment terms, and tax-exempt flags.
   - Search, filter by type/status/reorder-due/rep, multi-column sorting, and pagination.
   - Customer profile page displaying contact info, editable notes, repeat-customer reorder reminder banner, and linked leads, quotes, orders, invoices, and activity history.

4. **Quotes (`/quotes`) & Sales Orders (`/orders`)**
   - Create catalog-backed quotes with live stock hints, line-item quantity/price validation, discount %, tax rate, and automatic totals.
   - Status workflow (`Draft`, `Sent`, `Accepted`, `Rejected`, `Expired`) with confirmation dialogs for consequential actions.
   - **Strict Inventory Protection:** Converting an `Accepted` quote to a sales order (or placing a direct order) validates total requested quantity per SKU across all lines. Insufficient stock blocks silent overselling and opens a Stock Conflict modal offering direct SKU restocking or quantity adjustment.
   - Order tracking across Order Status, Delivery Status, and synced Payment Status. Cancelling an order with confirmation restores allocated stock to inventory.

5. **Products & Inventory (`/inventory`)**
   - Wholesale SKU catalog with category, unit, selling price, landed cost, margin %, stock on hand, and reorder levels.
   - Automatic low-stock and out-of-stock warnings.
   - Manual stock adjustments (Restock, Damage/Shrinkage, Audit Correction) with a full **Stock Adjustment History** audit table.

6. **Invoices & Payments (`/invoices`)**
   - Generate invoices from un-invoiced active orders (defaulting due date from customer payment terms).
   - Tracks `Draft`, `Unpaid`, `Partially Paid`, `Paid`, and automatically detected `Overdue` invoices.
   - Record offline payments (`ACH / Bank Transfer`, `Check`, `Wire Transfer`, `Credit Card (Offline)`, `Cash`) with reference numbers, balance validation, and automatic order payment status sync.
   - *Note: Payment recording is ledger-only; no live payment processor is connected.*

7. **Reports (`/reports`)**
   - Date range & sales representative filters across 6 operational reports:
     - Sales by Date
     - Sales by Representative
     - Sales by Product (including cost, gross profit, and margin %)
     - Lead Conversion by Stage
     - Quotes Won / Lost
     - Outstanding Invoices & Aging
   - RFC-4180 compliant **Export CSV** download for every report.

8. **Automation & Settings (`/settings`)**
   - Live in-app automation engine evaluating 6 configurable rules:
     1. Overdue follow-up lead flagging
     2. Stalled opportunity detection (configurable inactivity days, default `7`)
     3. Assigned rep notifications for follow-ups due today
     4. Manager alert when quote discount exceeds configurable threshold (default `15%`)
     5. Low-stock product alerts (`stock <= reorderLevel`)
     6. Repeat customer reorder reminders (configurable window, default `30` days)
   - Live Rule Diagnostics panel in Settings + top-bar Alerts bell + **Restore Sample Data** reset control.

---

## Key Assumptions & Simulated Scope

- **Persistence:** All records are seeded relative to the current date on first load (`src/data/seedData.ts`) and persisted in browser `localStorage` under `northstar_sales_erp_db_v1`.
- **Notifications:** Automation notifications are rendered strictly in-app (top bar Alerts center, module badges, and Settings diagnostics). Email, SMS, and WhatsApp dispatchers are intentionally not connected.
- **Payments:** Invoice payments update local accounting balances only and do not process real card/ACH transactions.
- **Single-Currency & Tax:** Currency is formatted in `USD`; tax is calculated at the document level on discounted subtotal, defaulting to `0%` for tax-exempt customers.

---

## Connecting a Future Backend

The persistence layer is isolated behind the `ErpRepository` interface in `src/data/repository.ts`, while business rules live in pure domain modules (`src/features/quotes/quoteMath.ts`, `src/features/orders/orderService.ts`, `src/features/invoices/invoiceService.ts`, `src/features/automation/automationEngine.ts`, and `src/features/reports/reportCalculations.ts`).

To connect a real REST/GraphQL API and database (e.g., PostgreSQL / Prisma / Supabase / Express):
1. Replace `LocalStorageErpRepository` in `src/data/repository.ts` with async API client calls per entity (or migrate `ErpContext.tsx` mutations to optimistic/awaited API calls).
2. Enforce stock checks, sequential document numbering (`QT-`, `SO-`, `INV-`), and invoice payment updates inside server-side database transactions to guarantee concurrency safety.
3. Move `evaluateAutomationAlerts` into a scheduled background job/webhook worker if external email/SMS notifications are enabled later.
