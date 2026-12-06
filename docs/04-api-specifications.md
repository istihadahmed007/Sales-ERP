# 04 — API Specifications (REST + OpenAPI 3.1)

## 1. Conventions & Standard Headers

- **Base Path**: `/api/v1`
- **OpenAPI Docs**: Served by NestJS (`@nestjs/swagger`) at `/api/docs` and `/api/docs-json` (used to generate typed TypeScript & Kotlin API contracts).
- **Required Request Headers** (for tenant-scoped endpoints):
  - `Authorization: Bearer <accessToken>` (or HttpOnly cookie session on Next.js BFF)
  - `X-Company-Id: <uuid>` (validated against `CompanyMembership`)
  - `X-Branch-Id: <uuid>` (optional branch filter/scope; validated against `BranchAccess`)
  - `Idempotency-Key: <uuid>` (required on `POST` mutations for payments, POS sales, stock movements, journal postings, and mobile sync)
  - `X-Request-Id: <uuid>` (echoed in responses and logs)

### Standard Response Envelopes

Paginated list response:
```json
{
  "data": [],
  "meta": {
    "page": 1,
    "pageSize": 25,
    "totalItems": 142,
    "totalPages": 6
  }
}
```

RFC 9457 error response:
```json
{
  "type": "https://salesflow.erp/errors/insufficient-stock",
  "title": "Insufficient warehouse stock",
  "status": 409,
  "detail": "SKU PKG-104 requested 12 units in WH-MAIN, only 8 available.",
  "instance": "/api/v1/sales-orders/confirm",
  "requestId": "req_01J...",
  "fieldErrors": {
    "lines[0].quantity": "Exceeds available stock (8)"
  }
}
```

---

## 2. Endpoint Map Across All 17 Modules

| Module | Endpoints | Key Actions & Notes |
| --- | --- | --- |
| **Auth & Sessions** | `POST /auth/register`, `POST /auth/login`, `POST /auth/google`, `POST /auth/verify-email`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` | Argon2id password verification, Google OAuth ID-token verification, rotating refresh tokens |
| **Companies, Branches & HR** | `GET/POST /companies`, `PATCH /companies/:id`, `GET/POST /branches`, `GET/POST /departments`, `POST /employees/invite`, `POST /employees/accept-invite`, `GET/PATCH /employees`, `POST /attendance/check-in`, `POST /attendance/check-out`, `GET /commissions`, `POST /commissions/approve` | Tenant switch updates active company context; attendance & commissions feed HR/accounting |
| **RBAC & Audit** | `GET/POST/PATCH /roles`, `GET /permissions`, `GET /audit-logs` | Filterable by actor, entityType, date range |
| **CRM & Customers / Suppliers** | `GET/POST/PATCH /customers`, `GET /customers/:id/360`, `GET/POST/PATCH /suppliers`, `GET/POST/PATCH /leads`, `POST /leads/:id/stage`, `POST /leads/:id/convert`, `GET/POST/PATCH /tasks`, `GET/POST /activities`, `GET/POST /communications` | `360` returns leads, quotes, orders, invoices, bookings, and balance summary |
| **Products, Inventory & Procurement** | `GET/POST/PATCH /products`, `GET /products/barcode/:code`, `GET/POST /warehouses`, `GET /inventory/balances`, `POST /inventory/adjustments`, `GET/POST /inventory/transfers`, `POST /inventory/transfers/:id/receive`, `GET/POST /purchase-requests`, `GET/POST /purchase-orders`, `POST /purchase-orders/:id/receive` | Atomic stock adjustments & goods receiving write `StockMovement` + GL entries |
| **Double-Entry Accounting** | `GET/POST/PATCH /accounting/accounts`, `GET/POST /accounting/fiscal-periods`, `POST /accounting/fiscal-periods/:id/close`, `GET/POST /accounting/journals`, `POST /accounting/journals/:id/post`, `POST /accounting/journals/:id/reverse`, `GET/POST /accounting/expenses`, `GET/POST /accounting/bank-reconciliations`, `GET /accounting/reports/trial-balance`, `GET /accounting/reports/pnl`, `GET /accounting/reports/balance-sheet`, `GET /accounting/reports/cash-flow` | Posted journals strictly validate `SUM(debit) == SUM(credit)` and open fiscal period |
| **Sales, Quotes, Invoices & Payments** | `GET/POST/PATCH /quotations`, `POST /quotations/:id/approve`, `POST /quotations/:id/convert-order`, `GET/POST /sales-orders`, `POST /sales-orders/:id/confirm`, `POST /sales-orders/:id/cancel`, `GET/POST /invoices`, `POST /invoices/:id/issue`, `GET /invoices/:id/pdf`, `POST /payments/customer`, `POST /payments/supplier`, `GET/POST /sales-returns`, `POST /credit-notes/:id/issue` | `Idempotency-Key` enforced on order confirmation, invoice issuance, and payments |
| **Retail POS & E-Commerce** | `GET/POST /pos/registers`, `POST /pos/shifts/open`, `POST /pos/shifts/:id/close`, `POST /pos/sales`, `GET/POST /online-orders`, `PATCH /deliveries/:id/status`, `GET/POST /promotions`, `GET/POST /loyalty/:customerId` | POS checkout executes stock deduction + payment + journal + loyalty in 1 DB transaction |
| **Travel Agency & Visa** | `GET/POST /travel/inquiries`, `GET/POST/PATCH /travel/packages`, `GET/POST /travel/bookings`, `POST /travel/bookings/:id/confirm`, `GET/POST /travel/passengers`, `GET/POST/PATCH /travel/visas`, `POST /travel/visas/:id/transition`, `POST /travel/documents` | Travel bookings generate shared core `Invoice` + `JournalEntry` + `CommissionLedger` |
| **Workflow Automation & Notifications** | `GET/POST/PATCH /automations/rules`, `POST /automations/rules/:id/test`, `GET /automations/executions`, `POST /automations/executions/:id/retry`, `GET /notifications`, `POST /notifications/:id/read`, `GET /notifications/stream` (SSE) | BullMQ dispatches scheduled & event rules with retry backoff and dead-letter visibility |
| **AI Business Assistant** | `POST /ai/conversations`, `POST /ai/conversations/:id/messages`, `POST /ai/proposals/:id/approve`, `POST /ai/proposals/:id/reject`, `GET /ai/insights/forecast`, `GET /ai/insights/overdue-risk` | Tool outputs grounded in real DB queries; state-changing actions require `/approve` |
| **Files & Integrations** | `POST /files/presign-upload`, `POST /files/complete`, `GET /files/:id/presign-download`, `GET/POST/DELETE /integrations/api-keys`, `GET/POST /integrations/webhooks` | Direct-to-S3 upload with MIME/size validation; HMAC-SHA256 webhook signatures |
| **Android Offline Sync** | `POST /sync/push`, `GET /sync/pull?cursor=...` | Batched idempotent mutation replay + incremental delta pull scoped to user's branch/company |
