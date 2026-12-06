# 05 — User Roles & Permissions (RBAC + Scope)

## 1. Permission Model

Every API route and AI tool checks a composite permission tuple:

1. **Authentication**: Valid active `User` (`isActive = true`, `emailVerifiedAt != null` for password logins).
2. **Tenant Membership**: Active `CompanyMembership` (`status = ACTIVE`) for the requested `X-Company-Id`.
3. **Permission Key**: `<module>.<action>` assigned to the user's `Role`.
4. **Branch / Ownership Scope**:
   - `COMPANY`: Full company access.
   - `BRANCH`: Restricted to `BranchAccess` records (or `defaultBranchId`).
   - `OWN`: Restricted to records where `ownerMembershipId == currentMembership.id`.

---

## 2. Default Role Matrix

| Role | Scope | Core Capabilities | Explicit Restrictions |
| --- | --- | --- | --- |
| **Owner / Super Admin** | `COMPANY` | Full access across companies, billing, branches, roles, approvals, accounting period close, API keys, AI action approvals | Cannot alter immutable posted `JournalEntry` or `AuditLog` rows |
| **Company Admin** | `COMPANY` | Manage branches, departments, employees, roles, automations, all operational modules | Cannot delete company owner or modify global tenant billing plan |
| **Branch Manager** | `BRANCH` | Approve high-discount quotes, refunds, purchase requests, transfers, view branch P&L & targets | Cannot access other branches or close company fiscal periods |
| **Sales Rep** | `OWN` / `BRANCH` | Manage assigned leads, tasks, customers, create quotes/orders, view stock availability, AI draft replies | Cannot approve own high-discount quotes, post GL journals, or issue refunds |
| **Accountant / Finance** | `COMPANY` | Manage Chart of Accounts, post/reverse journals, issue invoices, record/allocate payments, bank recon, close fiscal periods, financial reports | Cannot bypass approval on external payouts or alter warehouse physical stock directly |
| **Warehouse Manager** | `BRANCH` | Manage warehouses, stock balances, transfers, adjustments, goods receipts, low-stock alerts | Cannot post manual GL journals or approve sales discounts |
| **Procurement Officer** | `COMPANY` / `BRANCH` | Manage suppliers, purchase requests, purchase orders, supplier bill matching | Cannot close fiscal periods or approve customer refunds |
| **POS Cashier** | `BRANCH` | Open/close own `PosShift`, scan barcodes, process POS checkout, apply active promos, issue receipts | Cannot edit product costs, override shift variances silently, or view GL statements |
| **Travel Agent** | `OWN` / `BRANCH` | Manage travel inquiries, tour packages, bookings, passengers, visa stages, S3 travel documents | Cannot approve agent commission payouts or edit GL accounts |
| **Read-Only Auditor** | `COMPANY` | Read access to financial reports, posted journals, stock movements, and `AuditLog` exports | Zero mutation permissions across all modules |

---

## 3. Canonical Permission Keys (Excerpt)

```text
company.manage          branch.manage           employee.invite         role.manage
audit.read              crm.lead.read           crm.lead.write          crm.customer.write
product.read            product.write           inventory.adjust        inventory.transfer
procurement.po.write    procurement.receive     sales.quote.write       sales.quote.approve
sales.order.write       sales.invoice.issue     sales.return.approve    payment.record
accounting.coa.manage   accounting.journal.post accounting.period.close accounting.report.read
pos.shift.operate       pos.sale.create         travel.booking.write    travel.visa.write
automation.manage       ai.query                ai.action.approve       integration.manage
```

---

## 4. AI Tool Permission Controls

1. **Context Enforcement**: The AI orchestrator receives the caller's exact `(userId, companyId, branchIds, permissions[])`. Every AI read tool passes through the exact same Prisma tenant/branch/ownership filter as the REST API — the LLM **never** generates raw SQL or receives unrestricted DB credentials.
2. **Read vs Proposal Separation**:
   - Read/Analysis tools (sales forecast, overdue invoice summary, reorder recommendations, lead score explanation) execute immediately if the user holds the underlying `.read` permission.
   - Write/Sensitive tools (assigning leads, sending customer emails/WhatsApp messages, creating quotes, recording payments, adjusting stock, posting journal entries) **never execute directly**. Instead they persist an `AiActionProposal` (`PENDING_APPROVAL`) showing exact entities and financial impact.
3. **Human Confirmation Gate**: A user with the required target permission (e.g., `sales.quote.approve` or `payment.record`) must explicitly click **Approve & Execute** via `/ai/proposals/:id/approve` before the underlying domain service commits the transaction.
