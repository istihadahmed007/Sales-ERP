'use client';

import {
  Activity,
  Blocks,
  BookOpenCheck,
  Building2,
  CreditCard,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  ShieldCheck,
  TrendingUp,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import React, { useState } from 'react';
import { DemoModeBanner } from '../auth/demo-mode-banner';
import { useAdminAuth } from './admin-auth-context';

interface NavGroup {
  group: string;
  items: Array<{
    key: string;
    label: string;
    href: string;
    matchPath: string;
    matchSection?: string;
    icon: React.ReactNode;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    group: 'Control Plane',
    items: [
      {
        key: 'overview',
        label: 'Overview',
        href: '/admin',
        matchPath: '/admin',
        icon: <LayoutDashboard className="h-4 w-4" />,
      },
      {
        key: 'sales',
        label: 'Sales & Revenue',
        href: '/admin?section=sales',
        matchPath: '/admin',
        matchSection: 'sales',
        icon: <TrendingUp className="h-4 w-4" />,
      },
      {
        key: 'inventory',
        label: 'Inventory',
        href: '/admin?section=inventory',
        matchPath: '/admin',
        matchSection: 'inventory',
        icon: <Package className="h-4 w-4" />,
      },
      {
        key: 'accounting',
        label: 'Accounting',
        href: '/admin?section=accounting',
        matchPath: '/admin',
        matchSection: 'accounting',
        icon: <BookOpenCheck className="h-4 w-4" />,
      },
    ],
  },
  {
    group: 'Tenants & Access',
    items: [
      {
        key: 'tenants',
        label: 'Tenants',
        href: '/admin/tenants',
        matchPath: '/admin/tenants',
        icon: <Building2 className="h-4 w-4" />,
      },
      {
        key: 'subscriptions',
        label: 'Subscriptions',
        href: '/admin/tenants?section=subscriptions',
        matchPath: '/admin/tenants',
        matchSection: 'subscriptions',
        icon: <CreditCard className="h-4 w-4" />,
      },
      {
        key: 'modules',
        label: 'Modules',
        href: '/admin/tenants?section=modules',
        matchPath: '/admin/tenants',
        matchSection: 'modules',
        icon: <Blocks className="h-4 w-4" />,
      },
      {
        key: 'users',
        label: 'Users',
        href: '/admin/users',
        matchPath: '/admin/users',
        icon: <Users className="h-4 w-4" />,
      },
      {
        key: 'administrators',
        label: 'Administrators',
        href: '/admin/users?section=administrators',
        matchPath: '/admin/users',
        matchSection: 'administrators',
        icon: <UserCog className="h-4 w-4" />,
      },
    ],
  },
  {
    group: 'Security & Ops',
    items: [
      {
        key: 'security',
        label: 'Security & Audit Logs',
        href: '/admin/security',
        matchPath: '/admin/security',
        icon: <ShieldCheck className="h-4 w-4" />,
      },
      {
        key: 'system',
        label: 'System Monitoring',
        href: '/admin/system',
        matchPath: '/admin/system',
        icon: <Activity className="h-4 w-4" />,
      },
      {
        key: 'settings',
        label: 'Global Settings',
        href: '/admin/system?section=settings',
        matchPath: '/admin/system',
        matchSection: 'settings',
        icon: <Settings className="h-4 w-4" />,
      },
    ],
  },
];

export function AdminShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentSection = searchParams?.get('section') || undefined;
  const { operatorProfile, session, demoResetEpoch, resetDemoWorkspace, logout } = useAdminAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [resettingDemo, setResettingDemo] = useState(false);
  const [demoNotice, setDemoNotice] = useState<string | null>(null);
  const isDemoSession = Boolean(
    operatorProfile?.demoMode || operatorProfile?.operator.isDemo || session?.user.isDemo,
  );

  async function handleResetDemo() {
    setResettingDemo(true);
    setDemoNotice(null);
    try {
      const res = await resetDemoWorkspace();
      if (res.ok) {
        setDemoNotice('Demo sandbox restored cleanly.');
      } else {
        setDemoNotice(res.message);
      }
    } finally {
      setResettingDemo(false);
    }
  }

  const isNavItemActive = (item: NavGroup['items'][number]) => {
    if (pathname !== item.matchPath) return false;
    if (item.matchSection) return currentSection === item.matchSection;
    return !currentSection;
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-slate-950 text-slate-200">
      <div className="flex h-14 items-center justify-between border-b border-slate-800 px-4">
        <Link href="/admin" className="flex items-center gap-2.5" onClick={() => setMobileOpen(false)}>
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-600 text-white">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <p className="text-sm font-semibold tracking-tight text-white">SalesFlow Admin</p>
              {isDemoSession && (
                <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold text-slate-950 uppercase">
                  DEMO
                </span>
              )}
            </div>
            <p className="text-[10px] font-medium text-teal-400">
              {isDemoSession ? 'Demo Platform Super Admin' : 'Platform Super Admin'}
            </p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.group}>
            <p className="px-2.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              {group.group}
            </p>
            <ul className="mt-1.5 space-y-0.5">
              {group.items.map((item) => {
                const active = isNavItemActive(item);
                return (
                  <li key={item.key}>
                    <Link
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-teal-600/20 text-teal-300 ring-1 ring-teal-500/30'
                          : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                      }`}
                    >
                      <span className={active ? 'text-teal-400' : 'text-slate-400'}>{item.icon}</span>
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-800 p-3">
        <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
          <p className="truncate text-xs font-semibold text-white">
            {operatorProfile?.operator.displayName}
          </p>
          <p className="truncate font-mono text-[11px] text-slate-400">
            {operatorProfile?.operator.email}
          </p>
          <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-teal-400">
            <span>Verified Super Admin</span>
            <span>{operatorProfile?.activeSessionsCount ?? 1} session(s)</span>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-100 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-800 lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/70"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full w-64 border-r border-slate-800">
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-slate-900 sm:text-base">{title}</h1>
              {subtitle && <p className="hidden truncate text-xs text-slate-500 sm:block">{subtitle}</p>}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {actions}
            <Link
              href="/"
              className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 sm:inline-flex"
            >
              <span>Tenant ERP</span>
              <ExternalLink className="h-3 w-3" />
            </Link>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 space-y-5 p-4 sm:p-6">
          {isDemoSession && (
            <DemoModeBanner
              variant="admin"
              userEmail={operatorProfile?.operator.email || session?.user.email || ''}
              userDisplayName={
                operatorProfile?.operator.displayName || session?.user.displayName || 'Demo Admin'
              }
              resetting={resettingDemo}
              resetMessage={demoNotice}
              onResetDemo={() => void handleResetDemo()}
            />
          )}
          <div key={demoResetEpoch}>{children}</div>
        </main>
      </div>
    </div>
  );
}
