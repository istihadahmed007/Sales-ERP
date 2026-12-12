'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  PAYMENT_TERMS,
  SYSTEM_ROLES,
  type AutomationConfig,
  type PaymentTerms,
  type SystemRoleName,
} from '@salesflow/shared-types';
import {
  Bot,
  Building2,
  Mail,
  Play,
  PlugZap,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { RoleBadge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/PageHeader';
import { useErp } from '@/features/store/useErp';
import { formatDateTime } from '@/utils/date';
import { IntegrationsPanel } from './IntegrationsPanel';

type SettingsTab = 'general' | 'team' | 'automation' | 'integrations';

const COMMON_CURRENCIES = [
  'USD',
  'EUR',
  'GBP',
  'BDT',
  'CAD',
  'AUD',
  'SGD',
  'AED',
  'INR',
  'JPY',
];

const COMMON_TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Dhaka',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

export function SettingsPage() {
  const {
    db,
    timezone,
    updateCompanySettings,
    updateAutomationConfig,
    runAutomationNow,
    inviteTeamMember,
    updateTeamMemberRole,
    removeTeamMember,
    pushToast,
  } = useErp();

  const searchParams = useSearchParams();
  const [tab, setTab] = useState<SettingsTab>('general');

  useEffect(() => {
    const t = searchParams.get('tab');
    if (
      t === 'general' ||
      t === 'team' ||
      t === 'automation' ||
      t === 'integrations'
    ) {
      setTab(t);
    }
    const oauthSuccess =
      searchParams.get('connected') ?? searchParams.get('oauthSuccess');
    const oauthError = searchParams.get('oauthError');
    if (oauthSuccess) {
      pushToast({
        type: 'success',
        title: 'Google Integration Connected',
        description: `${oauthSuccess.replace('_', ' ')} connected and verified.`,
      });
    } else if (oauthError) {
      pushToast({
        type: 'error',
        title: 'Google OAuth failed',
        description: oauthError,
      });
    }
  }, [searchParams, pushToast]);

  // Company profile form
  const [companyName, setCompanyName] = useState(db.settings.companyName);
  const [legalName, setLegalName] = useState(db.settings.legalName);
  const [taxId, setTaxId] = useState(db.settings.taxId);
  const [companyAddress, setCompanyAddress] = useState(
    db.settings.companyAddress,
  );
  const [companyPhone, setCompanyPhone] = useState(db.settings.companyPhone);
  const [companyEmail, setCompanyEmail] = useState(db.settings.companyEmail);
  const [currencyCode, setCurrencyCode] = useState(db.settings.currency);
  const [tzValue, setTzValue] = useState(db.settings.timezone);
  const [defaultTaxRate, setDefaultTaxRate] = useState(
    db.settings.defaultTaxRate,
  );
  const [defaultTerms, setDefaultTerms] = useState<PaymentTerms>(
    db.settings.defaultPaymentTerms,
  );
  const [savingGeneral, setSavingGeneral] = useState(false);

  useEffect(() => {
    setCompanyName(db.settings.companyName);
    setLegalName(db.settings.legalName);
    setTaxId(db.settings.taxId);
    setCompanyAddress(db.settings.companyAddress);
    setCompanyPhone(db.settings.companyPhone);
    setCompanyEmail(db.settings.companyEmail);
    setCurrencyCode(db.settings.currency);
    setTzValue(db.settings.timezone);
    setDefaultTaxRate(db.settings.defaultTaxRate);
    setDefaultTerms(db.settings.defaultPaymentTerms);
  }, [db.settings]);

  // Team invite form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<SystemRoleName>('Sales');
  const [inviting, setInviting] = useState(false);

  // Automation form
  const [autoDraft, setAutoDraft] = useState<AutomationConfig>(
    db.settings.automation,
  );
  const [consentChecked, setConsentChecked] = useState(
    db.settings.automation.autoSendCustomerEmailsApproved,
  );
  const [savingAuto, setSavingAuto] = useState(false);
  const [runningAuto, setRunningAuto] = useState(false);

  useEffect(() => {
    setAutoDraft(db.settings.automation);
    setConsentChecked(db.settings.automation.autoSendCustomerEmailsApproved);
  }, [db.settings.automation]);

  const isAdminOrOwner =
    db.settings.currentUserRole === 'Owner' ||
    db.settings.currentUserRole === 'Admin';

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGeneral(true);
    try {
      await updateCompanySettings({
        companyName: companyName.trim(),
        legalName: legalName.trim(),
        taxId: taxId.trim(),
        companyAddress: companyAddress.trim(),
        companyPhone: companyPhone.trim(),
        companyEmail: companyEmail.trim(),
        currency: currencyCode,
        timezone: tzValue,
        defaultTaxRate,
        defaultPaymentTerms: defaultTerms,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Could not save company settings',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingGeneral(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setInviting(true);
    try {
      await inviteTeamMember({
        email: inviteEmail.trim(),
        fullName: inviteName.trim() || undefined,
        roleName: inviteRole,
      });
      setInviteEmail('');
      setInviteName('');
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Invitation failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setInviting(false);
    }
  };

  const handleSaveAutomation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAuto(true);
    try {
      const {
        approvedAt: _ignoredApprovedAt,
        lastEvaluatedAt: _ignoredLastEval,
        ...editableDraft
      } = autoDraft;
      await updateAutomationConfig({
        ...editableDraft,
        autoSendCustomerEmailsApproved: consentChecked,
        confirmAutoEmailConsent: consentChecked,
        ...(consentChecked
          ? {}
          : {
              newLeadAutoEmail: false,
              followUpAutoEmail: false,
              quoteFollowUpAutoEmail: false,
              reorderAutoEmail: false,
              invoiceOverdueAutoEmail: false,
              paymentConfirmationAutoEmail: false,
            }),
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Automation update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingAuto(false);
    }
  };

  const handleRunAutoNow = async () => {
    setRunningAuto(true);
    try {
      await runAutomationNow();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Automation evaluation failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRunningAuto(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Settings"
        description="Configure your organization profile, currency & timezone, team roles, server-side automation rules, and live integrations."
        actions={
          <Link
            href="/emails"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3.5 py-2 text-sm font-medium text-navy-900 hover:bg-lavender-50"
          >
            <Mail className="h-4 w-4 text-lavender-600" />
            Manage Email Templates
          </Link>
        }
      />

      {/* Tabs */}
      <div className="mb-5 flex flex-wrap gap-2 border-b border-[#ececf7]">
        {[
          { key: 'general', label: 'Company & Locale', icon: Building2 },
          { key: 'team', label: 'Team & Roles', icon: Users },
          { key: 'automation', label: 'Automation Rules', icon: Bot },
          { key: 'integrations', label: 'Integrations', icon: PlugZap },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key as SettingsTab)}
              className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
                active
                  ? 'border-lavender-600 text-lavender-700'
                  : 'border-transparent text-[#64657e] hover:text-navy-900'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'general' && (
        <form
          onSubmit={handleSaveGeneral}
          className="space-y-5 rounded-2xl border border-[#e6e5f5] bg-white p-6"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Company Name *
              </label>
              <input
                type="text"
                required
                disabled={!isAdminOrOwner}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 disabled:bg-[#f4f4fa]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Legal Entity Name
              </label>
              <input
                type="text"
                disabled={!isAdminOrOwner}
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 disabled:bg-[#f4f4fa]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Tax / VAT / BIN Registration ID
              </label>
              <input
                type="text"
                disabled={!isAdminOrOwner}
                value={taxId}
                onChange={(e) => setTaxId(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 disabled:bg-[#f4f4fa]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Business Email
              </label>
              <input
                type="email"
                disabled={!isAdminOrOwner}
                value={companyEmail}
                onChange={(e) => setCompanyEmail(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 disabled:bg-[#f4f4fa]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Business Phone
              </label>
              <input
                type="text"
                disabled={!isAdminOrOwner}
                value={companyPhone}
                onChange={(e) => setCompanyPhone(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 disabled:bg-[#f4f4fa]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Business Address
              </label>
              <input
                type="text"
                disabled={!isAdminOrOwner}
                value={companyAddress}
                onChange={(e) => setCompanyAddress(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 disabled:bg-[#f4f4fa]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Currency (ISO 4217)
              </label>
              <select
                disabled={!isAdminOrOwner}
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-sm text-navy-900 disabled:bg-[#f4f4fa]"
              >
                {Array.from(
                  new Set([...COMMON_CURRENCIES, currencyCode].filter(Boolean)),
                ).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Timezone (IANA)
              </label>
              <select
                disabled={!isAdminOrOwner}
                value={tzValue}
                onChange={(e) => setTzValue(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-sm text-navy-900 disabled:bg-[#f4f4fa]"
              >
                {Array.from(
                  new Set([...COMMON_TIMEZONES, tzValue].filter(Boolean)),
                ).map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Default Tax Rate (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.01"
                disabled={!isAdminOrOwner}
                value={defaultTaxRate}
                onChange={(e) =>
                  setDefaultTaxRate(Number.parseFloat(e.target.value) || 0)
                }
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm tabular-nums text-navy-900 disabled:bg-[#f4f4fa]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Default Payment Terms
              </label>
              <select
                disabled={!isAdminOrOwner}
                value={defaultTerms}
                onChange={(e) =>
                  setDefaultTerms(e.target.value as PaymentTerms)
                }
                className="w-full rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-sm text-navy-900 disabled:bg-[#f4f4fa]"
              >
                {PAYMENT_TERMS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isAdminOrOwner && (
            <div className="flex justify-end border-t border-[#f0f0f8] pt-4">
              <button
                type="submit"
                disabled={savingGeneral}
                className="rounded-xl bg-lavender-600 px-4 py-2 text-sm font-semibold text-white hover:bg-lavender-700 disabled:opacity-60"
              >
                {savingGeneral ? 'Saving…' : 'Save Company Settings'}
              </button>
            </div>
          )}
        </form>
      )}

      {tab === 'team' && (
        <div className="space-y-5">
          {isAdminOrOwner && (
            <form
              onSubmit={handleInvite}
              className="rounded-2xl border border-[#e6e5f5] bg-white p-5"
            >
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy-900">
                <UserPlus className="h-4 w-4 text-lavender-600" />
                Invite Team Member
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="colleague@company.com"
                  className="rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900"
                />
                <input
                  type="text"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="Full Name (optional)"
                  className="rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900"
                />
                <select
                  value={inviteRole}
                  onChange={(e) =>
                    setInviteRole(e.target.value as SystemRoleName)
                  }
                  className="rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-sm text-navy-900"
                >
                  {SYSTEM_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={inviting}
                  className="rounded-xl bg-lavender-600 px-4 py-2 text-sm font-semibold text-white hover:bg-lavender-700 disabled:opacity-60"
                >
                  {inviting ? 'Adding…' : 'Add / Invite Member'}
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-2xl border border-[#e6e5f5] bg-white">
            <table className="w-full min-w-[540px] text-left text-sm">
              <thead className="border-b border-[#ececf7] bg-[#f8f8fd] text-xs font-semibold uppercase tracking-wide text-[#64657e]">
                <tr>
                  <th className="px-4 py-3">Member</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ececf7]">
                {db.settings.teamMembers.map((member) => (
                  <tr key={member.membershipId} className="bg-white">
                    <td className="px-4 py-3">
                      <p className="font-medium text-navy-900">
                        {member.fullName}
                      </p>
                      <p className="text-xs text-[#64657e]">{member.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      {isAdminOrOwner ? (
                        <select
                          value={member.roleName}
                          onChange={(e) => {
                            const nextRole = e.target.value as SystemRoleName;
                            void updateTeamMemberRole(
                              member.membershipId,
                              nextRole,
                            ).catch((err) => {
                              pushToast({
                                type: 'error',
                                title: 'Role update failed',
                                description:
                                  err instanceof Error ? err.message : undefined,
                              });
                            });
                          }}
                          className="rounded-lg border border-[#dfdef0] bg-white px-2.5 py-1 text-xs font-medium text-navy-900"
                        >
                          {SYSTEM_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <RoleBadge role={member.roleName} />
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-[#52536b]">
                      {member.status}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {isAdminOrOwner && (
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              typeof window !== 'undefined' &&
                              !window.confirm(
                                `Remove ${member.fullName} (${member.email}) from this workspace?`,
                              )
                            ) {
                              return;
                            }
                            void removeTeamMember(member.membershipId).catch(
                              (err) => {
                                pushToast({
                                  type: 'error',
                                  title: 'Could not remove team member',
                                  description:
                                    err instanceof Error
                                      ? err.message
                                      : undefined,
                                });
                              },
                            );
                          }}
                          aria-label={`Remove ${member.fullName}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'automation' && (
        <div className="space-y-5">
          <form
            onSubmit={handleSaveAutomation}
            className="space-y-5 rounded-2xl border border-[#e6e5f5] bg-white p-6"
          >
            {/* Explicit Customer Email Consent Box */}
            <div className="rounded-2xl border border-lavender-200 bg-lavender-50/70 p-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-lavender-700" />
                <div className="flex-1">
                  <h3 className="text-sm font-semibold text-navy-900">
                    Explicit Approval for Automated Customer Emails
                  </h3>
                  <p className="mt-1 text-xs text-[#52536b]">
                    Server-side automation will NEVER email external contacts or
                    customers unless explicit company approval is granted below,
                    the contact has marketing/communication opt-in, and has not
                    unsubscribed.
                  </p>
                  <label className="mt-3 flex items-center gap-2 text-xs font-semibold text-navy-900">
                    <input
                      type="checkbox"
                      disabled={!isAdminOrOwner}
                      checked={consentChecked}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setConsentChecked(checked);
                        if (!checked) {
                          setAutoDraft((prev) => ({
                            ...prev,
                            newLeadAutoEmail: false,
                            followUpAutoEmail: false,
                            quoteFollowUpAutoEmail: false,
                            reorderAutoEmail: false,
                            invoiceOverdueAutoEmail: false,
                            paymentConfirmationAutoEmail: false,
                          }));
                        }
                      }}
                      className="rounded border-[#dfdef0] text-lavender-600"
                    />
                    I explicitly authorize automated workflow emails for opted-in
                    contacts
                  </label>
                  {db.settings.automation.approvedAt && (
                    <p className="mt-1 text-[11px] text-[#64657e]">
                      Approved at:{' '}
                      {formatDateTime(
                        db.settings.automation.approvedAt,
                        timezone,
                      )}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <RuleToggle
                label="New lead notifications"
                checked={autoDraft.enableNewLeadNotification}
                onChange={(v) =>
                  setAutoDraft({ ...autoDraft, enableNewLeadNotification: v })
                }
                disabled={!isAdminOrOwner}
              />
              <RuleToggle
                label="Send welcome email automatically to opted-in new leads"
                checked={autoDraft.newLeadAutoEmail}
                onChange={(v) =>
                  setAutoDraft({ ...autoDraft, newLeadAutoEmail: v })
                }
                disabled={!isAdminOrOwner || !consentChecked}
              />

              <RuleToggle
                label="Follow-up due today & overdue alerts"
                checked={autoDraft.enableOverdueFollowUpAlert}
                onChange={(v) =>
                  setAutoDraft({
                    ...autoDraft,
                    enableOverdueFollowUpAlert: v,
                    enableRepDueTodayNotify: v,
                  })
                }
                disabled={!isAdminOrOwner}
              />
              <RuleToggle
                label="Send automated follow-up email when due"
                checked={autoDraft.followUpAutoEmail}
                onChange={(v) =>
                  setAutoDraft({ ...autoDraft, followUpAutoEmail: v })
                }
                disabled={!isAdminOrOwner || !consentChecked}
              />

              <div className="flex items-center justify-between rounded-xl border border-[#ececf7] px-3.5 py-2.5 text-sm">
                <label className="flex items-center gap-2 text-navy-900">
                  <input
                    type="checkbox"
                    disabled={!isAdminOrOwner}
                    checked={autoDraft.enableStalledOpportunityAlert}
                    onChange={(e) =>
                      setAutoDraft({
                        ...autoDraft,
                        enableStalledOpportunityAlert: e.target.checked,
                      })
                    }
                    className="rounded border-[#dfdef0] text-lavender-600"
                  />
                  Inactive lead detection (days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  disabled={!isAdminOrOwner}
                  value={autoDraft.stalledOpportunityDays}
                  onChange={(e) =>
                    setAutoDraft({
                      ...autoDraft,
                      stalledOpportunityDays:
                        Number.parseInt(e.target.value, 10) || 7,
                    })
                  }
                  className="w-16 rounded-lg border border-[#dfdef0] px-2 py-1 text-right text-xs tabular-nums"
                />
              </div>

              <div className="flex items-center justify-between rounded-xl border border-[#ececf7] px-3.5 py-2.5 text-sm">
                <label className="flex items-center gap-2 text-navy-900">
                  <input
                    type="checkbox"
                    disabled={!isAdminOrOwner}
                    checked={autoDraft.enableQuoteFollowUpAlert}
                    onChange={(e) =>
                      setAutoDraft({
                        ...autoDraft,
                        enableQuoteFollowUpAlert: e.target.checked,
                      })
                    }
                    className="rounded border-[#dfdef0] text-lavender-600"
                  />
                  Quote follow-up reminder (days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  disabled={!isAdminOrOwner}
                  value={autoDraft.quoteFollowUpDays}
                  onChange={(e) =>
                    setAutoDraft({
                      ...autoDraft,
                      quoteFollowUpDays:
                        Number.parseInt(e.target.value, 10) || 3,
                    })
                  }
                  className="w-16 rounded-lg border border-[#dfdef0] px-2 py-1 text-right text-xs tabular-nums"
                />
              </div>

              <RuleToggle
                label="Low-stock alerts when at or below reorder level"
                checked={autoDraft.enableLowStockAlert}
                onChange={(v) =>
                  setAutoDraft({ ...autoDraft, enableLowStockAlert: v })
                }
                disabled={!isAdminOrOwner}
              />

              <div className="flex items-center justify-between rounded-xl border border-[#ececf7] px-3.5 py-2.5 text-sm">
                <label className="flex items-center gap-2 text-navy-900">
                  <input
                    type="checkbox"
                    disabled={!isAdminOrOwner}
                    checked={autoDraft.enableCustomerReorderReminder}
                    onChange={(e) =>
                      setAutoDraft({
                        ...autoDraft,
                        enableCustomerReorderReminder: e.target.checked,
                      })
                    }
                    className="rounded border-[#dfdef0] text-lavender-600"
                  />
                  Customer reorder cadence (days)
                </label>
                <input
                  type="number"
                  min={7}
                  max={365}
                  disabled={!isAdminOrOwner}
                  value={autoDraft.customerReorderReminderDays}
                  onChange={(e) =>
                    setAutoDraft({
                      ...autoDraft,
                      customerReorderReminderDays:
                        Number.parseInt(e.target.value, 10) || 30,
                    })
                  }
                  className="w-16 rounded-lg border border-[#dfdef0] px-2 py-1 text-right text-xs tabular-nums"
                />
              </div>

              <div className="flex items-center justify-between rounded-xl border border-[#ececf7] px-3.5 py-2.5 text-sm">
                <label className="flex items-center gap-2 text-navy-900">
                  <input
                    type="checkbox"
                    disabled={!isAdminOrOwner}
                    checked={autoDraft.enableInvoiceDueReminder}
                    onChange={(e) =>
                      setAutoDraft({
                        ...autoDraft,
                        enableInvoiceDueReminder: e.target.checked,
                      })
                    }
                    className="rounded border-[#dfdef0] text-lavender-600"
                  />
                  Invoice due soon notice (days before)
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  disabled={!isAdminOrOwner}
                  value={autoDraft.invoiceDueSoonDays}
                  onChange={(e) =>
                    setAutoDraft({
                      ...autoDraft,
                      invoiceDueSoonDays:
                        Number.parseInt(e.target.value, 10) || 3,
                    })
                  }
                  className="w-16 rounded-lg border border-[#dfdef0] px-2 py-1 text-right text-xs tabular-nums"
                />
              </div>

              <RuleToggle
                label="Overdue invoice alerts & auto-reminder"
                checked={autoDraft.enableOverdueInvoiceNotification}
                onChange={(v) =>
                  setAutoDraft({
                    ...autoDraft,
                    enableOverdueInvoiceNotification: v,
                  })
                }
                disabled={!isAdminOrOwner}
              />

              <RuleToggle
                label="Auto-email overdue invoice reminders (with consent)"
                checked={autoDraft.invoiceOverdueAutoEmail}
                onChange={(v) =>
                  setAutoDraft({ ...autoDraft, invoiceOverdueAutoEmail: v })
                }
                disabled={!isAdminOrOwner || !consentChecked}
              />

              <RuleToggle
                label="Auto-email quote follow-ups (with consent)"
                checked={autoDraft.quoteFollowUpAutoEmail}
                onChange={(v) =>
                  setAutoDraft({ ...autoDraft, quoteFollowUpAutoEmail: v })
                }
                disabled={!isAdminOrOwner || !consentChecked}
              />

              <div className="flex items-center justify-between rounded-xl border border-[#ececf7] px-3.5 py-2.5 text-sm">
                <label className="flex items-center gap-2 text-navy-900">
                  <input
                    type="checkbox"
                    disabled={!isAdminOrOwner}
                    checked={autoDraft.enableHighDiscountManagerAlert}
                    onChange={(e) =>
                      setAutoDraft({
                        ...autoDraft,
                        enableHighDiscountManagerAlert: e.target.checked,
                      })
                    }
                    className="rounded border-[#dfdef0] text-lavender-600"
                  />
                  High quote discount alert (% threshold)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  disabled={!isAdminOrOwner}
                  value={autoDraft.quoteDiscountThresholdPercent}
                  onChange={(e) => {
                    const parsed = Number.parseFloat(e.target.value);
                    setAutoDraft({
                      ...autoDraft,
                      quoteDiscountThresholdPercent: Number.isFinite(parsed)
                        ? parsed
                        : 0,
                    });
                  }}
                  className="w-16 rounded-lg border border-[#dfdef0] px-2 py-1 text-right text-xs tabular-nums"
                />
              </div>

              <RuleToggle
                label="Auto-email customer reorder check-ins (with consent)"
                checked={autoDraft.reorderAutoEmail}
                onChange={(v) =>
                  setAutoDraft({ ...autoDraft, reorderAutoEmail: v })
                }
                disabled={!isAdminOrOwner || !consentChecked}
              />

              <RuleToggle
                label="Payment confirmation alerts"
                checked={autoDraft.enablePaymentConfirmation}
                onChange={(v) =>
                  setAutoDraft({ ...autoDraft, enablePaymentConfirmation: v })
                }
                disabled={!isAdminOrOwner}
              />

              <RuleToggle
                label="Auto-email payment receipt PDF after payment"
                checked={autoDraft.paymentConfirmationAutoEmail}
                onChange={(v) =>
                  setAutoDraft({ ...autoDraft, paymentConfirmationAutoEmail: v })
                }
                disabled={!isAdminOrOwner || !consentChecked}
              />
            </div>

            {isAdminOrOwner && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#f0f0f8] pt-4">
                <button
                  type="button"
                  disabled={runningAuto}
                  onClick={handleRunAutoNow}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3.5 py-2 text-sm font-medium text-navy-900 hover:bg-lavender-50 disabled:opacity-60"
                >
                  <Play className="h-4 w-4 text-lavender-600" />
                  {runningAuto
                    ? 'Queuing Server Run…'
                    : 'Run Automation Evaluation Now'}
                </button>
                <button
                  type="submit"
                  disabled={savingAuto}
                  className="rounded-xl bg-lavender-600 px-4 py-2 text-sm font-semibold text-white hover:bg-lavender-700 disabled:opacity-60"
                >
                  {savingAuto ? 'Saving…' : 'Save Automation Rules'}
                </button>
              </div>
            )}
          </form>

          {/* Execution Logs */}
          <div className="rounded-2xl border border-[#e6e5f5] bg-white p-5">
            <h3 className="mb-3 text-base font-semibold text-navy-900">
              Automation Execution Logs ({db.automationLogs.length})
            </h3>
            {db.automationLogs.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#dcdbf3] py-6 text-center text-xs text-[#8a8ba6]">
                No server-side automation execution logs recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="border-b border-[#ececf7] bg-[#f8f8fd] font-semibold uppercase tracking-wide text-[#64657e]">
                    <tr>
                      <th className="px-3 py-2.5">Rule</th>
                      <th className="px-3 py-2.5">Action</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Message</th>
                      <th className="px-3 py-2.5">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ececf7]">
                    {db.automationLogs.slice(0, 20).map((log) => (
                      <tr key={log.id}>
                        <td className="px-3 py-2.5 font-medium text-navy-900">
                          {log.ruleKey}
                        </td>
                        <td className="px-3 py-2.5 text-[#52536b]">
                          {log.actionType}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              log.status === 'SUCCEEDED'
                                ? 'bg-emerald-50 text-emerald-700'
                                : log.status === 'FAILED'
                                  ? 'bg-rose-50 text-rose-700'
                                  : 'bg-[#f4f4fa] text-[#52536b]'
                            }`}
                          >
                            {log.status}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-[#52536b]">
                          {log.message}
                        </td>
                        <td className="px-3 py-2.5 text-[#8a8ba6]">
                          {formatDateTime(log.createdAt, timezone)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'integrations' && <IntegrationsPanel />}
    </div>
  );
}

function RuleToggle({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-center gap-2.5 rounded-xl border border-[#ececf7] px-3.5 py-2.5 text-sm text-navy-900">
      <input
        type="checkbox"
        disabled={disabled}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="rounded border-[#dfdef0] text-lavender-600 disabled:opacity-50"
      />
      <span>{label}</span>
    </label>
  );
}
