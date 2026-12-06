import { ModuleCategory, Prisma } from '@prisma/client';
import { BUSINESS_MODULE_KEYS } from '@salesflow/shared';

export interface BaseBusinessModuleSeed {
  key: string;
  name: string;
  description: string;
  category: ModuleCategory;
  version: string;
  isCore: boolean;
  isActive: boolean;
  dependsOnKeys: string[];
  defaultConfig: Prisma.InputJsonValue;
}

export const BASE_BUSINESS_MODULES: BaseBusinessModuleSeed[] = [
  {
    key: BUSINESS_MODULE_KEYS.CORE_PLATFORM,
    name: 'Core Platform',
    description:
      'Base multi-tenant organization, company, branch, and runtime configuration foundation.',
    category: ModuleCategory.PLATFORM,
    version: '1.0.0',
    isCore: true,
    isActive: true,
    dependsOnKeys: [],
    defaultConfig: { strictTenantIsolation: true },
  },
  {
    key: BUSINESS_MODULE_KEYS.SALES,
    name: 'Sales Management & Invoicing',
    description:
      'Quotations with revisions & approvals, sales orders, fulfillment & delivery tracking, invoicing, partial payments & allocations, credit notes, refunds, sales returns, targets, commissions, printable docs, and notifications.',
    category: ModuleCategory.COMMERCE,
    version: '1.0.0',
    isCore: false,
    isActive: true,
    dependsOnKeys: [BUSINESS_MODULE_KEYS.CORE_PLATFORM],
    defaultConfig: { autoPostAccountingOnInvoice: true, autoReserveStockOnConfirm: true },
  },
  {
    key: BUSINESS_MODULE_KEYS.RETAIL_POS,
    name: 'Retail & Point of Sale',
    description:
      'Branch-level retail store operations, registers, and storefront workflows (future domain module).',
    category: ModuleCategory.COMMERCE,
    version: '1.0.0',
    isCore: false,
    isActive: true,
    dependsOnKeys: [BUSINESS_MODULE_KEYS.CORE_PLATFORM],
    defaultConfig: { receiptFooterEnabled: true },
  },
  {
    key: BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
    name: 'Travel Operations',
    description:
      'Travel desk booking, itinerary, and supplier coordination module (future domain module).',
    category: ModuleCategory.OPERATIONS,
    version: '1.0.0',
    isCore: false,
    isActive: true,
    dependsOnKeys: [BUSINESS_MODULE_KEYS.CORE_PLATFORM],
    defaultConfig: { gdsIntegrationEnabled: false },
  },
  {
    key: BUSINESS_MODULE_KEYS.INVENTORY,
    name: 'Catalog, Inventory & Procurement',
    description:
      'Product/service catalog, price lists, taxes, multi-warehouse stock, lots/serials, transfers, counts, and procurement workflows.',
    category: ModuleCategory.OPERATIONS,
    version: '1.0.0',
    isCore: false,
    isActive: true,
    dependsOnKeys: [BUSINESS_MODULE_KEYS.CORE_PLATFORM],
    defaultConfig: { valuationMethod: 'FIFO' },
  },
  {
    key: BUSINESS_MODULE_KEYS.ACCOUNTING,
    name: 'Accounting & General Ledger',
    description:
      'Double-entry general ledger, chart of accounts, fiscal period closing, AR/AP, banking reconciliation, expenses, multi-currency, posting rules, and financial reports.',
    category: ModuleCategory.FINANCE,
    version: '1.0.0',
    isCore: false,
    isActive: true,
    dependsOnKeys: [BUSINESS_MODULE_KEYS.CORE_PLATFORM],
    defaultConfig: { doubleEntryEnforced: true },
  },
  {
    key: BUSINESS_MODULE_KEYS.CRM,
    name: 'Customer Relationship Management',
    description:
      'Leads, pipelines, customer/supplier master records, activities, tasks, and dashboards.',
    category: ModuleCategory.GROWTH,
    version: '1.0.0',
    isCore: false,
    isActive: true,
    dependsOnKeys: [BUSINESS_MODULE_KEYS.CORE_PLATFORM],
    defaultConfig: {},
  },
  {
    key: BUSINESS_MODULE_KEYS.WORKFLOW_AUTOMATION,
    name: 'Business Workflow Automation Engine',
    description:
      'Visual rule/DAG builder, event and scheduled triggers, delayed actions, approval gates, retries, templates, Email, approved WhatsApp, and signed webhooks.',
    category: ModuleCategory.PLATFORM,
    version: '1.0.0',
    isCore: false,
    isActive: true,
    dependsOnKeys: [BUSINESS_MODULE_KEYS.CORE_PLATFORM],
    defaultConfig: { enforceApprovalForSensitiveActions: true, requireApprovedWhatsAppTemplates: true },
  },
  {
    key: BUSINESS_MODULE_KEYS.AI_COPILOT,
    name: 'AI Copilot & Tooling',
    description:
      'Permission-scoped AI assistant and workflow automation layer (future domain module).',
    category: ModuleCategory.INTELLIGENCE,
    version: '1.0.0',
    isCore: false,
    isActive: true,
    dependsOnKeys: [BUSINESS_MODULE_KEYS.CORE_PLATFORM],
    defaultConfig: { requireHumanApprovalForWrites: true },
  },
];
