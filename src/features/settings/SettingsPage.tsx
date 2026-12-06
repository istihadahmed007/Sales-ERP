import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Info,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Zap,
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { ConfirmDialog } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import type { AutomationRuleId, ErpSettings } from '../../types/erp';
import { useErp } from '../store/useErp';

const RULE_METADATA: Array<{
  id: AutomationRuleId;
  name: string;
  description: string;
}> = [
  {
    id: 'overdue_followup',
    name: 'Flag Overdue Follow-ups',
    description:
      'Flags open leads whose follow-up task or next follow-up date is in the past.',
  },
  {
    id: 'stalled_opportunity',
    name: 'Flag Stalled Opportunities',
    description:
      'Flags open opportunities with no recorded activity for N consecutive days.',
  },
  {
    id: 'rep_due_today',
    name: 'Notify Rep on Due-Today Follow-up',
    description:
      'Creates an in-app notification for the assigned rep when a follow-up task is due today.',
  },
  {
    id: 'quote_discount_threshold',
    name: 'Manager High-Discount Alert',
    description:
      'Alerts the sales manager when a Draft or Sent quote discount exceeds the threshold %.',
  },
  {
    id: 'low_stock',
    name: 'Low-Stock Product Reorder Alert',
    description:
      'Flags active SKUs whose available stock drops to or below their reorder level.',
  },
  {
    id: 'customer_reorder_reminder',
    name: 'Repeat Customer Reorder Reminder',
    description:
      'Reminds reps when a repeat customer has not placed an order within N days.',
  },
];

export function SettingsPage() {
  const { db, automationAlerts, updateSettings, resetDemoData, pushToast } =
    useErp();

  const [draftState, setDraftState] = useState<{
    baseSig: string;
    value: ErpSettings;
  } | null>(null);
  const [newRep, setNewRep] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const settingsSig = JSON.stringify(db.settings);
  const form =
    draftState && draftState.baseSig === settingsSig
      ? draftState.value
      : db.settings;

  const setForm = (updater: (prev: ErpSettings) => ErpSettings) => {
    setDraftState((prev) => {
      const current =
        prev && prev.baseSig === settingsSig ? prev.value : db.settings;
      return { baseSig: settingsSig, value: updater(current) };
    });
  };

  const handleAddRep = () => {
    const clean = newRep.trim();
    if (!clean) return;
    if (form.reps.some((r) => r.toLowerCase() === clean.toLowerCase())) {
      pushToast({
        type: 'error',
        title: 'Duplicate representative',
        description: `${clean} is already in the directory.`,
      });
      return;
    }
    setForm((prev) => ({ ...prev, reps: [...prev.reps, clean] }));
    setNewRep('');
  };

  const handleRemoveRep = (rep: string) => {
    if (form.reps.length <= 1) {
      pushToast({
        type: 'error',
        title: 'At least one rep required',
        description: 'Maintain at least one representative in the directory.',
      });
      return;
    }
    setForm((prev) => ({
      ...prev,
      reps: prev.reps.filter((r) => r !== rep),
      currentUser:
        prev.currentUser === rep ? 'Sales Manager' : prev.currentUser,
    }));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const safeTax = Math.min(100, Math.max(0, Number(form.defaultTaxRate) || 0));
    const safeStalled = Math.max(
      1,
      Math.floor(Number(form.automation.stalledOpportunityDays) || 7),
    );
    const safeDiscount = Math.min(
      100,
      Math.max(
        0,
        Number(form.automation.quoteDiscountThresholdPercent) || 15,
      ),
    );
    const safeReorder = Math.max(
      1,
      Math.floor(Number(form.automation.customerReorderReminderDays) || 30),
    );

    updateSettings({
      ...form,
      companyName: form.companyName.trim() || 'Northstar Wholesale Supply',
      defaultTaxRate: safeTax,
      automation: {
        ...form.automation,
        stalledOpportunityDays: safeStalled,
        quoteDiscountThresholdPercent: safeDiscount,
        customerReorderReminderDays: safeReorder,
      },
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & Automation Rules"
        description="Configure company defaults, sales reps, automation thresholds, and sample demo data."
        actions={
          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100"
          >
            <RotateCcw className="h-4 w-4" />
            Restore Sample Data
          </button>
        }
      />

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Company & Defaults */}
          <section className="rounded-2xl border border-[#e8e7f5] bg-white p-5 shadow-2xs lg:col-span-6">
            <h2 className="text-base font-semibold text-navy-900">
              Company &amp; Tax Defaults
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Used as defaults across quotes, invoices, and workspace headers.
            </p>

            <div className="mt-4 space-y-3.5">
              <div>
                <label
                  className="mb-1 block text-xs font-medium text-slate-700"
                  htmlFor="set-company"
                >
                  Business Name
                </label>
                <input
                  id="set-company"
                  type="text"
                  value={form.companyName}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, companyName: e.target.value }))
                  }
                  className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label
                  className="mb-1 block text-xs font-medium text-slate-700"
                  htmlFor="set-addr"
                >
                  Warehouse / Office Address
                </label>
                <input
                  id="set-addr"
                  type="text"
                  value={form.companyAddress}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, companyAddress: e.target.value }))
                  }
                  className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    className="mb-1 block text-xs font-medium text-slate-700"
                    htmlFor="set-phone"
                  >
                    Phone
                  </label>
                  <input
                    id="set-phone"
                    type="text"
                    value={form.companyPhone}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, companyPhone: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label
                    className="mb-1 block text-xs font-medium text-slate-700"
                    htmlFor="set-email"
                  >
                    Sales Email
                  </label>
                  <input
                    id="set-email"
                    type="email"
                    value={form.companyEmail}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, companyEmail: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label
                    className="mb-1 block text-xs font-medium text-slate-700"
                    htmlFor="set-tax"
                  >
                    Default Tax Rate (%)
                  </label>
                  <input
                    id="set-tax"
                    type="number"
                    min="0"
                    max="100"
                    step="0.05"
                    value={form.defaultTaxRate}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        defaultTaxRate: Number(e.target.value),
                      }))
                    }
                    className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums focus:border-lavender-500 focus:outline-hidden"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Sales Representatives */}
          <section className="rounded-2xl border border-[#e8e7f5] bg-white p-5 shadow-2xs lg:col-span-6">
            <h2 className="text-base font-semibold text-navy-900">
              Sales Representatives
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Manage team members available for lead, customer, quote, and task
              assignment.
            </p>

            <div className="mt-4 flex gap-2">
              <input
                type="text"
                value={newRep}
                onChange={(e) => setNewRep(e.target.value)}
                placeholder="Add representative full name..."
                aria-label="New sales representative name"
                className="flex-1 rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              />
              <button
                type="button"
                onClick={handleAddRep}
                className="inline-flex items-center gap-1 rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-[#fafafe]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Rep
              </button>
            </div>

            <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-[#e8e7f5]">
              {form.reps.map((rep) => (
                <li
                  key={rep}
                  className="flex items-center justify-between px-3.5 py-2 text-sm"
                >
                  <span className="font-medium text-slate-800">{rep}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveRep(rep)}
                    aria-label={`Remove ${rep}`}
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>

        {/* Automation Rules Configuration */}
        <section className="rounded-2xl border border-[#e8e7f5] bg-white p-5 shadow-2xs">
          <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-lavender-700" />
                <h2 className="text-base font-semibold text-navy-900">
                  In-App Sales Automation Rules
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Adjust rule toggles and thresholds, then save to immediately
                re-evaluate workspace alerts.
              </p>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white shadow-2xs hover:bg-lavender-700"
            >
              <Save className="h-4 w-4" />
              Save Settings
            </button>
          </div>

          <div className="mt-4 flex items-center gap-2 rounded-lg border border-[#e8e7f5] bg-[#fafafe] px-3.5 py-2.5 text-xs text-slate-600">
            <Info className="h-4 w-4 shrink-0 text-lavender-700" />
            <span>
              <strong>MVP Notification Scope:</strong> Automation notifications
              appear in the top Alerts bell and module badges. External email,
              SMS, and WhatsApp dispatchers are not connected.
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Rule 1 */}
            <div className="rounded-xl border border-[#e8e7f5] p-4">
              <label className="flex cursor-pointer items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-navy-900">
                    1. Flag Overdue Follow-ups
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Highlight leads whose follow-up task or date is past due.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={form.automation.enableOverdueFollowUpAlert}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      automation: {
                        ...p.automation,
                        enableOverdueFollowUpAlert: e.target.checked,
                      },
                    }))
                  }
                  className="mt-1 h-4 w-4 rounded border-[#deddf0] text-lavender-700"
                />
              </label>
            </div>

            {/* Rule 2 */}
            <div className="rounded-xl border border-[#e8e7f5] p-4">
              <label className="flex cursor-pointer items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-navy-900">
                    2. Flag Stalled Opportunities
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Flag open leads with no logged activity for N days.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={form.automation.enableStalledOpportunityAlert}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      automation: {
                        ...p.automation,
                        enableStalledOpportunityAlert: e.target.checked,
                      },
                    }))
                  }
                  className="mt-1 h-4 w-4 rounded border-[#deddf0] text-lavender-700"
                />
              </label>
              <div className="mt-3 flex items-center gap-2 text-xs">
                <label htmlFor="stalled-days" className="text-slate-600">
                  Inactivity threshold (days):
                </label>
                <input
                  id="stalled-days"
                  type="number"
                  min="1"
                  max="180"
                  value={form.automation.stalledOpportunityDays}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      automation: {
                        ...p.automation,
                        stalledOpportunityDays: Number(e.target.value),
                      },
                    }))
                  }
                  className="w-20 rounded-lg border border-[#deddf0] px-2.5 py-1 text-right text-xs tabular-nums"
                />
              </div>
            </div>

            {/* Rule 3 */}
            <div className="rounded-xl border border-[#e8e7f5] p-4">
              <label className="flex cursor-pointer items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-navy-900">
                    3. Notify Assigned Rep When Follow-up Is Due
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Sends in-app notification for follow-up tasks due today.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={form.automation.enableRepDueTodayNotify}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      automation: {
                        ...p.automation,
                        enableRepDueTodayNotify: e.target.checked,
                      },
                    }))
                  }
                  className="mt-1 h-4 w-4 rounded border-[#deddf0] text-lavender-700"
                />
              </label>
            </div>

            {/* Rule 4 */}
            <div className="rounded-xl border border-[#e8e7f5] p-4">
              <label className="flex cursor-pointer items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-navy-900">
                    4. Manager Quote Discount Alert
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Alerts manager when an open quote discount exceeds limit.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={form.automation.enableHighDiscountManagerAlert}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      automation: {
                        ...p.automation,
                        enableHighDiscountManagerAlert: e.target.checked,
                      },
                    }))
                  }
                  className="mt-1 h-4 w-4 rounded border-[#deddf0] text-lavender-700"
                />
              </label>
              <div className="mt-3 flex items-center gap-2 text-xs">
                <label htmlFor="discount-thresh" className="text-slate-600">
                  Max discount before alert (%):
                </label>
                <input
                  id="discount-thresh"
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  value={form.automation.quoteDiscountThresholdPercent}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      automation: {
                        ...p.automation,
                        quoteDiscountThresholdPercent: Number(e.target.value),
                      },
                    }))
                  }
                  className="w-20 rounded-lg border border-[#deddf0] px-2.5 py-1 text-right text-xs tabular-nums"
                />
              </div>
            </div>

            {/* Rule 5 */}
            <div className="rounded-xl border border-[#e8e7f5] p-4">
              <label className="flex cursor-pointer items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-navy-900">
                    5. Flag Products at or Below Reorder Level
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Flags SKUs needing replenishment in Inventory &amp; Dashboard.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={form.automation.enableLowStockAlert}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      automation: {
                        ...p.automation,
                        enableLowStockAlert: e.target.checked,
                      },
                    }))
                  }
                  className="mt-1 h-4 w-4 rounded border-[#deddf0] text-lavender-700"
                />
              </label>
            </div>

            {/* Rule 6 */}
            <div className="rounded-xl border border-[#e8e7f5] p-4">
              <label className="flex cursor-pointer items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-navy-900">
                    6. Repeat Customer Reorder Reminder
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Flags repeat buyers (2+ orders) inactive for N days.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={form.automation.enableCustomerReorderReminder}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      automation: {
                        ...p.automation,
                        enableCustomerReorderReminder: e.target.checked,
                      },
                    }))
                  }
                  className="mt-1 h-4 w-4 rounded border-[#deddf0] text-lavender-700"
                />
              </label>
              <div className="mt-3 flex items-center gap-2 text-xs">
                <label htmlFor="reorder-days" className="text-slate-600">
                  Reorder inactivity window (days):
                </label>
                <input
                  id="reorder-days"
                  type="number"
                  min="1"
                  max="365"
                  value={form.automation.customerReorderReminderDays}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      automation: {
                        ...p.automation,
                        customerReorderReminderDays: Number(e.target.value),
                      },
                    }))
                  }
                  className="w-20 rounded-lg border border-[#deddf0] px-2.5 py-1 text-right text-xs tabular-nums"
                />
              </div>
            </div>
          </div>
        </section>
      </form>

      {/* Live Rule Diagnostics */}
      <section className="rounded-2xl border border-[#e8e7f5] bg-white p-5 shadow-2xs">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-slate-600" />
            <h2 className="text-base font-semibold text-navy-900">
              Live Automation Rule Diagnostics ({automationAlerts.length} active
              triggers)
            </h2>
          </div>
        </div>

        <div className="divide-y divide-slate-100 rounded-xl border border-[#e8e7f5]">
          {RULE_METADATA.map((rule) => {
            const matches = automationAlerts.filter(
              (a) => a.ruleId === rule.id,
            );
            return (
              <div key={rule.id} className="p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-navy-900">
                      {rule.name}
                    </p>
                    <p className="text-xs text-slate-500">{rule.description}</p>
                  </div>
                  <Badge tone={matches.length > 0 ? 'amber' : 'emerald'}>
                    {matches.length} triggered
                  </Badge>
                </div>

                {matches.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {matches.map((m) => (
                      <Link
                        key={m.id}
                        to={m.route}
                        className="rounded-lg border border-[#e8e7f5] bg-[#fafafe] px-2.5 py-1 text-xs text-slate-700 hover:border-lavender-400 hover:bg-lavender-50 hover:text-lavender-800"
                      >
                        {m.title}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <ConfirmDialog
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        onConfirm={resetDemoData}
        title="Restore sample wholesale data?"
        description="This will erase all locally saved edits and restore the original sample customers, leads, quotes, orders, inventory, and invoices."
        confirmLabel="Restore Sample Data"
        tone="danger"
      />
    </div>
  );
}
