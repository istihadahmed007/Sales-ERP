export const DEMO_WORKSPACE_ADMIN_EMAIL = 'demo-admin@demo.salesflow.dev';
export const DEMO_PLATFORM_ADMIN_EMAIL = 'demo-superadmin@demo.salesflow.dev';
export const DEMO_SALES_MGR_EMAIL = 'demo-sales-mgr@demo.salesflow.dev';
export const DEMO_SALES_REP_EMAIL = 'demo-rep@demo.salesflow.dev';
export const DEMO_TENANT_SLUG = 'demo-erp-workspace';

export interface DemoAccountDescriptor {
  accountType: 'WORKSPACE_ADMIN' | 'PLATFORM_ADMIN';
  email: string;
  displayName: string;
  roleLabel: string;
  summary: string;
  landingPath: string;
  isPlatformOperator: boolean;
}

export const DEMO_PUBLIC_ACCOUNTS: DemoAccountDescriptor[] = [
  {
    accountType: 'WORKSPACE_ADMIN',
    email: DEMO_WORKSPACE_ADMIN_EMAIL,
    displayName: 'Alex Mercer [DEMO]',
    roleLabel: 'Demo Workspace Admin (OWNER)',
    summary:
      'Full ERP administrator access across CRM, Sales, Inventory, Accounting, Retail POS, Travel, Workflows, and AI Copilot inside an isolated demo tenant.',
    landingPath: '/',
    isPlatformOperator: false,
  },
  {
    accountType: 'PLATFORM_ADMIN',
    email: DEMO_PLATFORM_ADMIN_EMAIL,
    displayName: 'Elena Vance [DEMO]',
    roleLabel: 'Demo Platform Super Admin',
    summary:
      'Dedicated demo operator account for previewing the /admin Super Admin console, strictly scoped to demo sandbox records.',
    landingPath: '/admin',
    isPlatformOperator: true,
  },
];
