/**
 * Shared platform constants used across Web, API, and contract packages.
 */

export const API_CONSTANTS = {
  GLOBAL_PREFIX: 'api',
  DEFAULT_VERSION: '1',
  HEADER_REQUEST_ID: 'x-request-id',
  HEADER_TENANT_ID: 'x-tenant-id',
  HEADER_COMPANY_ID: 'x-company-id',
  HEADER_BRANCH_ID: 'x-branch-id',
  REFRESH_COOKIE_NAME: 'sf_refresh_token',
  DOCS_PATH: 'api/docs',
  DOCS_JSON_PATH: 'api/docs-json',
} as const;

export const APP_ENVIRONMENTS = ['development', 'test', 'production'] as const;

export const QUEUE_NAMES = {
  SYSTEM_TASKS: 'system-tasks',
  AUTH_MAILER: 'auth-mailer',
  DOMAIN_EVENTS: 'domain-events',
  WORKFLOW_AUTOMATION: 'workflow-automation',
} as const;

export const SYSTEM_JOB_NAMES = {
  PLATFORM_HEARTBEAT: 'platform.heartbeat',
  TENANT_PROVISIONED: 'tenant.provisioned',
  SEND_VERIFICATION_EMAIL: 'auth.send_verification_email',
  SEND_PASSWORD_RESET_EMAIL: 'auth.send_password_reset_email',
  SEND_INVITATION_EMAIL: 'auth.send_invitation_email',
  DOMAIN_EVENT_PUBLISH: 'domain.event.publish',
  WORKFLOW_STEP_EXECUTE: 'workflow.step.execute',
  WORKFLOW_SCHEDULE_TICK: 'workflow.schedule.tick',
} as const;

export const WORKFLOW_EVENT_KEYS = {
  LEAD_CREATED: 'lead.created',
  LEAD_UNASSIGNED: 'lead.unassigned',
  TASK_OVERDUE: 'task.overdue',
  QUOTATION_APPROVED: 'quotation.approved',
  ORDER_CONFIRMED: 'order.confirmed',
  STOCK_LOW: 'stock.low',
  INVOICE_CREATED: 'invoice.created',
  PAYMENT_OVERDUE: 'payment.overdue',
  PAYMENT_RECEIVED: 'payment.received',
  BOOKING_CONFIRMED: 'booking.confirmed',
  VISA_STATUS_CHANGED: 'visa.status_changed',
} as const;

export type WorkflowEventKey = (typeof WORKFLOW_EVENT_KEYS)[keyof typeof WORKFLOW_EVENT_KEYS];

/**
 * Bidirectional mapping between internal ERP domain events and canonical workflow trigger names
 * so workflows can subscribe to either form seamlessly.
 */
export const WORKFLOW_EVENT_ALIAS_GROUPS: ReadonlyArray<readonly string[]> = [
  ['lead.created', 'crm.lead.created'],
  ['lead.unassigned', 'crm.lead.unassigned'],
  ['task.overdue', 'crm.task.overdue'],
  ['quotation.approved', 'sales.quotation.approved'],
  ['order.confirmed', 'sales.order.confirmed'],
  ['stock.low', 'inventory.low_stock.triggered'],
  ['invoice.created', 'sales.invoice.issued', 'accounting.ar_invoice.issued'],
  ['payment.overdue', 'sales.invoice.overdue', 'accounting.ar_invoice.overdue'],
  ['payment.received', 'sales.payment.recorded', 'accounting.payment.posted'],
  ['booking.confirmed', 'travel.booking.confirmed'],
  ['visa.status_changed', 'travel.visa.status_changed'],
] as const;

export function expandWorkflowEventAliases(eventName: string): string[] {
  const normalized = eventName.trim().toLowerCase();
  const matches = new Set<string>([normalized]);
  for (const group of WORKFLOW_EVENT_ALIAS_GROUPS) {
    if (group.includes(normalized)) {
      for (const item of group) {
        matches.add(item);
      }
    }
  }
  return Array.from(matches);
}

export const DOMAIN_EVENT_NAMES = {
  INVENTORY_STOCK_RECEIVED: 'inventory.stock.received',
  INVENTORY_STOCK_ISSUED: 'inventory.stock.issued',
  INVENTORY_STOCK_RESERVED: 'inventory.stock.reserved',
  INVENTORY_STOCK_RESERVATION_RELEASED: 'inventory.stock.reservation_released',
  INVENTORY_STOCK_ADJUSTED: 'inventory.stock.adjusted',
  INVENTORY_TRANSFER_DISPATCHED: 'inventory.transfer.dispatched',
  INVENTORY_TRANSFER_RECEIVED: 'inventory.transfer.received',
  INVENTORY_COUNT_POSTED: 'inventory.count.posted',
  INVENTORY_CUSTOMER_RETURN_POSTED: 'inventory.customer_return.posted',
  INVENTORY_LOW_STOCK_TRIGGERED: 'inventory.low_stock.triggered',
  INVENTORY_LOW_STOCK_RESOLVED: 'inventory.low_stock.resolved',
  PROCUREMENT_PR_APPROVED: 'procurement.pr.approved',
  PROCUREMENT_PO_APPROVED: 'procurement.po.approved',
  PROCUREMENT_PO_ISSUED: 'procurement.po.issued',
  PROCUREMENT_GRN_POSTED: 'procurement.grn.posted',
  PROCUREMENT_RETURN_POSTED: 'procurement.return.posted',
  ACCOUNTING_JOURNAL_POSTED: 'accounting.journal.posted',
  ACCOUNTING_JOURNAL_REVERSED: 'accounting.journal.reversed',
  ACCOUNTING_PERIOD_CLOSED: 'accounting.period.closed',
  ACCOUNTING_PAYMENT_POSTED: 'accounting.payment.posted',
  ACCOUNTING_EXPENSE_POSTED: 'accounting.expense.posted',
  ACCOUNTING_RECONCILIATION_COMPLETED: 'accounting.reconciliation.completed',
  SALES_QUOTATION_APPROVED: 'sales.quotation.approved',
  SALES_ORDER_CONFIRMED: 'sales.order.confirmed',
  SALES_ORDER_CANCELLED: 'sales.order.cancelled',
  SALES_DELIVERY_DISPATCHED: 'sales.delivery.dispatched',
  SALES_DELIVERY_DELIVERED: 'sales.delivery.delivered',
  SALES_INVOICE_ISSUED: 'sales.invoice.issued',
  SALES_PAYMENT_RECORDED: 'sales.payment.recorded',
  SALES_CREDIT_NOTE_ISSUED: 'sales.credit_note.issued',
  SALES_REFUND_PROCESSED: 'sales.refund.processed',
  SALES_RETURN_COMPLETED: 'sales.return.completed',
  SALES_COMMISSION_CALCULATED: 'sales.commission.calculated',
  RETAIL_SESSION_OPENED: 'retail.session.opened',
  RETAIL_SESSION_CLOSED: 'retail.session.closed',
  RETAIL_SALE_COMPLETED: 'retail.sale.completed',
  RETAIL_ONLINE_ORDER_PLACED: 'retail.online_order.placed',
  RETAIL_ONLINE_ORDER_DELIVERED: 'retail.online_order.delivered',
  RETAIL_RETURN_PROCESSED: 'retail.return.processed',
  TRAVEL_INQUIRY_CREATED: 'travel.inquiry.created',
  TRAVEL_QUOTATION_APPROVED: 'travel.quotation.approved',
  TRAVEL_BOOKING_CONFIRMED: 'travel.booking.confirmed',
  TRAVEL_VISA_STATUS_CHANGED: 'travel.visa.status_changed',
  TRAVEL_PAYMENT_RECEIVED: 'travel.payment.received',
  TRAVEL_COMMISSION_POSTED: 'travel.commission.posted',
  AI_QUERY_COMPLETED: 'ai.query.completed',
  AI_PROPOSAL_CREATED: 'ai.proposal.created',
  AI_PROPOSAL_APPROVED: 'ai.proposal.approved',
  AI_PROPOSAL_EXECUTED: 'ai.proposal.executed',
  AI_PROPOSAL_REJECTED: 'ai.proposal.rejected',
  AI_ANOMALY_DETECTED: 'ai.anomaly.detected',
  AI_USAGE_LIMIT_EXCEEDED: 'ai.usage.limit_exceeded',
} as const;

export const BUSINESS_MODULE_KEYS = {
  CORE_PLATFORM: 'CORE_PLATFORM',
  SALES: 'SALES',
  RETAIL_POS: 'RETAIL_POS',
  TRAVEL_OPERATIONS: 'TRAVEL_OPERATIONS',
  INVENTORY: 'INVENTORY',
  ACCOUNTING: 'ACCOUNTING',
  CRM: 'CRM',
  WORKFLOW_AUTOMATION: 'WORKFLOW_AUTOMATION',
  AI_COPILOT: 'AI_COPILOT',
} as const;

export const PERMISSION_KEYS = {
  TENANT_READ: 'tenant:read',
  TENANT_UPDATE: 'tenant:update',
  TENANT_ARCHIVE: 'tenant:archive',
  TENANT_MANAGE_MODULES: 'tenant:manage_modules',

  COMPANY_CREATE: 'company:create',
  COMPANY_READ: 'company:read',
  COMPANY_UPDATE: 'company:update',

  BRANCH_CREATE: 'branch:create',
  BRANCH_READ: 'branch:read',
  BRANCH_UPDATE: 'branch:update',

  MEMBER_INVITE: 'member:invite',
  MEMBER_READ: 'member:read',
  MEMBER_UPDATE: 'member:update',
  MEMBER_REMOVE: 'member:remove',

  ROLE_CREATE: 'role:create',
  ROLE_READ: 'role:read',
  ROLE_UPDATE: 'role:update',
  ROLE_DELETE: 'role:delete',
  ROLE_ASSIGN: 'role:assign',

  PERMISSION_READ: 'permission:read',
  AUDIT_READ: 'audit:read',

  CRM_PARTY_READ: 'crm:party:read',
  CRM_PARTY_CREATE: 'crm:party:create',
  CRM_PARTY_UPDATE: 'crm:party:update',
  CRM_PARTY_DELETE: 'crm:party:delete',

  CRM_LEAD_READ: 'crm:lead:read',
  CRM_LEAD_CREATE: 'crm:lead:create',
  CRM_LEAD_UPDATE: 'crm:lead:update',
  CRM_LEAD_DELETE: 'crm:lead:delete',
  CRM_LEAD_ASSIGN: 'crm:lead:assign',
  CRM_LEAD_CONVERT: 'crm:lead:convert',
  CRM_LEAD_IMPORT: 'crm:lead:import',

  CRM_PIPELINE_READ: 'crm:pipeline:read',
  CRM_PIPELINE_MANAGE: 'crm:pipeline:manage',

  CRM_ACTIVITY_READ: 'crm:activity:read',
  CRM_ACTIVITY_CREATE: 'crm:activity:create',

  CRM_TASK_READ: 'crm:task:read',
  CRM_TASK_CREATE: 'crm:task:create',
  CRM_TASK_UPDATE: 'crm:task:update',
  CRM_TASK_DELETE: 'crm:task:delete',

  CRM_SEGMENT_READ: 'crm:segment:read',
  CRM_SEGMENT_MANAGE: 'crm:segment:manage',

  CRM_DASHBOARD_READ: 'crm:dashboard:read',

  CATALOG_READ: 'catalog:product:read',
  CATALOG_MANAGE: 'catalog:product:manage',

  INVENTORY_WAREHOUSE_READ: 'inventory:warehouse:read',
  INVENTORY_WAREHOUSE_MANAGE: 'inventory:warehouse:manage',
  INVENTORY_STOCK_READ: 'inventory:stock:read',
  INVENTORY_STOCK_RESERVE: 'inventory:stock:reserve',
  INVENTORY_STOCK_ADJUST: 'inventory:stock:adjust',
  INVENTORY_TRANSFER_MANAGE: 'inventory:transfer:manage',
  INVENTORY_COUNT_MANAGE: 'inventory:count:manage',
  INVENTORY_REPORTS_READ: 'inventory:reports:read',

  PROCUREMENT_SUPPLIER_READ: 'procurement:supplier:read',
  PROCUREMENT_SUPPLIER_MANAGE: 'procurement:supplier:manage',
  PROCUREMENT_PR_READ: 'procurement:pr:read',
  PROCUREMENT_PR_CREATE: 'procurement:pr:create',
  PROCUREMENT_PR_APPROVE: 'procurement:pr:approve',
  PROCUREMENT_PO_READ: 'procurement:po:read',
  PROCUREMENT_PO_MANAGE: 'procurement:po:manage',
  PROCUREMENT_GRN_POST: 'procurement:grn:post',
  PROCUREMENT_RETURN_POST: 'procurement:return:post',

  ACCOUNTING_COA_READ: 'accounting:coa:read',
  ACCOUNTING_COA_MANAGE: 'accounting:coa:manage',
  ACCOUNTING_PERIOD_READ: 'accounting:period:read',
  ACCOUNTING_PERIOD_MANAGE: 'accounting:period:manage',
  ACCOUNTING_JOURNAL_READ: 'accounting:journal:read',
  ACCOUNTING_JOURNAL_CREATE: 'accounting:journal:create',
  ACCOUNTING_JOURNAL_APPROVE: 'accounting:journal:approve',
  ACCOUNTING_JOURNAL_POST: 'accounting:journal:post',
  ACCOUNTING_JOURNAL_REVERSE: 'accounting:journal:reverse',
  ACCOUNTING_AR_READ: 'accounting:ar:read',
  ACCOUNTING_AR_MANAGE: 'accounting:ar:manage',
  ACCOUNTING_AP_READ: 'accounting:ap:read',
  ACCOUNTING_AP_MANAGE: 'accounting:ap:manage',
  ACCOUNTING_BANK_READ: 'accounting:bank:read',
  ACCOUNTING_BANK_MANAGE: 'accounting:bank:manage',
  ACCOUNTING_RECONCILE_MANAGE: 'accounting:reconcile:manage',
  ACCOUNTING_EXPENSE_READ: 'accounting:expense:read',
  ACCOUNTING_EXPENSE_CREATE: 'accounting:expense:create',
  ACCOUNTING_EXPENSE_APPROVE: 'accounting:expense:approve',
  ACCOUNTING_PAYMENT_READ: 'accounting:payment:read',
  ACCOUNTING_PAYMENT_MANAGE: 'accounting:payment:manage',
  ACCOUNTING_RULES_MANAGE: 'accounting:rules:manage',
  ACCOUNTING_REPORTS_READ: 'accounting:reports:read',
  ACCOUNTING_AUDIT_READ: 'accounting:audit:read',

  SALES_QUOTE_READ: 'sales:quotation:read',
  SALES_QUOTE_MANAGE: 'sales:quotation:manage',
  SALES_QUOTE_APPROVE: 'sales:quotation:approve',
  SALES_ORDER_READ: 'sales:order:read',
  SALES_ORDER_MANAGE: 'sales:order:manage',
  SALES_ORDER_CONFIRM: 'sales:order:confirm',
  SALES_ORDER_CANCEL: 'sales:order:cancel',
  SALES_INVOICE_READ: 'sales:invoice:read',
  SALES_INVOICE_MANAGE: 'sales:invoice:manage',
  SALES_PAYMENT_MANAGE: 'sales:payment:manage',
  SALES_CREDIT_NOTE_MANAGE: 'sales:credit_note:manage',
  SALES_REFUND_MANAGE: 'sales:refund:manage',
  SALES_RETURN_MANAGE: 'sales:return:manage',
  SALES_DELIVERY_READ: 'sales:delivery:read',
  SALES_DELIVERY_MANAGE: 'sales:delivery:manage',
  SALES_TARGET_READ: 'sales:target:read',
  SALES_TARGET_MANAGE: 'sales:target:manage',
  SALES_COMMISSION_READ: 'sales:commission:read',
  SALES_COMMISSION_MANAGE: 'sales:commission:manage',
  SALES_REPORTS_READ: 'sales:reports:read',

  NOTIFICATION_READ: 'notifications:read',
  NOTIFICATION_MANAGE: 'notifications:manage',

  WORKFLOW_READ: 'workflow:read',
  WORKFLOW_MANAGE: 'workflow:manage',
  WORKFLOW_EXECUTE: 'workflow:execute',
  WORKFLOW_APPROVE: 'workflow:approve',
  NOTIFICATION_TEMPLATE_READ: 'notification_template:read',
  NOTIFICATION_TEMPLATE_MANAGE: 'notification_template:manage',
  WHATSAPP_TEMPLATE_APPROVE: 'whatsapp:template:approve',
  WEBHOOK_MANAGE: 'webhook:manage',

  RETAIL_POS_READ: 'retail:pos:read',
  RETAIL_POS_OPERATE: 'retail:pos:operate',
  RETAIL_ONLINE_ORDER_READ: 'retail:online_order:read',
  RETAIL_ONLINE_ORDER_MANAGE: 'retail:online_order:manage',
  RETAIL_RETURN_MANAGE: 'retail:return:manage',
  RETAIL_PROMOTION_MANAGE: 'retail:promotion:manage',
  RETAIL_LOYALTY_MANAGE: 'retail:loyalty:manage',
  RETAIL_REPORTS_READ: 'retail:reports:read',

  TRAVEL_INQUIRY_READ: 'travel:inquiry:read',
  TRAVEL_INQUIRY_MANAGE: 'travel:inquiry:manage',
  TRAVEL_PACKAGE_READ: 'travel:package:read',
  TRAVEL_PACKAGE_MANAGE: 'travel:package:manage',
  TRAVEL_QUOTE_MANAGE: 'travel:quotation:manage',
  TRAVEL_BOOKING_READ: 'travel:booking:read',
  TRAVEL_BOOKING_MANAGE: 'travel:booking:manage',
  TRAVEL_VISA_MANAGE: 'travel:visa:manage',
  TRAVEL_DOCUMENT_MANAGE: 'travel:document:manage',
  TRAVEL_FINANCE_MANAGE: 'travel:finance:manage',
  TRAVEL_REPORTS_READ: 'travel:reports:read',

  AI_COPILOT_ASK: 'ai:copilot:ask',
  AI_TOOL_READ: 'ai:tool:read',
  AI_PROPOSAL_CREATE: 'ai:proposal:create',
  AI_PROPOSAL_APPROVE: 'ai:proposal:approve',
  AI_PROPOSAL_EXECUTE: 'ai:proposal:execute',
  AI_PROMPT_MANAGE: 'ai:prompt:manage',
  AI_USAGE_MANAGE: 'ai:usage:manage',
  AI_MONITORING_READ: 'ai:monitoring:read',
} as const;

export const SYSTEM_ROLE_KEYS = {
  OWNER: 'OWNER',
  TENANT_ADMIN: 'TENANT_ADMIN',
  COMPANY_ADMIN: 'COMPANY_ADMIN',
  BRANCH_MANAGER: 'BRANCH_MANAGER',
  STAFF: 'STAFF',
} as const;

export const GOOGLE_OAUTH_ERROR_CODES = {
  NOT_CONFIGURED: 'google_not_configured',
  REDIRECT_MISMATCH: 'google_redirect_mismatch',
  REDIS_UNAVAILABLE: 'google_redis_unavailable',
  STATE_INVALID: 'google_state_invalid',
  CALLBACK_FAILED: 'google_callback_failed',
  EMAIL_UNVERIFIED: 'google_email_unverified',
  ACCOUNT_CONFLICT: 'google_account_conflict',
  ACCOUNT_SUSPENDED: 'account_suspended',
  CANCELLED: 'google_cancelled',
} as const;

export type GoogleOAuthErrorCode =
  (typeof GOOGLE_OAUTH_ERROR_CODES)[keyof typeof GOOGLE_OAUTH_ERROR_CODES];

export const SENSITIVE_LOG_FIELDS = [
  'authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'password',
  'currentPassword',
  'newPassword',
  'passwordHash',
  'secret',
  'clientSecret',
  'googleClientSecret',
  'token',
  'accessToken',
  'refreshToken',
  'idToken',
  'codeVerifier',
  'emergencyCode',
  'emergencyAccessCode',
  'bootstrapSecret',
  'platformAdminBootstrapSecret',
  'databaseUrl',
] as const;
