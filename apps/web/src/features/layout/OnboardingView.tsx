'use client';

import { useState, type FormEvent } from 'react';
import { Building2, LogOut } from 'lucide-react';
import { useErp } from '../store/useErp';

const CURRENCIES = ['USD', 'BDT', 'EUR', 'GBP', 'AED', 'SAR', 'INR', 'CAD', 'AUD', 'SGD'];
const TIMEZONES = [
  'UTC',
  'Asia/Dhaka',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
];

export function OnboardingView() {
  const { authMode, bootstrap, completeOnboarding, signOut } = useErp();

  const [companyName, setCompanyName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [timezone, setTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  });
  const [defaultTaxRate, setDefaultTaxRate] = useState('0');
  const [email, setEmail] = useState(
    bootstrap?.user.email && !bootstrap.user.email.endsWith('.invalid')
      ? bootstrap.user.email
      : '',
  );
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [fullName, setFullName] = useState(
    authMode === 'disabled' && bootstrap?.user.fullName === 'Workspace Operator'
      ? ''
      : (bootstrap?.user.fullName ?? ''),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!companyName.trim()) {
      setError('Company name is required.');
      return;
    }
    setSubmitting(true);
    try {
      await completeOnboarding({
        companyName: companyName.trim(),
        legalName: legalName.trim() || undefined,
        currency,
        timezone,
        defaultTaxRate: Number(defaultTaxRate) || 0,
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        address: address.trim() || undefined,
        fullName: fullName.trim() || undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create company.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#eceef9] p-4">
      <div className="w-full max-w-2xl overflow-hidden rounded-[24px] border border-[#e6e5f5] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#ececf7] bg-navy-900 px-6 py-5 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-lavender-600 text-white">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold">Set Up Your Company Workspace</h1>
              <p className="text-xs text-[#a6a8c6]">
                {authMode === 'disabled'
                  ? 'Initialize your real company profile in PostgreSQL. Zero demo data will be created.'
                  : `Signed in as ${bootstrap?.user.email}. Zero demo data will be created.`}
              </p>
            </div>
          </div>
          {authMode !== 'disabled' && (
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-6">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Company / Business Name *
              </label>
              <input
                type="text"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Your registered company name"
                className="w-full rounded-xl border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Your Full Name *
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Owner full name"
                className="w-full rounded-xl border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Base Currency *
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full rounded-xl border border-[#deddf0] bg-white px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Business Timezone *
              </label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full rounded-xl border border-[#deddf0] bg-white px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              >
                {!TIMEZONES.includes(timezone) && (
                  <option value={timezone}>{timezone}</option>
                )}
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Business Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="sales@yourcompany.com"
                className="w-full rounded-xl border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Business Phone
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+880..."
                className="w-full rounded-xl border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Legal Name (Optional)
              </label>
              <input
                type="text"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder="Legal entity name"
                className="w-full rounded-xl border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Default Tax Rate (%)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={defaultTaxRate}
                onChange={(e) => setDefaultTaxRate(e.target.value)}
                className="w-full rounded-xl border border-[#deddf0] px-3 py-2 text-sm tabular-nums focus:border-lavender-500 focus:outline-hidden"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Company Address
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Street, city, postal code, country"
              className="w-full rounded-xl border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-lavender-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-lavender-700 disabled:opacity-50"
            >
              {submitting ? 'Creating Workspace...' : 'Create Workspace'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
