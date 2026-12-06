import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Clock,
  Info,
  PackageX,
  Percent,
  RefreshCw,
  UserCheck,
} from 'lucide-react';
import type { AutomationAlert, AutomationRuleId } from '../../types/erp';
import { useErp } from '../store/useErp';

const RULE_ICONS: Record<AutomationRuleId, typeof Bell> = {
  overdue_followup: Clock,
  stalled_opportunity: AlertTriangle,
  rep_due_today: UserCheck,
  quote_discount_threshold: Percent,
  low_stock: PackageX,
  customer_reorder_reminder: RefreshCw,
};

export function NotificationCenter() {
  const { automationAlerts, db } = useErp();
  const [open, setOpen] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | 'mine'>('all');
  const containerRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  const currentUser = db.settings.currentUser;
  const visibleAlerts: AutomationAlert[] =
    filterMode === 'mine' && currentUser !== 'Sales Manager'
      ? automationAlerts.filter((a) => a.targetRep === currentUser)
      : automationAlerts;

  const criticalCount = automationAlerts.filter(
    (a) => a.severity === 'critical',
  ).length;

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Automation notifications (${automationAlerts.length} active)`}
        aria-expanded={open}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#e7e6f5] bg-[#f8f8fe] text-[#4e4f68] transition hover:border-lavender-300 hover:bg-lavender-50 hover:text-navy-900"
      >
        <Bell className="h-4 w-4" />
        {automationAlerts.length > 0 && (
          <span
            className={`absolute -top-1 -right-1 inline-flex min-w-4.5 items-center justify-center rounded-full px-1 py-0.5 text-[10px] leading-none font-semibold tabular-nums ${
              criticalCount > 0
                ? 'bg-rose-600 text-white'
                : 'bg-lavender-600 text-white'
            }`}
          >
            {automationAlerts.length}
          </span>
        )}
      </button>

      {open && (
        <div
          className="absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-2xl border border-[#e6e5f5] bg-white shadow-xl sm:w-96"
          role="dialog"
          aria-label="In-app automation alerts"
        >
          <div className="border-b border-[#ececf7] bg-lavender-50/70 px-4 py-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-navy-900">
                  Automation Alerts
                </h3>
                <p className="text-xs text-[#64657e]">
                  In-app notifications only • live rule evaluation
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  navigate('/settings');
                }}
                className="text-xs font-semibold text-lavender-600 hover:underline"
              >
                Configure
              </button>
            </div>

            {currentUser !== 'Sales Manager' && (
              <div className="mt-2.5 flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                    filterMode === 'all'
                      ? 'bg-navy-900 text-white'
                      : 'bg-white text-[#52536b] ring-1 ring-[#e2e1f3]'
                  }`}
                >
                  All ({automationAlerts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('mine')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                    filterMode === 'mine'
                      ? 'bg-navy-900 text-white'
                      : 'bg-white text-[#52536b] ring-1 ring-[#e2e1f3]'
                  }`}
                >
                  For {currentUser}
                </button>
              </div>
            )}
          </div>

          <div className="max-h-96 divide-y divide-[#f1f1f9] overflow-y-auto">
            {visibleAlerts.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Info className="mx-auto mb-2 h-5 w-5 text-[#8a8ba6]" />
                <p className="text-sm font-medium text-navy-900">
                  No active automation alerts
                </p>
                <p className="mt-0.5 text-xs text-[#64657e]">
                  All monitored thresholds are clear.
                </p>
              </div>
            ) : (
              visibleAlerts.map((alert) => {
                const Icon = RULE_ICONS[alert.ruleId] ?? Bell;
                const badgeColor =
                  alert.severity === 'critical'
                    ? 'bg-rose-50 text-rose-600'
                    : alert.severity === 'warning'
                      ? 'bg-amber-50 text-amber-700'
                      : 'bg-lavender-100 text-lavender-700';

                return (
                  <button
                    key={alert.id}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      navigate(alert.route);
                    }}
                    className="flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-lavender-50/60"
                  >
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${badgeColor}`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-semibold text-navy-900">
                          {alert.title}
                        </p>
                        <span className="shrink-0 rounded-md bg-lavender-50 px-1.5 py-0.5 text-[10px] font-medium uppercase text-lavender-700">
                          {alert.audience}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs leading-snug text-[#64657e]">
                        {alert.description}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
