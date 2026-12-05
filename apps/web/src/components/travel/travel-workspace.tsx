'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Briefcase,
  CreditCard,
  FileCheck2,
  FolderLock,
  Plane,
  Stamp,
} from 'lucide-react';
import { TenantRecord } from '@/lib/api-client';
import { apiRequest } from '@/lib/crm-client';
import {
  ModuleVerificationFailedCard,
  WorkspaceErrorBanner,
} from '@/components/workspace-error-banner';
import { classifyResourceError, type ResourceLoadFailure } from '@/lib/resource-loader';
import {
  fetchTravelWorkspaceSnapshot,
  toggleCompanyModuleActivation,
  TravelBookingRecord,
  TravelWorkspaceSnapshot,
} from '@/lib/extensions-client';

interface Props {
  accessToken: string;
  tenants: TenantRecord[];
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
  onTenantRefresh: () => Promise<void>;
}

type TravelSubTab = 'pipeline' | 'bookings' | 'visa_vault' | 'finance';

const EMPTY_SNAPSHOT: TravelWorkspaceSnapshot = {
  companies: [],
  branches: [],
  members: [],
  parties: [],
  companyModules: [],
  travelEnabledForCompany: false,
  moduleCheckKnown: false,
  moduleError: null,
  resourceErrors: [],
  inquiries: [],
  packages: [],
  quotations: [],
  bookings: [],
  visaCases: [],
  documents: [],
  commissions: [],
  report: null,
};

export function TravelWorkspace({ accessToken, tenants, onNotify, onTenantRefresh }: Props) {
  const [selectedTenantId, setSelectedTenantId] = useState(tenants[0]?.id ?? '');
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [subTab, setSubTab] = useState<TravelSubTab>('pipeline');
  const [loading, setLoading] = useState(false);
  const [togglingModule, setTogglingModule] = useState(false);
  const [loadError, setLoadError] = useState<ResourceLoadFailure | null>(null);
  const [snapshot, setSnapshot] = useState<TravelWorkspaceSnapshot>(EMPTY_SNAPSHOT);
  const [selectedBooking, setSelectedBooking] = useState<TravelBookingRecord | null>(null);

  // Inquiries, Packages & Quotes
  const [inqCustomerName, setInqCustomerName] = useState('');
  const [inqDestination, setInqDestination] = useState('');
  const [inqBudget, setInqBudget] = useState('2500');
  const [pkgCode, setPkgCode] = useState('');
  const [pkgName, setPkgName] = useState('');
  const [pkgDestination, setPkgDestination] = useState('');
  const [pkgPrice, setPkgPrice] = useState('1800');
  const [qtCustomerId, setQtCustomerId] = useState('');
  const [qtDestination, setQtDestination] = useState('Dubai, UAE');
  const [qtSellingPrice, setQtSellingPrice] = useState('2400');

  // Booking Dossier inputs
  const [paxName, setPaxName] = useState('');
  const [paxPassport, setPaxPassport] = useState('');
  const [flightCode, setFlightCode] = useState('EK583');
  const [hotelName, setHotelName] = useState('');
  const [supId, setSupId] = useState('');
  const [supRef, setSupRef] = useState('');
  const [supCost, setSupCost] = useState('1200');
  const [postSupAp, setPostSupAp] = useState(true);
  const [itineraryTitle, setItineraryTitle] = useState('');
  const [itineraryDay, setItineraryDay] = useState('1');

  // Visa & Vault inputs
  const [visaBookingId, setVisaBookingId] = useState('');
  const [visaCountry, setVisaCountry] = useState('UAE');
  const [visaType, setVisaType] = useState('30-Day Tourist');
  const [docTitle, setDocTitle] = useState('');
  const [docFileName, setDocFileName] = useState('passport-scan.pdf');
  const [docBookingId, setDocBookingId] = useState('');

  // Commissions input
  const [commBookingId, setCommBookingId] = useState('');
  const [commRate, setCommRate] = useState('5');

  const activeTenantId =
    tenants.find((t) => t.id === selectedTenantId)?.id ?? tenants[0]?.id ?? '';

  const refreshWorkspace = useCallback(async () => {
    if (!activeTenantId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const next = await fetchTravelWorkspaceSnapshot(
        accessToken,
        activeTenantId,
        selectedCompanyId,
      );
      if (selectedBooking) {
        try {
          const refreshedDetail = await apiRequest<TravelBookingRecord>(
            accessToken,
            `/tenants/${activeTenantId}/travel/bookings/${selectedBooking.id}`,
          );
          setSelectedBooking(refreshedDetail);
        } catch (detailErr) {
          next.resourceErrors = [
            ...next.resourceErrors,
            classifyResourceError('bookingDetail', 'Selected Booking Dossier', detailErr),
          ];
        }
      }
      setSnapshot(next);
      if (!selectedCompanyId && next.companies.length > 0) {
        setSelectedCompanyId(next.companies[0]!.id);
      }
    } catch (err) {
      const failure = classifyResourceError('travelWorkspace', 'Travel Workspace', err);
      setLoadError(failure);
      onNotify(failure.message, 'err');
    } finally {
      setLoading(false);
    }
  }, [accessToken, activeTenantId, onNotify, selectedBooking, selectedCompanyId]);

  useEffect(() => {
    if (!activeTenantId) return;
    let active = true;
    fetchTravelWorkspaceSnapshot(accessToken, activeTenantId, selectedCompanyId)
      .then((next) => {
        if (!active) return;
        setLoadError(null);
        setSnapshot(next);
        if (!selectedCompanyId && next.companies.length > 0) {
          setSelectedCompanyId(next.companies[0]!.id);
        }
      })
      .catch((err) => {
        if (active) {
          const failure = classifyResourceError('travelWorkspace', 'Travel Workspace', err);
          setLoadError(failure);
          onNotify(failure.message, 'err');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [accessToken, activeTenantId, onNotify, selectedCompanyId]);

  const effectiveCompanyId =
    snapshot.companies.find((c) => c.id === selectedCompanyId)?.id ??
    snapshot.companies[0]?.id ??
    '';
  const customers = snapshot.parties.filter(
    (p) => p.partyType === 'CUSTOMER' || p.partyType === 'BOTH',
  );
  const suppliers = snapshot.parties.filter(
    (p) => p.partyType === 'SUPPLIER' || p.partyType === 'BOTH',
  );
  const companyBranches = snapshot.branches.filter((b) => b.companyId === effectiveCompanyId);

  async function loadBookingDetail(bookingId: string) {
    try {
      const detail = await apiRequest<TravelBookingRecord>(
        accessToken,
        `/tenants/${activeTenantId}/travel/bookings/${bookingId}`,
      );
      setSelectedBooking(detail);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load booking dossier', 'err');
    }
  }

  async function handleToggleTravelModule(enable: boolean) {
    if (!activeTenantId || !effectiveCompanyId) return;
    setTogglingModule(true);
    try {
      await toggleCompanyModuleActivation(
        accessToken,
        activeTenantId,
        effectiveCompanyId,
        'TRAVEL_OPERATIONS',
        enable,
      );
      await onTenantRefresh();
      await refreshWorkspace();
      onNotify(
        enable
          ? 'Travel Operations activated for company.'
          : 'Travel Operations deactivated for company.',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update company module', 'err');
    } finally {
      setTogglingModule(false);
    }
  }

  async function handleCreateInquiry(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/travel/inquiries`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: effectiveCompanyId,
          branchId: companyBranches[0]?.id,
          customerName: inqCustomerName,
          destination: inqDestination,
          estimatedBudget: Number(inqBudget) || 0,
          syncCrmLead: true,
        }),
      });
      setInqCustomerName('');
      setInqDestination('');
      await refreshWorkspace();
      onNotify('Travel inquiry created and synced to CRM Pipeline.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create inquiry', 'err');
    }
  }

  async function handleCreatePackage(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/travel/packages`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: effectiveCompanyId,
          code: pkgCode,
          name: pkgName,
          destination: pkgDestination,
          basePrice: Number(pkgPrice),
        }),
      });
      setPkgCode('');
      setPkgName('');
      setPkgDestination('');
      await refreshWorkspace();
      onNotify('Travel package published.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create package', 'err');
    }
  }

  async function handleCreateQuotation(e: React.FormEvent) {
    e.preventDefault();
    const custId = qtCustomerId || customers[0]?.id;
    if (!custId) {
      onNotify('Create a customer record in CRM first.', 'err');
      return;
    }
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/travel/quotations`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: effectiveCompanyId,
          branchId: companyBranches[0]?.id,
          customerId: custId,
          destination: qtDestination,
          sellingPrice: Number(qtSellingPrice),
        }),
      });
      await refreshWorkspace();
      onNotify('Travel quotation drafted.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create quotation', 'err');
    }
  }

  async function handleQuoteAction(id: string, action: 'revisions' | 'approve' | 'convert') {
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/travel/quotations/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await refreshWorkspace();
      onNotify(`Quotation ${action} succeeded.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : `Quotation ${action} failed`, 'err');
    }
  }

  async function handleConfirmBooking(bookingId: string) {
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/travel/bookings/${bookingId}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ createDefaultInstallments: true, depositPercent: 30 }),
      });
      await refreshWorkspace();
      await loadBookingDetail(bookingId);
      onNotify('Booking confirmed: AR Invoice generated, Installments scheduled, Workflow dispatched.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Booking confirmation failed', 'err');
    }
  }

  async function handleAddPassenger(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedBooking) return;
    try {
      await apiRequest(
        accessToken,
        `/tenants/${activeTenantId}/travel/bookings/${selectedBooking.id}/passengers`,
        {
          method: 'POST',
          body: JSON.stringify({ fullName: paxName, passportNumber: paxPassport }),
        },
      );
      setPaxName('');
      setPaxPassport('');
      await loadBookingDetail(selectedBooking.id);
      onNotify('Passenger added to booking.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add passenger', 'err');
    }
  }

  async function handleAddFlight() {
    if (!selectedBooking) return;
    try {
      await apiRequest(
        accessToken,
        `/tenants/${activeTenantId}/travel/bookings/${selectedBooking.id}/flights`,
        {
          method: 'POST',
          body: JSON.stringify({
            airlineCode: flightCode.slice(0, 2) || 'EK',
            flightNumber: flightCode,
            originAirport: 'DAC',
            destinationAirport: 'DXB',
            departureAt: '2027-04-01T09:00:00.000Z',
            arrivalAt: '2027-04-01T13:30:00.000Z',
          }),
        },
      );
      await loadBookingDetail(selectedBooking.id);
      onNotify('Flight segment added.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add flight', 'err');
    }
  }

  async function handleAddHotel() {
    if (!selectedBooking || !hotelName.trim()) return;
    try {
      await apiRequest(
        accessToken,
        `/tenants/${activeTenantId}/travel/bookings/${selectedBooking.id}/hotels`,
        {
          method: 'POST',
          body: JSON.stringify({
            hotelName,
            city: selectedBooking.destination,
            checkInDate: '2027-04-01T14:00:00.000Z',
            checkOutDate: '2027-04-05T12:00:00.000Z',
          }),
        },
      );
      setHotelName('');
      await loadBookingDetail(selectedBooking.id);
      onNotify('Hotel reservation attached.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add hotel', 'err');
    }
  }

  async function handleAddSupplier(e: React.FormEvent) {
    e.preventDefault();
    const chosenSup = supId || suppliers[0]?.id;
    if (!selectedBooking || !chosenSup) {
      onNotify('Select a supplier (CrmParty SUPPLIER) first.', 'err');
      return;
    }
    try {
      await apiRequest(
        accessToken,
        `/tenants/${activeTenantId}/travel/bookings/${selectedBooking.id}/suppliers`,
        {
          method: 'POST',
          body: JSON.stringify({
            supplierId: chosenSup,
            supplierType: 'AIRLINE',
            confirmationRef: supRef || 'CONF-01',
            serviceSummary: 'Supplier Travel Service',
            costAmount: Number(supCost),
            postApBill: postSupAp,
          }),
        },
      );
      setSupRef('');
      await refreshWorkspace();
      await loadBookingDetail(selectedBooking.id);
      onNotify('Supplier reservation & costing updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add supplier booking', 'err');
    }
  }

  async function handleAddItinerary() {
    if (!selectedBooking || !itineraryTitle.trim()) return;
    try {
      await apiRequest(
        accessToken,
        `/tenants/${activeTenantId}/travel/bookings/${selectedBooking.id}/itinerary`,
        {
          method: 'POST',
          body: JSON.stringify({ dayNumber: Number(itineraryDay) || 1, title: itineraryTitle }),
        },
      );
      setItineraryTitle('');
      await loadBookingDetail(selectedBooking.id);
      onNotify('Itinerary item added.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add itinerary item', 'err');
    }
  }

  async function handleCreateVisaCase(e: React.FormEvent) {
    e.preventDefault();
    const bkId = visaBookingId || snapshot.bookings[0]?.id;
    if (!bkId) {
      onNotify('Select a booking for the visa case.', 'err');
      return;
    }
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/travel/visa-cases`, {
        method: 'POST',
        body: JSON.stringify({ bookingId: bkId, country: visaCountry, visaType }),
      });
      await refreshWorkspace();
      onNotify('Visa case opened.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create visa case', 'err');
    }
  }

  async function handleUpdateVisaStatus(id: string, status: string) {
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/travel/visa-cases/${id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      await refreshWorkspace();
      onNotify(`Visa status transitioned to ${status} (workflow event emitted).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Visa status transition failed', 'err');
    }
  }

  async function handleUploadDoc(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/travel/documents`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: effectiveCompanyId,
          bookingId: docBookingId || snapshot.bookings[0]?.id,
          documentType: 'PASSPORT',
          title: docTitle || docFileName,
          fileName: docFileName,
          isVerified: true,
        }),
      });
      setDocTitle('');
      await refreshWorkspace();
      onNotify('Document stored in encrypted/checksummed Travel Vault.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to store travel document', 'err');
    }
  }

  async function handleCollectInstallment(instId: string, amountDue: number) {
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/travel/installments/${instId}/collect`, {
        method: 'POST',
        body: JSON.stringify({ amount: amountDue, paymentMethod: 'BANK_TRANSFER' }),
      });
      await refreshWorkspace();
      if (selectedBooking) await loadBookingDetail(selectedBooking.id);
      onNotify('Installment collected & reconciled in Accounting AR.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Installment collection failed', 'err');
    }
  }

  async function handleRecordCommission(e: React.FormEvent) {
    e.preventDefault();
    const bkId = commBookingId || snapshot.bookings[0]?.id;
    const agentId = snapshot.members[0]?.userId;
    if (!bkId || !agentId) return;
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/travel/commissions`, {
        method: 'POST',
        body: JSON.stringify({ bookingId: bkId, agentUserId: agentId, ratePercent: Number(commRate) }),
      });
      await refreshWorkspace();
      onNotify('Agent commission accrued & posted to General Ledger.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to post commission', 'err');
    }
  }

  if (tenants.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Provision a tenant in Tenants &amp; Security first to operate the Travel Extension.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Plane className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Travel Extension · Bookings, Visa Pipeline, Vault &amp; Tour Finance
            </h2>
            <p className="text-xs text-slate-500">
              Company-isolated Travel Operations sharing CRM Leads/Suppliers, Accounting AR/AP, &amp; Workflow Automation.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeTenantId}
            onChange={(e) => {
              setSelectedTenantId(e.target.value);
              setSelectedCompanyId('');
              setSelectedBooking(null);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
          >
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          <select
            value={effectiveCompanyId}
            onChange={(e) => {
              setSelectedCompanyId(e.target.value);
              setSelectedBooking(null);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
          >
            {snapshot.companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.displayName} ({c.code})
              </option>
            ))}
          </select>

          {effectiveCompanyId && (
            <button
              type="button"
              disabled={togglingModule}
              onClick={() => handleToggleTravelModule(!snapshot.travelEnabledForCompany)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                snapshot.travelEnabledForCompany
                  ? 'border border-rose-300 text-rose-700 hover:bg-rose-50'
                  : 'bg-teal-700 text-white hover:bg-teal-800'
              }`}
            >
              {snapshot.travelEnabledForCompany ? 'Disable Travel for Company' : 'Activate Travel for Company'}
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <WorkspaceErrorBanner
          title="Unable to load Travel Operations workspace"
          errors={[loadError]}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      )}

      {!loadError && snapshot.resourceErrors.length > 0 && (
        <WorkspaceErrorBanner
          title="Some Travel Operations resources failed to load"
          errors={snapshot.resourceErrors}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      )}

      {loadError ? null : !snapshot.moduleCheckKnown && snapshot.moduleError ? (
        <ModuleVerificationFailedCard
          moduleName="Travel Operations Extension"
          error={snapshot.moduleError}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      ) : !snapshot.moduleCheckKnown ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-600">
          Checking Travel company activation status and loading bookings...
        </div>
      ) : !snapshot.travelEnabledForCompany ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          Travel Operations (<code className="font-mono">TRAVEL_OPERATIONS</code>) is not active for this company. Click{' '}
          <strong>Activate Travel for Company</strong> above to isolate and enable travel inquiries, packages, bookings, visas, and installment collection for this company.
        </div>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Total Selling / Bookings</p>
              <p className="mt-1 text-xl font-semibold text-slate-900">
                ${(snapshot.report?.totalSelling ?? 0).toFixed(2)} ({snapshot.report?.bookingsCount ?? 0})
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Gross Margin</p>
              <p className="mt-1 text-xl font-semibold text-emerald-700">
                ${(snapshot.report?.totalGrossMargin ?? 0).toFixed(2)} ({snapshot.report?.marginPercent ?? 0}%)
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Collected / Receivable</p>
              <p className="mt-1 text-xl font-semibold text-slate-900">
                ${(snapshot.report?.totalCollected ?? 0).toFixed(2)} / ${(snapshot.report?.totalReceivable ?? 0).toFixed(2)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Visa Cases Approved</p>
              <p className="mt-1 text-xl font-semibold text-teal-700">
                {snapshot.report?.visaPipeline.approvedOrIssued ?? 0} / {snapshot.report?.visaPipeline.total ?? 0}
              </p>
            </div>
          </section>

          <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2 text-xs">
            {[
              { id: 'pipeline', label: 'Inquiries, Packages & Quotes', icon: Briefcase },
              { id: 'bookings', label: 'Bookings, Itinerary & Suppliers', icon: FileCheck2 },
              { id: 'visa_vault', label: 'Visa Cases & Document Vault', icon: Stamp },
              { id: 'finance', label: 'Installments & Agent Commissions', icon: CreditCard },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id as TravelSubTab)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                    subTab === t.id ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 border border-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {subTab === 'pipeline' && (
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-slate-900">Travel Inquiry (CRM Sync)</h3>
                <form onSubmit={handleCreateInquiry} className="space-y-2">
                  <input required placeholder="Traveler Name" value={inqCustomerName} onChange={(e) => setInqCustomerName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs" />
                  <input required placeholder="Destination (e.g. Dubai, UAE)" value={inqDestination} onChange={(e) => setInqDestination(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs" />
                  <input type="number" placeholder="Budget" value={inqBudget} onChange={(e) => setInqBudget(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs" />
                  <button type="submit" className="w-full rounded-lg bg-slate-900 py-1.5 text-xs font-medium text-white">Create Inquiry + Lead</button>
                </form>
                <div className="divide-y divide-slate-100 text-xs">
                  {snapshot.inquiries.map((inq) => (
                    <div key={inq.id} className="py-2">
                      <div className="flex justify-between font-medium">
                        <span>{inq.inquiryNumber} · {inq.customerName}</span>
                        <span className="text-teal-700">{inq.status}</span>
                      </div>
                      <p className="text-slate-500">{inq.destination} {inq.crmLead ? `· CRM ${inq.crmLead.code}` : ''}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-slate-900">Tour Packages</h3>
                <form onSubmit={handleCreatePackage} className="space-y-2">
                  <input required placeholder="Package Code" value={pkgCode} onChange={(e) => setPkgCode(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs uppercase" />
                  <input required placeholder="Package Name" value={pkgName} onChange={(e) => setPkgName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs" />
                  <input required placeholder="Destination" value={pkgDestination} onChange={(e) => setPkgDestination(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs" />
                  <input type="number" required placeholder="Base Price" value={pkgPrice} onChange={(e) => setPkgPrice(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs" />
                  <button type="submit" className="w-full rounded-lg bg-slate-900 py-1.5 text-xs font-medium text-white">Publish Package</button>
                </form>
                <div className="divide-y divide-slate-100 text-xs">
                  {snapshot.packages.map((pkg) => (
                    <div key={pkg.id} className="flex justify-between py-2">
                      <span><strong className="font-mono">{pkg.code}</strong> · {pkg.name}</span>
                      <span className="font-semibold">${Number(pkg.basePrice).toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-slate-900">Travel Quotations &amp; Revisions</h3>
                <form onSubmit={handleCreateQuotation} className="space-y-2">
                  <select value={qtCustomerId || customers[0]?.id || ''} onChange={(e) => setQtCustomerId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs">
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <input required placeholder="Destination" value={qtDestination} onChange={(e) => setQtDestination(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs" />
                  <input type="number" required placeholder="Selling Price" value={qtSellingPrice} onChange={(e) => setQtSellingPrice(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs" />
                  <button type="submit" className="w-full rounded-lg bg-teal-700 py-1.5 text-xs font-medium text-white">Create Travel Quote</button>
                </form>
                <div className="divide-y divide-slate-100 text-xs">
                  {snapshot.quotations.map((q) => (
                    <div key={q.id} className="space-y-1.5 py-2">
                      <div className="flex justify-between font-medium">
                        <span className="font-mono">{q.quotationNumber} v{q.revisionNumber}</span>
                        <span>${Number(q.totalAmount).toFixed(2)} · {q.status}</span>
                      </div>
                      <div className="flex gap-1.5">
                        {q.status === 'DRAFT' && (
                          <>
                            <button type="button" onClick={() => handleQuoteAction(q.id, 'revisions')} className="rounded border border-slate-300 px-2 py-0.5">Revise</button>
                            <button type="button" onClick={() => handleQuoteAction(q.id, 'approve')} className="rounded bg-slate-900 px-2 py-0.5 text-white">Approve</button>
                          </>
                        )}
                        {q.status === 'APPROVED' && (
                          <button type="button" onClick={() => handleQuoteAction(q.id, 'convert')} className="rounded bg-teal-700 px-2 py-0.5 text-white">Convert to Booking</button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {subTab === 'bookings' && (
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-slate-900">Bookings ({snapshot.bookings.length})</h3>
                {snapshot.bookings.map((bk) => (
                  <div key={bk.id} className={`rounded-lg border p-3 text-xs ${selectedBooking?.id === bk.id ? 'border-teal-600 bg-teal-50/40' : 'border-slate-200'}`}>
                    <div className="flex justify-between font-semibold">
                      <button type="button" onClick={() => loadBookingDetail(bk.id)} className="font-mono text-teal-800 underline">
                        {bk.bookingNumber}
                      </button>
                      <span>{bk.status}</span>
                    </div>
                    <p className="mt-1 text-slate-600">{bk.destination} · {bk.customer?.name}</p>
                    <p className="mt-1 font-mono text-slate-500">
                      Sell ${Number(bk.totalSellingAmount).toFixed(0)} · Cost ${Number(bk.totalSupplierCost).toFixed(0)} · Margin ${Number(bk.grossMarginAmount).toFixed(0)}
                    </p>
                    {bk.status === 'DRAFT' && (
                      <button type="button" onClick={() => handleConfirmBooking(bk.id)} className="mt-2 rounded bg-teal-700 px-2.5 py-1 text-white">
                        Confirm Booking + AR
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
                {!selectedBooking ? (
                  <p className="py-12 text-center text-xs text-slate-500">
                    Click any booking number on the left to manage Passengers, Flights, Hotels, Suppliers, Costing &amp; Itinerary.
                  </p>
                ) : (
                  <>
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <div>
                        <h3 className="font-mono text-sm font-semibold text-slate-900">
                          Dossier: {selectedBooking.bookingNumber} · {selectedBooking.destination}
                        </h3>
                        <p className="text-xs text-slate-500">
                          Selling: ${Number(selectedBooking.totalSellingAmount).toFixed(2)} | Supplier Cost: ${Number(selectedBooking.totalSupplierCost).toFixed(2)} | Gross Margin: ${Number(selectedBooking.grossMarginAmount).toFixed(2)}
                        </p>
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2 text-xs">
                      <form onSubmit={handleAddPassenger} className="space-y-2 rounded-lg border border-slate-100 p-3">
                        <p className="font-semibold text-slate-800">Passengers ({selectedBooking.passengers?.length ?? 0})</p>
                        <input required placeholder="Full Name" value={paxName} onChange={(e) => setPaxName(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1" />
                        <input placeholder="Passport Number" value={paxPassport} onChange={(e) => setPaxPassport(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1" />
                        <button type="submit" className="rounded bg-slate-900 px-2.5 py-1 text-white">Add Passenger</button>
                      </form>

                      <form onSubmit={handleAddSupplier} className="space-y-2 rounded-lg border border-slate-100 p-3">
                        <p className="font-semibold text-slate-800">Supplier Reservation &amp; Costing</p>
                        <select value={supId || suppliers[0]?.id || ''} onChange={(e) => setSupId(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1">
                          {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                        <div className="flex gap-2">
                          <input placeholder="Ref/PNR" value={supRef} onChange={(e) => setSupRef(e.target.value)} className="flex-1 rounded border border-slate-300 px-2 py-1" />
                          <input type="number" placeholder="Cost $" value={supCost} onChange={(e) => setSupCost(e.target.value)} className="w-24 rounded border border-slate-300 px-2 py-1" />
                        </div>
                        <label className="flex items-center gap-1.5">
                          <input type="checkbox" checked={postSupAp} onChange={(e) => setPostSupAp(e.target.checked)} />
                          <span>Auto-post Supplier AP Bill</span>
                        </label>
                        <button type="submit" className="rounded bg-teal-700 px-2.5 py-1 text-white">Add Supplier Cost</button>
                      </form>

                      <div className="space-y-2 rounded-lg border border-slate-100 p-3">
                        <p className="font-semibold text-slate-800">Flights ({selectedBooking.flights?.length ?? 0}) &amp; Hotels ({selectedBooking.hotels?.length ?? 0})</p>
                        <div className="flex gap-2">
                          <input value={flightCode} onChange={(e) => setFlightCode(e.target.value)} className="flex-1 rounded border border-slate-300 px-2 py-1" />
                          <button type="button" onClick={handleAddFlight} className="rounded bg-slate-900 px-2.5 py-1 text-white">+ Flight</button>
                        </div>
                        <div className="flex gap-2">
                          <input placeholder="Hotel name" value={hotelName} onChange={(e) => setHotelName(e.target.value)} className="flex-1 rounded border border-slate-300 px-2 py-1" />
                          <button type="button" onClick={handleAddHotel} className="rounded bg-slate-900 px-2.5 py-1 text-white">+ Hotel</button>
                        </div>
                      </div>

                      <div className="space-y-2 rounded-lg border border-slate-100 p-3">
                        <p className="font-semibold text-slate-800">Trip Itinerary ({selectedBooking.itineraryItems?.length ?? 0} items)</p>
                        <div className="flex gap-2">
                          <input type="number" value={itineraryDay} onChange={(e) => setItineraryDay(e.target.value)} className="w-14 rounded border border-slate-300 px-2 py-1" />
                          <input placeholder="Activity title" value={itineraryTitle} onChange={(e) => setItineraryTitle(e.target.value)} className="flex-1 rounded border border-slate-300 px-2 py-1" />
                          <button type="button" onClick={handleAddItinerary} className="rounded bg-slate-900 px-2.5 py-1 text-white">+ Day</button>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {subTab === 'visa_vault' && (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Stamp className="h-4 w-4 text-teal-700" />
                  <span>Visa Application Cases ({snapshot.visaCases.length})</span>
                </h3>
                <form onSubmit={handleCreateVisaCase} className="grid gap-2 sm:grid-cols-3 text-xs">
                  <select value={visaBookingId || snapshot.bookings[0]?.id || ''} onChange={(e) => setVisaBookingId(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5">
                    {snapshot.bookings.map((b) => <option key={b.id} value={b.id}>{b.bookingNumber}</option>)}
                  </select>
                  <input value={visaCountry} onChange={(e) => setVisaCountry(e.target.value)} placeholder="Country" className="rounded-lg border border-slate-300 px-2 py-1.5" />
                  <input value={visaType} onChange={(e) => setVisaType(e.target.value)} placeholder="Visa Type" className="rounded-lg border border-slate-300 px-2 py-1.5" />
                  <button type="submit" className="rounded-lg bg-slate-900 py-1.5 font-medium text-white sm:col-span-3">Open Visa Case</button>
                </form>
                <div className="divide-y divide-slate-100 text-xs">
                  {snapshot.visaCases.map((vc) => (
                    <div key={vc.id} className="flex items-center justify-between py-2.5">
                      <div>
                        <span className="font-mono font-semibold">{vc.caseNumber}</span>
                        <span className="ml-2 text-slate-600">{vc.country} · {vc.visaType}</span>
                      </div>
                      <select
                        value={vc.status}
                        onChange={(e) => handleUpdateVisaStatus(vc.id, e.target.value)}
                        className="rounded border border-slate-300 px-2 py-1 text-xs"
                      >
                        {['DRAFT', 'DOCUMENTS_COLLECTED', 'SUBMITTED', 'BIOMETRICS_DONE', 'APPROVED', 'REJECTED', 'ISSUED'].map((st) => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <FolderLock className="h-4 w-4 text-teal-700" />
                  <span>Travel Document Vault ({snapshot.documents.length})</span>
                </h3>
                <form onSubmit={handleUploadDoc} className="grid gap-2 sm:grid-cols-2 text-xs">
                  <select value={docBookingId || snapshot.bookings[0]?.id || ''} onChange={(e) => setDocBookingId(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5">
                    {snapshot.bookings.map((b) => <option key={b.id} value={b.id}>{b.bookingNumber}</option>)}
                  </select>
                  <input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="Document Title" className="rounded-lg border border-slate-300 px-2 py-1.5" />
                  <input value={docFileName} onChange={(e) => setDocFileName(e.target.value)} placeholder="File name" className="rounded-lg border border-slate-300 px-2 py-1.5" />
                  <button type="submit" className="rounded-lg bg-teal-700 py-1.5 font-medium text-white">Store Document</button>
                </form>
                <div className="divide-y divide-slate-100 text-xs">
                  {snapshot.documents.map((doc) => (
                    <div key={doc.id} className="py-2">
                      <div className="flex justify-between font-medium">
                        <span>{doc.title} ({doc.documentType})</span>
                        <span className="text-emerald-700">{doc.isVerified ? 'Verified' : 'Unverified'}</span>
                      </div>
                      <p className="font-mono text-slate-400">SHA256: {doc.checksumSha256.slice(0, 24)}...</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {subTab === 'finance' && (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-slate-900">Payment Installments</h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {snapshot.bookings.flatMap((b) =>
                    (b.installments ?? []).map((inst) => (
                      <div key={inst.id} className="flex items-center justify-between py-2.5">
                        <div>
                          <span className="font-mono font-semibold">{b.bookingNumber} #{inst.installmentNumber}</span>
                          <p className="text-slate-500">{inst.title} · Due ${Number(inst.amountDue).toFixed(2)}</p>
                        </div>
                        {inst.status !== 'PAID' ? (
                          <button
                            type="button"
                            onClick={() => handleCollectInstallment(inst.id, Number(inst.amountDue) - Number(inst.amountPaid))}
                            className="rounded bg-teal-700 px-2.5 py-1 text-white"
                          >
                            Collect
                          </button>
                        ) : (
                          <span className="font-medium text-emerald-700">PAID</span>
                        )}
                      </div>
                    )),
                  )}
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-slate-900">Travel Agent Commissions</h3>
                <form onSubmit={handleRecordCommission} className="flex gap-2 text-xs">
                  <select value={commBookingId || snapshot.bookings[0]?.id || ''} onChange={(e) => setCommBookingId(e.target.value)} className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5">
                    {snapshot.bookings.map((b) => <option key={b.id} value={b.id}>{b.bookingNumber}</option>)}
                  </select>
                  <input type="number" step="0.5" value={commRate} onChange={(e) => setCommRate(e.target.value)} className="w-20 rounded-lg border border-slate-300 px-2 py-1.5" />
                  <button type="submit" className="rounded-lg bg-slate-900 px-3 py-1.5 text-white">Accrue %</button>
                </form>
                <div className="divide-y divide-slate-100 text-xs">
                  {snapshot.commissions.map((c) => (
                    <div key={c.id} className="flex items-center justify-between py-2">
                      <div>
                        <span className="font-mono font-semibold">{c.booking?.bookingNumber}</span>
                        <span className="ml-2 text-slate-600">{c.agent?.displayName} ({c.ratePercent}%)</span>
                      </div>
                      <span className="font-semibold text-teal-700">${Number(c.commissionAmount).toFixed(2)} · {c.status}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
