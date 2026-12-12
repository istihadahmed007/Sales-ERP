'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  Building2,
  ChevronRight,
  ClipboardList,
  Contact2,
  Database,
  FileSpreadsheet,
  Kanban,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { RoleBadge } from '@/components/ui/Badge';
import { ToastContainer } from '@/components/ui/ToastContainer';
import { todayISO } from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import { isProductLowStock } from '../automation/automationEngine';
import { EmailComposerModal } from '../email/EmailComposerModal';
import { deriveInvoiceStatus } from '../invoices/invoiceService';
import { useErp } from '../store/useErp';
import { NotificationCenter } from './NotificationCenter';
import { OnboardingView } from './OnboardingView';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: number;
  badgeTone?: 'amber' | 'rose' | 'lavender';
}

const BYPASS_SHELL_PREFIXES = ['/login', '/auth', '/unsubscribe'];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const isBypass = BYPASS_SHELL_PREFIXES.some((p) => pathname.startsWith(p));

  const {
    authMode,
    loading,
    error,
    bootstrap,
    activeCompanyId,
    db,
    currency,
    timezone,
    legacyMigration,
    refreshAll,
    switchCompany,
    signOut,
    importLegacyRecords,
    dismissLegacyMigration,
    pushToast,
  } = useErp();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [railExpanded, setRailExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [migratingLegacy, setMigratingLegacy] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const quickAddRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
      if (
        quickAddRef.current &&
        !quickAddRef.current.contains(e.target as Node)
      ) {
        setQuickAddOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const lowStockCount = useMemo(
    () => db.products.filter(isProductLowStock).length,
    [db.products],
  );

  const overdueInvoiceCount = useMemo(() => {
    const today = todayISO(undefined, timezone);
    return db.invoices.filter((inv) => deriveInvoiceStatus(inv, today) === 'Overdue')
      .length;
  }, [db.invoices, timezone]);

  const awaitingQuotesCount = useMemo(
    () => db.quotes.filter((q) => q.status === 'Sent').length,
    [db.quotes],
  );

  const navItems: NavItem[] = useMemo(
    () => [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/leads', label: 'Leads', icon: Users },
      { to: '/pipeline', label: 'Pipeline', icon: Kanban },
      { to: '/contacts', label: 'Contacts', icon: Contact2 },
      { to: '/customers', label: 'Customers', icon: Building2 },
      {
        to: '/quotes',
        label: 'Quotes',
        icon: FileSpreadsheet,
        badge: awaitingQuotesCount || undefined,
        badgeTone: 'lavender',
      },
      { to: '/orders', label: 'Orders', icon: ClipboardList },
      {
        to: '/inventory',
        label: 'Inventory',
        icon: Boxes,
        badge: lowStockCount || undefined,
        badgeTone: 'amber',
      },
      {
        to: '/invoices',
        label: 'Invoices',
        icon: Receipt,
        badge: overdueInvoiceCount || undefined,
        badgeTone: 'rose',
      },
      { to: '/emails', label: 'Emails', icon: Mail },
      { to: '/reports', label: 'Reports', icon: BarChart3 },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
    [awaitingQuotesCount, lowStockCount, overdueInvoiceCount],
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const results: Array<{
      id: string;
      kind: string;
      label: string;
      sub: string;
      route: string;
    }> = [];

    for (const c of db.contacts) {
      if (
        c.fullName.toLowerCase().includes(q) ||
        (c.companyName ?? '').toLowerCase().includes(q) ||
        (c.email ?? '').toLowerCase().includes(q)
      ) {
        results.push({
          id: `cnt-${c.id}`,
          kind: 'Contact',
          label: c.fullName,
          sub: c.email ?? c.phone ?? c.companyName ?? 'Contact',
          route: `/contacts?contactId=${c.id}`,
        });
      }
    }

    for (const c of db.customers) {
      if (
        c.name.toLowerCase().includes(q) ||
        c.companyName.toLowerCase().includes(q) ||
        c.accountCode.toLowerCase().includes(q)
      ) {
        results.push({
          id: `cust-${c.id}`,
          kind: 'Customer',
          label: c.companyName || c.name,
          sub: `${c.accountCode} • ${c.name}`,
          route: `/customers/${c.id}`,
        });
      }
    }

    for (const l of db.leads) {
      if (
        l.company.toLowerCase().includes(q) ||
        l.name.toLowerCase().includes(q)
      ) {
        results.push({
          id: `lead-${l.id}`,
          kind: 'Lead',
          label: l.company,
          sub: `${l.name} • ${l.status}`,
          route: `/leads?leadId=${l.id}`,
        });
      }
    }

    for (const p of db.products) {
      if (
        p.sku.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q)
      ) {
        results.push({
          id: `prod-${p.id}`,
          kind: 'Product',
          label: `${p.sku} — ${p.name}`,
          sub: `${p.stockQuantity} ${p.unit} • ${formatCurrency(p.unitPrice, currency)}`,
          route: `/inventory?productId=${p.id}`,
        });
      }
    }

    for (const qt of db.quotes) {
      if (qt.quoteNumber.toLowerCase().includes(q)) {
        results.push({
          id: `qt-${qt.id}`,
          kind: 'Quote',
          label: qt.quoteNumber,
          sub: `${qt.status} • ${formatCurrency(qt.total, currency)}`,
          route: `/quotes?quoteId=${qt.id}`,
        });
      }
    }

    for (const ord of db.orders) {
      if (ord.orderNumber.toLowerCase().includes(q)) {
        results.push({
          id: `ord-${ord.id}`,
          kind: 'Order',
          label: ord.orderNumber,
          sub: `${ord.status} • ${formatCurrency(ord.total, currency)}`,
          route: `/orders?orderId=${ord.id}`,
        });
      }
    }

    for (const inv of db.invoices) {
      if (inv.invoiceNumber.toLowerCase().includes(q)) {
        results.push({
          id: `inv-${inv.id}`,
          kind: 'Invoice',
          label: inv.invoiceNumber,
          sub: `Bal ${formatCurrency(inv.balanceDue, currency)}`,
          route: `/invoices?invoiceId=${inv.id}`,
        });
      }
    }

    return results.slice(0, 10);
  }, [
    currency,
    db.contacts,
    db.customers,
    db.invoices,
    db.leads,
    db.orders,
    db.products,
    db.quotes,
    searchQuery,
  ]);

  useEffect(() => {
    if (isBypass || authMode === 'disabled') return;
    if (!loading && !bootstrap && !error) {
      const search =
        typeof window !== 'undefined' ? window.location.search : '';
      const target = `${pathname}${search}`;
      const nextParam =
        target && target !== '/'
          ? `?next=${encodeURIComponent(target)}`
          : '';
      router.replace(`/login${nextParam}`);
    }
  }, [authMode, bootstrap, error, isBypass, loading, pathname, router]);

  if (isBypass) {
    return (
      <>
        {children}
        <ToastContainer />
      </>
    );
  }

  if (loading && !bootstrap) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#eceef9] p-4">
        <div className="flex items-center gap-3 rounded-2xl border border-[#e6e5f5] bg-white px-6 py-4 shadow-sm">
          <RefreshCw className="h-5 w-5 animate-spin text-lavender-600" />
          <div>
            <p className="text-sm font-semibold text-navy-900">
              Connecting to SalesFlow ERP
            </p>
            <p className="text-xs text-[#64657e]">
              {authMode === 'disabled'
                ? 'Loading PostgreSQL workspace...'
                : 'Verifying Supabase authentication and loading PostgreSQL workspace...'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!loading && !bootstrap && !error && authMode !== 'disabled') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#eceef9] p-4">
        <div className="flex items-center gap-3 rounded-2xl border border-[#e6e5f5] bg-white px-6 py-4 shadow-sm">
          <RefreshCw className="h-5 w-5 animate-spin text-lavender-600" />
          <div>
            <p className="text-sm font-semibold text-navy-900">
              Redirecting to Sign In
            </p>
            <p className="text-xs text-[#64657e]">
              Your session is not active. Please authenticate to continue.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!loading && !bootstrap && error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#eceef9] p-4">
        <div className="w-full max-w-lg rounded-2xl border border-rose-200 bg-white p-6 shadow-lg">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div>
              <h1 className="text-base font-bold text-navy-900">
                Database / API Connection Unavailable
              </h1>
              <p className="mt-1 text-sm text-[#64657e]">{error}</p>
              <p className="mt-2 text-xs text-slate-500">
                No fake or cached demo data will be displayed when the backend
                database is unavailable.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void refreshAll()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-4 py-2 text-xs font-semibold text-white hover:bg-lavender-700"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry Connection
                </button>
                {authMode !== 'disabled' && (
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="rounded-xl border border-[#dfdef0] px-4 py-2 text-xs font-medium text-slate-700 hover:bg-lavender-50"
                  >
                    Back to Login
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (bootstrap?.needsOnboarding) {
    return (
      <>
        <OnboardingView />
        <ToastContainer />
      </>
    );
  }

  const companyInitials = (db.settings.companyName || 'SF')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="min-h-screen bg-[#eceef9] p-0 sm:p-3 lg:p-4">
      <div className="mx-auto flex min-h-screen max-w-[1640px] flex-col overflow-hidden bg-white shadow-[0_24px_60px_-24px_rgba(23,22,46,0.18)] sm:min-h-[calc(100vh-1.5rem)] sm:rounded-[28px] sm:border sm:border-[#e7e6f5] lg:min-h-[calc(100vh-2rem)] lg:flex-row">
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-40 bg-navy-900/40 backdrop-blur-[1px] lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}

        <aside
          className={`fixed inset-y-0 left-0 z-50 flex flex-col bg-navy-900 text-slate-200 transition-all duration-200 lg:static ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          } ${railExpanded ? 'w-60' : 'w-60 lg:w-[76px]'}`}
        >
          <div
            className={`flex h-16 items-center border-b border-white/10 px-4 ${
              railExpanded ? 'justify-between' : 'justify-between lg:justify-center'
            }`}
          >
            <Link
              href="/"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center gap-3"
              title={db.settings.companyName || 'SalesFlow ERP'}
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-lavender-600 text-xs font-bold text-white shadow-sm">
                {companyInitials || 'SF'}
              </div>
              <div className={railExpanded ? 'block' : 'block lg:hidden'}>
                <p className="max-w-[140px] truncate text-sm font-bold tracking-tight text-white">
                  {db.settings.companyName || 'SalesFlow ERP'}
                </p>
                <p className="text-[11px] text-[#9b9db8]">
                  {currency} • {db.settings.currentUserRole}
                </p>
              </div>
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation"
              className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <nav
            className="flex-1 space-y-1 overflow-y-auto px-2.5 py-4"
            aria-label="Primary navigation"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.to === '/'
                  ? pathname === '/'
                  : pathname === item.to || pathname.startsWith(`${item.to}/`);
              return (
                <Link
                  key={item.to}
                  href={item.to}
                  onClick={() => setMobileMenuOpen(false)}
                  title={!railExpanded ? item.label : undefined}
                  className={`group relative flex items-center rounded-xl py-2.5 text-sm font-medium transition ${
                    railExpanded
                      ? 'justify-between px-3'
                      : 'justify-between px-3 lg:justify-center lg:px-0'
                  } ${
                    isActive
                      ? 'bg-lavender-600 text-white shadow-sm'
                      : 'text-[#9ea0bb] hover:bg-white/8 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-[18px] w-[18px] shrink-0" />
                    <span className={railExpanded ? 'block' : 'block lg:hidden'}>
                      {item.label}
                    </span>
                  </span>

                  {item.badge !== undefined && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                        railExpanded
                          ? ''
                          : 'lg:absolute lg:top-1.5 lg:right-2 lg:px-1 lg:py-0 lg:text-[9px]'
                      } ${
                        item.badgeTone === 'rose'
                          ? 'bg-rose-500 text-white'
                          : item.badgeTone === 'amber'
                            ? 'bg-amber-400 text-navy-900'
                            : 'bg-lavender-500/30 text-lavender-100'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="hidden border-t border-white/10 p-3 lg:block">
            <button
              type="button"
              onClick={() => setRailExpanded((v) => !v)}
              title={railExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
              className={`flex w-full items-center rounded-xl py-2 text-xs font-medium text-[#9ea0bb] transition hover:bg-white/8 hover:text-white ${
                railExpanded ? 'justify-between px-3' : 'justify-center px-0'
              }`}
            >
              {railExpanded && <span>Collapse</span>}
              {railExpanded ? (
                <PanelLeftClose className="h-4 w-4" />
              ) : (
                <PanelLeftOpen className="h-4 w-4" />
              )}
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col bg-[#fafafd]">
          <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-[#ececf7] bg-white/95 px-4 py-3 backdrop-blur-xs lg:px-7">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open menu"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#e7e6f5] text-navy-900 hover:bg-lavender-50 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="hidden sm:block">
                <p className="text-xs font-semibold text-navy-900">
                  {db.settings.companyName}
                </p>
                <p className="text-[11px] text-[#64657e]">
                  {bootstrap?.user.email}
                </p>
              </div>
            </div>

            {/* Global Search */}
            <div
              className="relative order-3 w-full md:order-2 md:max-w-md md:flex-1"
              ref={searchBoxRef}
            >
              <Search className="pointer-events-none absolute top-2.5 left-3.5 h-4 w-4 text-[#8a8ba6]" />
              <input
                type="search"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder="Search contacts, customers, leads, SKUs, quotes, orders..."
                aria-label="Global ERP search"
                className="h-9 w-full rounded-xl border border-[#e7e6f5] bg-[#f8f8fe] pr-3 pl-9 text-sm text-navy-900 placeholder:text-[#8a8ba6] focus:border-lavender-500 focus:bg-white focus:outline-hidden"
              />

              {searchFocused && searchQuery.trim().length >= 2 && (
                <div className="absolute right-0 left-0 z-40 mt-1.5 overflow-hidden rounded-2xl border border-[#e6e5f5] bg-white shadow-xl">
                  {searchResults.length === 0 ? (
                    <p className="px-4 py-3 text-xs text-[#64657e]">
                      No matching records for &ldquo;{searchQuery}&rdquo;.
                    </p>
                  ) : (
                    <ul className="max-h-80 divide-y divide-[#f1f1f9] overflow-y-auto">
                      {searchResults.map((res) => (
                        <li key={res.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSearchFocused(false);
                              setSearchQuery('');
                              router.push(res.route);
                            }}
                            className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-lavender-50/60"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-navy-900">
                                {res.label}
                              </p>
                              <p className="truncate text-xs text-[#64657e]">
                                {res.sub}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-lg bg-lavender-50 px-2 py-0.5 text-[11px] font-medium text-lavender-700">
                              {res.kind}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {/* Right: Workspace Status, Company Switcher, Notifications, Settings, Quick Action */}
            <div className="order-2 flex shrink-0 items-center gap-2 md:order-3">
              {authMode === 'disabled' && (
                <span
                  title="Temporary local development mode with authentication disabled. Enable AUTH_MODE=supabase before public deployment."
                  className="hidden rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 md:inline-flex"
                >
                  Dev Direct Access
                </span>
              )}

              {authMode !== 'disabled' &&
                bootstrap &&
                bootstrap.companies.length > 1 && (
                  <select
                    aria-label="Active company workspace"
                    value={activeCompanyId ?? ''}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      void switchCompany(nextId).catch(() => undefined);
                    }}
                    className="h-9 max-w-[140px] rounded-xl border border-[#e7e6f5] bg-[#f8f8fe] px-2 text-xs font-medium text-navy-900 sm:max-w-none sm:px-2.5"
                  >
                    {bootstrap.companies.map((c) => (
                      <option key={c.companyId} value={c.companyId}>
                        {c.name} ({c.currency})
                      </option>
                    ))}
                  </select>
                )}

              <div className="hidden items-center gap-2 sm:flex">
                <RoleBadge role={db.settings.currentUserRole} />
              </div>

              <NotificationCenter />

              <Link
                href="/settings"
                aria-label="Open settings"
                title="Settings & Integrations"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#e7e6f5] bg-[#f8f8fe] text-[#4e4f68] transition hover:border-lavender-300 hover:bg-lavender-50 hover:text-navy-900"
              >
                <Settings className="h-4 w-4" />
              </Link>

              {authMode !== 'disabled' && (
                <button
                  type="button"
                  onClick={() => void signOut()}
                  title="Sign out"
                  aria-label="Sign out"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#e7e6f5] bg-[#f8f8fe] text-[#4e4f68] transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              )}

              <div className="relative" ref={quickAddRef}>
                <button
                  type="button"
                  onClick={() => setQuickAddOpen((v) => !v)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-navy-900 px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-navy-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Quick Action</span>
                </button>

                {quickAddOpen && (
                  <div className="absolute right-0 z-40 mt-2 w-56 overflow-hidden rounded-2xl border border-[#e6e5f5] bg-white p-1.5 shadow-xl">
                    {[
                      { label: 'Contacts & Google Sync', to: '/contacts' },
                      { label: 'Go to Leads', to: '/leads' },
                      { label: 'Create Quote', to: '/quotes' },
                      { label: 'Review Sales Orders', to: '/orders' },
                      { label: 'Record Invoice Payment', to: '/invoices' },
                      { label: 'Integrations Status', to: '/settings?tab=integrations' },
                    ].map((act) => (
                      <button
                        key={act.to}
                        type="button"
                        onClick={() => {
                          setQuickAddOpen(false);
                          router.push(act.to);
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-navy-900 transition hover:bg-lavender-50 hover:text-lavender-700"
                      >
                        <span>{act.label}</span>
                        <ChevronRight className="h-3.5 w-3.5 text-[#9c9db5]" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Safe One-Time LocalStorage Migration Banner */}
          {legacyMigration && (
            <div className="border-b border-amber-200 bg-amber-50 px-4 py-3 lg:px-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs text-amber-900">
                  <Database className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <div>
                    <p className="font-semibold">
                      Legacy LocalStorage Data Detected &amp; Backed Up
                    </p>
                    <p className="mt-0.5">
                      Found{' '}
                      <strong>
                        {legacyMigration.customers.length} customers,{' '}
                        {legacyMigration.leads.length} leads, and{' '}
                        {legacyMigration.products.length} products
                      </strong>{' '}
                      created by you (automatically excluded{' '}
                      {legacyMigration.discardedSeededCount} Northstar sample
                      fixtures).
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={migratingLegacy}
                    onClick={async () => {
                      setMigratingLegacy(true);
                      try {
                        await importLegacyRecords();
                      } catch (err) {
                        pushToast({
                          type: 'error',
                          title: 'Migration failed',
                          description:
                            err instanceof Error
                              ? err.message
                              : 'Unable to migrate legacy records.',
                        });
                      } finally {
                        setMigratingLegacy(false);
                      }
                    }}
                    className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                  >
                    {migratingLegacy ? 'Migrating...' : 'Migrate to PostgreSQL'}
                  </button>
                  <button
                    type="button"
                    onClick={dismissLegacyMigration}
                    className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="border-b border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 lg:px-8">
              <strong>Sync notice:</strong> {error}
            </div>
          )}

          <main className="flex-1 p-4 sm:p-6 lg:px-8 lg:py-6">{children}</main>
        </div>
      </div>

      <EmailComposerModal />
      <ToastContainer />
    </div>
  );
}
