import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Boxes,
  Building2,
  ChevronRight,
  ClipboardList,
  FileSpreadsheet,
  Kanban,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Receipt,
  Search,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { isProductLowStock } from '../automation/automationEngine';
import { deriveInvoiceStatus } from '../invoices/invoiceService';
import { useErp } from '../store/useErp';
import { NotificationCenter } from './NotificationCenter';
import { ToastContainer } from '../../components/ui/ToastContainer';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: number;
  badgeTone?: 'amber' | 'rose' | 'lavender';
}

export function AppShell({ children }: { children: ReactNode }) {
  const { db, updateSettings } = useErp();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [railExpanded, setRailExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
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

  const overdueInvoiceCount = useMemo(
    () =>
      db.invoices.filter((inv) => deriveInvoiceStatus(inv) === 'Overdue')
        .length,
    [db.invoices],
  );

  const awaitingQuotesCount = useMemo(
    () => db.quotes.filter((q) => q.status === 'Sent').length,
    [db.quotes],
  );

  const navItems: NavItem[] = [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/leads', label: 'Leads', icon: Users },
    { to: '/customers', label: 'Customers', icon: Building2 },
    { to: '/pipeline', label: 'Sales Pipeline', icon: Kanban },
    {
      to: '/quotes',
      label: 'Quotes',
      icon: FileSpreadsheet,
      badge: awaitingQuotesCount > 0 ? awaitingQuotesCount : undefined,
      badgeTone: 'lavender',
    },
    { to: '/orders', label: 'Orders', icon: ClipboardList },
    {
      to: '/inventory',
      label: 'Products & Inventory',
      icon: Boxes,
      badge: lowStockCount > 0 ? lowStockCount : undefined,
      badgeTone: 'amber',
    },
    {
      to: '/invoices',
      label: 'Invoices',
      icon: Receipt,
      badge: overdueInvoiceCount > 0 ? overdueInvoiceCount : undefined,
      badgeTone: 'rose',
    },
    { to: '/reports', label: 'Reports', icon: BarChart3 },
    { to: '/settings', label: 'Settings', icon: Settings },
  ];

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{
      id: string;
      kind: string;
      label: string;
      sub: string;
      route: string;
    }> = [];

    for (const lead of db.leads) {
      if (
        lead.name.toLowerCase().includes(q) ||
        lead.company.toLowerCase().includes(q)
      ) {
        results.push({
          id: `sr-${lead.id}`,
          kind: 'Lead',
          label: lead.company || lead.name,
          sub: `${lead.name} • ${lead.status}`,
          route: `/leads?leadId=${lead.id}`,
        });
      }
    }

    for (const cust of db.customers) {
      if (
        cust.name.toLowerCase().includes(q) ||
        cust.companyName.toLowerCase().includes(q) ||
        cust.accountCode.toLowerCase().includes(q)
      ) {
        results.push({
          id: `sr-${cust.id}`,
          kind: 'Customer',
          label: cust.companyName || cust.name,
          sub: `${cust.accountCode} • ${cust.name}`,
          route: `/customers/${cust.id}`,
        });
      }
    }

    for (const quote of db.quotes) {
      if (quote.quoteNumber.toLowerCase().includes(q)) {
        results.push({
          id: `sr-${quote.id}`,
          kind: 'Quote',
          label: quote.quoteNumber,
          sub: `Status: ${quote.status}`,
          route: `/quotes?quoteId=${quote.id}`,
        });
      }
    }

    for (const order of db.orders) {
      if (order.orderNumber.toLowerCase().includes(q)) {
        results.push({
          id: `sr-${order.id}`,
          kind: 'Order',
          label: order.orderNumber,
          sub: `${order.status} • ${order.deliveryStatus}`,
          route: `/orders?orderId=${order.id}`,
        });
      }
    }

    for (const prod of db.products) {
      if (
        prod.sku.toLowerCase().includes(q) ||
        prod.name.toLowerCase().includes(q)
      ) {
        results.push({
          id: `sr-${prod.id}`,
          kind: 'Product',
          label: `${prod.sku} — ${prod.name}`,
          sub: `Stock: ${prod.stockQuantity} ${prod.unit}`,
          route: `/inventory?productId=${prod.id}`,
        });
      }
    }

    for (const inv of db.invoices) {
      if (inv.invoiceNumber.toLowerCase().includes(q)) {
        results.push({
          id: `sr-${inv.id}`,
          kind: 'Invoice',
          label: inv.invoiceNumber,
          sub: `${inv.status} • Order ${inv.orderNumber}`,
          route: `/invoices?invoiceId=${inv.id}`,
        });
      }
    }

    return results.slice(0, 8);
  }, [db, searchQuery]);

  return (
    <div className="min-h-screen bg-[#eceef9] p-0 text-navy-900 sm:p-3 lg:p-5">
      {/* Spacious Rounded White Application Canvas */}
      <div className="mx-auto flex min-h-screen max-w-[1520px] overflow-x-clip bg-white sm:min-h-[calc(100vh-1.5rem)] sm:rounded-[28px] sm:border sm:border-[#e4e4f3] sm:shadow-[0_22px_55px_-26px_rgba(79,70,229,0.22)] lg:min-h-[calc(100vh-2.5rem)]">
        {/* Desktop Slim Lavender Navigation Rail */}
        <aside
          className={`relative hidden shrink-0 flex-col py-6 lg:flex ${
            railExpanded ? 'w-56' : 'w-[76px]'
          } transition-[width] duration-200`}
        >
          <div className="flex flex-1 flex-col justify-between rounded-r-[28px] bg-gradient-to-b from-[#6965ed] to-[#5d59e2] px-2.5 py-5 text-white shadow-[0_14px_30px_-14px_rgba(99,96,234,0.65)]">
            <nav
              className="flex flex-col gap-1.5"
              aria-label="Main navigation"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const dotColor =
                  item.badgeTone === 'rose'
                    ? 'bg-rose-400'
                    : item.badgeTone === 'amber'
                      ? 'bg-amber-300'
                      : 'bg-lavender-200';

                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    title={!railExpanded ? item.label : undefined}
                    className={({ isActive }) =>
                      `group relative flex items-center ${
                        railExpanded
                          ? 'justify-between px-3 py-2.5'
                          : 'justify-center px-2 py-2.5'
                      } rounded-xl text-sm font-medium transition ${
                        isActive
                          ? 'bg-white text-lavender-600 shadow-sm'
                          : 'text-white/85 hover:bg-white/15 hover:text-white'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon
                            className={`h-[18px] w-[18px] shrink-0 ${
                              isActive
                                ? 'text-lavender-600'
                                : 'text-white/90 group-hover:text-white'
                            }`}
                          />
                          <span
                            className={
                              railExpanded ? 'truncate text-[13px]' : 'sr-only'
                            }
                          >
                            {item.label}
                          </span>
                        </span>

                        {item.badge !== undefined &&
                          (railExpanded ? (
                            <span
                              className={`ml-2 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                                isActive
                                  ? 'bg-lavender-100 text-lavender-700'
                                  : 'bg-white/20 text-white'
                              }`}
                            >
                              {item.badge}
                            </span>
                          ) : (
                            <span
                              aria-hidden="true"
                              className={`absolute top-2 right-2 h-2 w-2 rounded-full ring-2 ${
                                isActive ? 'ring-white' : 'ring-[#6360ea]'
                              } ${dotColor}`}
                            />
                          ))}

                        {!railExpanded && (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute left-full z-40 ml-3 hidden items-center gap-1.5 rounded-xl bg-navy-900 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-white shadow-lg group-hover:flex group-focus-visible:flex"
                          >
                            {item.label}
                            {item.badge !== undefined && (
                              <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[10px] tabular-nums">
                                {item.badge}
                              </span>
                            )}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </nav>

            <button
              type="button"
              onClick={() => setRailExpanded((v) => !v)}
              aria-label={
                railExpanded ? 'Collapse navigation rail' : 'Expand navigation rail'
              }
              title={railExpanded ? 'Collapse labels' : 'Show navigation labels'}
              className={`mt-4 flex items-center ${
                railExpanded ? 'justify-between px-3' : 'justify-center'
              } rounded-xl py-2 text-xs font-medium text-white/80 transition hover:bg-white/15 hover:text-white`}
            >
              {railExpanded && <span>Compact rail</span>}
              {railExpanded ? (
                <PanelLeftClose className="h-4 w-4" />
              ) : (
                <PanelLeftOpen className="h-4 w-4" />
              )}
            </button>
          </div>
        </aside>

        {/* Mobile & Tablet Slide-over Navigation Drawer */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-50 flex bg-navy-900/40 backdrop-blur-[1px] lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            onClick={(e) => {
              if (e.target === e.currentTarget) setMobileMenuOpen(false);
            }}
          >
            <aside className="flex h-full w-72 flex-col bg-gradient-to-b from-[#6965ed] to-[#5d59e2] text-white shadow-2xl">
              <div className="flex h-16 items-center justify-between border-b border-white/15 px-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white text-xs font-bold text-lavender-600">
                    NW
                  </div>
                  <span className="text-sm font-semibold">
                    {db.settings.companyName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded-xl p-1.5 text-white/80 hover:bg-white/15 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav
                className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
                aria-label="Mobile main navigation"
              >
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.to === '/'}
                      onClick={() => setMobileMenuOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                          isActive
                            ? 'bg-white text-lavender-600 shadow-sm'
                            : 'text-white/90 hover:bg-white/15 hover:text-white'
                        }`
                      }
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{item.label}</span>
                      </span>
                      {item.badge !== undefined && (
                        <span className="rounded-full bg-lavender-100 px-2 py-0.5 text-[11px] font-semibold text-lavender-700 tabular-nums">
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </nav>
            </aside>
          </div>
        )}

        {/* Right Shell Area: Compact Top Bar + Content */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-[#f0eff9] bg-white/95 px-4 py-3.5 backdrop-blur-xs sm:rounded-tr-[28px] sm:px-7">
            {/* Left: Brand Identity & Quick Section Pills */}
            <div className="flex items-center gap-3 sm:gap-5">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#e7e6f5] bg-[#f8f8fe] text-navy-900 hover:bg-lavender-50 lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>

              <Link to="/" className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-lavender-600 text-xs font-bold text-white shadow-xs">
                  NW
                </div>
                <div className="hidden sm:block">
                  <p className="text-sm leading-tight font-semibold text-navy-900">
                    {db.settings.companyName}
                  </p>
                  <p className="text-[11px] text-[#7a7b94]">Wholesale ERP</p>
                </div>
              </Link>

              <div className="hidden items-center gap-1 border-l border-[#ececf7] pl-4 xl:flex">
                {[
                  { to: '/', label: 'Dashboard' },
                  { to: '/pipeline', label: 'Pipeline' },
                  { to: '/quotes', label: 'Quotes' },
                  { to: '/inventory', label: 'Inventory' },
                ].map((quick) => (
                  <NavLink
                    key={quick.to}
                    to={quick.to}
                    end={quick.to === '/'}
                    className={({ isActive }) =>
                      `rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                        isActive
                          ? 'bg-lavender-50 text-lavender-700 font-semibold'
                          : 'text-[#64657e] hover:bg-lavender-50/60 hover:text-navy-900'
                      }`
                    }
                  >
                    {quick.label}
                  </NavLink>
                ))}
              </div>
            </div>

            {/* Center: Search / Command Field */}
            <div
              className="relative order-3 w-full md:order-2 md:max-w-sm lg:max-w-md"
              ref={searchBoxRef}
            >
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#8b8ca6]" />
              <input
                type="search"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder="Search leads, customers, quotes, orders, SKUs..."
                aria-label="Global ERP search"
                className="w-full rounded-xl border border-[#e7e6f5] bg-[#f8f8fe] py-2 pr-3 pl-10 text-sm text-navy-900 placeholder:text-[#8e8fa8] focus:border-lavender-500 focus:bg-white focus:outline-hidden"
              />

              {searchFocused && searchQuery.trim().length > 0 && (
                <div className="absolute right-0 left-0 z-40 mt-1.5 overflow-hidden rounded-2xl border border-[#e6e5f5] bg-white shadow-xl">
                  {searchResults.length === 0 ? (
                    <p className="px-4 py-3 text-xs text-[#64657e]">
                      No matching records for &ldquo;{searchQuery}&rdquo;.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#f2f2fa]">
                      {searchResults.map((res) => (
                        <li key={res.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSearchFocused(false);
                              setSearchQuery('');
                              navigate(res.route);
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

            {/* Right: Role Switcher, Notifications, Settings & Primary Action */}
            <div className="order-2 flex shrink-0 items-center gap-2 md:order-3">
              <label className="hidden items-center gap-1.5 text-xs text-[#64657e] sm:flex">
                <select
                  aria-label="Active demo user or sales representative"
                  value={db.settings.currentUser}
                  onChange={(e) =>
                    updateSettings({
                      ...db.settings,
                      currentUser: e.target.value,
                    })
                  }
                  className="h-9 rounded-xl border border-[#e7e6f5] bg-[#f8f8fe] px-2.5 text-xs font-medium text-navy-900 focus:border-lavender-500 focus:outline-hidden"
                >
                  <option value="Sales Manager">Sales Manager</option>
                  {db.settings.reps.map((rep) => (
                    <option key={rep} value={rep}>
                      {rep}
                    </option>
                  ))}
                </select>
              </label>

              <NotificationCenter />

              <Link
                to="/settings"
                aria-label="Open settings"
                title="Settings & Automation"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#e7e6f5] bg-[#f8f8fe] text-[#4e4f68] transition hover:border-lavender-300 hover:bg-lavender-50 hover:text-navy-900"
              >
                <Settings className="h-4 w-4" />
              </Link>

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
                  <div className="absolute right-0 z-40 mt-2 w-52 overflow-hidden rounded-2xl border border-[#e6e5f5] bg-white p-1.5 shadow-xl">
                    {[
                      { label: 'Go to Leads', to: '/leads' },
                      { label: 'Create Wholesale Quote', to: '/quotes' },
                      { label: 'Review Sales Orders', to: '/orders' },
                      { label: 'Record Invoice Payment', to: '/invoices' },
                      { label: 'Export Reports (CSV)', to: '/reports' },
                    ].map((act) => (
                      <button
                        key={act.to}
                        type="button"
                        onClick={() => {
                          setQuickAddOpen(false);
                          navigate(act.to);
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

          <main className="flex-1 p-4 sm:p-6 lg:px-8 lg:py-6">{children}</main>
        </div>
      </div>

      <ToastContainer />
    </div>
  );
}
