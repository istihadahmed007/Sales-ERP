'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import type {
  AuthSessionBootstrap,
  AutomationConfig,
  Contact,
  DeliveryStatus,
  EmailMessageSummary,
  EmailTemplate,
  ErpWorkspaceSnapshot,
  LeadStage,
  OrderStatus,
  PaymentMethod,
  PaymentTerms,
  QuoteStatus,
  StockAdjustmentType,
  SystemRoleName,
  TaskPriority,
} from '@salesflow/shared-types';
import {
  apiDownloadBlob,
  apiRequest,
  ApiClientError,
} from '@/lib/api-client';
import {
  inspectAndBackupLegacyLocalStorage,
  markLegacyMigrationComplete,
  type FilteredLegacyPayload,
} from '@/lib/legacy-migration';
import {
  createClient,
  isSupabaseConfiguredInBrowser,
} from '@/lib/supabase/client';
import {
  getBrowserPublicConfig,
  hydrateBrowserPublicConfig,
  type AuthMode,
} from '@/lib/runtime-config';
import { createId } from '@/utils/id';
import { evaluateAutomationAlerts } from '../automation/automationEngine';
import type { StockConflict } from '../orders/orderService';
import {
  ErpContext,
  type CustomerInput,
  type DirectOrderInput,
  type EmailComposerPrefill,
  type ErpContextValue,
  type LeadInput,
  type OrderCreationResult,
  type ProductInput,
  type QuoteInput,
  type ToastMessage,
} from './useErp';

const EMPTY_WORKSPACE: ErpWorkspaceSnapshot = {
  settings: {
    companyId: '',
    companyName: '',
    legalName: '',
    taxId: '',
    companyAddress: '',
    companyPhone: '',
    companyEmail: '',
    currency: 'USD',
    timezone: 'UTC',
    defaultTaxRate: 0,
    defaultPaymentTerms: 'Net 30',
    reps: [],
    teamMembers: [],
    currentUser: '',
    currentUserRole: 'Owner',
    automation: {
      autoSendCustomerEmailsApproved: false,
      approvedAt: null,
      enableNewLeadNotification: true,
      newLeadAutoEmail: false,
      enableOverdueFollowUpAlert: true,
      enableStalledOpportunityAlert: true,
      stalledOpportunityDays: 7,
      enableRepDueTodayNotify: true,
      followUpAutoEmail: false,
      enableQuoteFollowUpAlert: true,
      quoteFollowUpDays: 3,
      quoteFollowUpAutoEmail: false,
      enableHighDiscountManagerAlert: true,
      quoteDiscountThresholdPercent: 15,
      enableLowStockAlert: true,
      enableCustomerReorderReminder: true,
      customerReorderReminderDays: 30,
      reorderAutoEmail: false,
      enableInvoiceDueReminder: true,
      invoiceDueSoonDays: 3,
      enableOverdueInvoiceNotification: true,
      invoiceOverdueAutoEmail: false,
      enablePaymentConfirmation: true,
      paymentConfirmationAutoEmail: false,
      lastEvaluatedAt: null,
    },
  },
  contacts: [],
  leads: [],
  followUps: [],
  customers: [],
  products: [],
  stockAdjustments: [],
  quotes: [],
  orders: [],
  invoices: [],
  activities: [],
  emailTemplates: [],
  recentEmails: [],
  automationLogs: [],
};

const ACTIVE_COMPANY_STORAGE_KEY = 'salesflow_active_company_id';

export function ErpProvider({ children }: { children: ReactNode }) {
  const [authMode, setAuthMode] = useState<AuthMode>(() =>
    getBrowserPublicConfig().authMode,
  );
  const authModeRef = useRef<AuthMode>(authMode);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [bootstrap, setBootstrap] = useState<AuthSessionBootstrap | null>(null);
  const [activeCompanyId, setActiveCompanyId] = useState<string | null>(null);
  const [db, setDb] = useState<ErpWorkspaceSnapshot>(EMPTY_WORKSPACE);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [legacyMigration, setLegacyMigration] =
    useState<FilteredLegacyPayload | null>(null);
  const [emailComposerPrefill, setEmailComposerPrefill] =
    useState<EmailComposerPrefill | null>(null);

  const bootstrapRef = useRef<AuthSessionBootstrap | null>(null);
  const accessTokenRef = useRef<string | null>(null);
  const activeCompanyIdRef = useRef<string | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  const workspaceLoadedRef = useRef(false);
  const syncSeqRef = useRef(0);

  useEffect(() => {
    bootstrapRef.current = bootstrap;
  }, [bootstrap]);

  useEffect(() => {
    authModeRef.current = authMode;
  }, [authMode]);

  useEffect(() => {
    accessTokenRef.current = accessToken;
  }, [accessToken]);

  useEffect(() => {
    activeCompanyIdRef.current = activeCompanyId;
  }, [activeCompanyId]);

  const clearSessionState = useCallback(() => {
    currentUserIdRef.current = null;
    workspaceLoadedRef.current = false;
    accessTokenRef.current = null;
    bootstrapRef.current = null;
    activeCompanyIdRef.current = null;
    setAccessToken(null);
    setBootstrap(null);
    setActiveCompanyId(null);
    setDb(EMPTY_WORKSPACE);
    setLegacyMigration(null);
    setEmailComposerPrefill(null);
    setError(null);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = createId('toast');
    setToasts((prev) => [...prev, { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const refreshAccessToken = useCallback(async (): Promise<string | null> => {
    if (!isSupabaseConfiguredInBrowser()) return null;
    try {
      const supabase = createClient();
      const { data, error: refreshErr } = await supabase.auth.refreshSession();
      if (refreshErr || !data.session?.access_token) {
        return null;
      }
      accessTokenRef.current = data.session.access_token;
      setAccessToken(data.session.access_token);
      return data.session.access_token;
    } catch {
      return null;
    }
  }, []);

  const authedApiRequest = useCallback(
    async <T,>(
      path: string,
      options: {
        method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
        body?: unknown;
        accessToken?: string | null;
        companyId?: string | null;
        idempotencyKey?: string;
      },
    ): Promise<T> => {
      try {
        return await apiRequest<T>(path, options);
      } catch (err) {
        if (
          err instanceof ApiClientError &&
          err.status === 401 &&
          authModeRef.current !== 'disabled'
        ) {
          const freshToken = await refreshAccessToken();
          if (freshToken && freshToken !== options.accessToken) {
            return await apiRequest<T>(path, {
              ...options,
              accessToken: freshToken,
            });
          }
          clearSessionState();
          if (
            typeof window !== 'undefined' &&
            !window.location.pathname.startsWith('/login')
          ) {
            window.location.href =
              '/login?error=Your+session+expired.+Please+sign+in+again.';
          }
        }
        throw err;
      }
    },
    [clearSessionState, refreshAccessToken],
  );

  const loadSnapshot = useCallback(
    async (token: string | null, companyId: string) => {
      const snapshot = await authedApiRequest<ErpWorkspaceSnapshot>(
        '/workspace',
        {
          accessToken: token,
          companyId,
        },
      );
      setDb(snapshot);
      workspaceLoadedRef.current = true;
      return snapshot;
    },
    [authedApiRequest],
  );

  const syncSession = useCallback(
    async (
      explicitSession?: Session | null,
      preferredCompanyId?: string | null,
    ): Promise<AuthSessionBootstrap | null> => {
      const seq = ++syncSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        let currentMode = getBrowserPublicConfig().authMode;
        if (currentMode !== 'disabled' && !isSupabaseConfiguredInBrowser()) {
          const hydrated = await hydrateBrowserPublicConfig();
          currentMode = hydrated.authMode;
        }
        authModeRef.current = currentMode;
        setAuthMode(currentMode);

        // Temporary development direct-access mode (no login / no bearer token)
        if (currentMode === 'disabled') {
          const boot = await authedApiRequest<AuthSessionBootstrap>(
            '/auth/bootstrap',
            {
              accessToken: null,
            },
          );

          if (seq !== syncSeqRef.current) return null;

          accessTokenRef.current = null;
          setAccessToken(null);
          bootstrapRef.current = boot;
          setBootstrap(boot);
          activeCompanyIdRef.current = boot.activeCompanyId;
          setActiveCompanyId(boot.activeCompanyId);

          if (boot.activeCompanyId) {
            if (typeof window !== 'undefined') {
              window.localStorage.setItem(
                ACTIVE_COMPANY_STORAGE_KEY,
                boot.activeCompanyId,
              );
              const legacy = inspectAndBackupLegacyLocalStorage();
              if (legacy) setLegacyMigration(legacy);
            }
            await loadSnapshot(null, boot.activeCompanyId);
          } else {
            workspaceLoadedRef.current = false;
            setDb(EMPTY_WORKSPACE);
            if (typeof window !== 'undefined') {
              window.localStorage.removeItem(ACTIVE_COMPANY_STORAGE_KEY);
            }
          }
          return boot;
        }

        if (!isSupabaseConfiguredInBrowser()) {
          throw new Error(
            'Supabase environment configuration is missing in the web app. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY on the web server.',
          );
        }

        const supabase = createClient();
        let session = explicitSession;
        if (session === undefined) {
          const { data, error: sessionErr } = await supabase.auth.getSession();
          if (sessionErr) {
            throw sessionErr;
          }
          session = data.session;
        }

        // Proactively refresh an expired or about-to-expire token
        if (
          session?.expires_at &&
          session.expires_at * 1000 <= Date.now() + 30_000
        ) {
          const { data: refreshed } = await supabase.auth.refreshSession();
          session = refreshed.session ?? session;
        }

        if (seq !== syncSeqRef.current) return null;

        if (!session?.access_token) {
          clearSessionState();
          return null;
        }

        const incomingUserId = session.user?.id ?? null;
        const userSwitched =
          Boolean(currentUserIdRef.current) &&
          Boolean(incomingUserId) &&
          currentUserIdRef.current !== incomingUserId;

        if (userSwitched) {
          workspaceLoadedRef.current = false;
          setBootstrap(null);
          setActiveCompanyId(null);
          setDb(EMPTY_WORKSPACE);
          setLegacyMigration(null);
          if (typeof window !== 'undefined') {
            window.localStorage.removeItem(ACTIVE_COMPANY_STORAGE_KEY);
          }
        }

        currentUserIdRef.current = incomingUserId;
        accessTokenRef.current = session.access_token;
        setAccessToken(session.access_token);

        const savedCompanyId =
          preferredCompanyId !== undefined
            ? preferredCompanyId
            : typeof window !== 'undefined' && !userSwitched
              ? window.localStorage.getItem(ACTIVE_COMPANY_STORAGE_KEY)
              : null;

        const boot = await authedApiRequest<AuthSessionBootstrap>(
          '/auth/bootstrap',
          {
            accessToken: session.access_token,
            companyId: savedCompanyId,
          },
        );

        if (seq !== syncSeqRef.current) return null;

        const activeToken = accessTokenRef.current ?? session.access_token;
        bootstrapRef.current = boot;
        setBootstrap(boot);
        activeCompanyIdRef.current = boot.activeCompanyId;
        setActiveCompanyId(boot.activeCompanyId);

        if (boot.activeCompanyId) {
          if (typeof window !== 'undefined') {
            window.localStorage.setItem(
              ACTIVE_COMPANY_STORAGE_KEY,
              boot.activeCompanyId,
            );
            const legacy = inspectAndBackupLegacyLocalStorage();
            if (legacy) {
              setLegacyMigration(legacy);
            }
          }
          await loadSnapshot(activeToken, boot.activeCompanyId);
        } else {
          workspaceLoadedRef.current = false;
          setDb(EMPTY_WORKSPACE);
          if (typeof window !== 'undefined') {
            window.localStorage.removeItem(ACTIVE_COMPANY_STORAGE_KEY);
          }
        }

        return boot;
      } catch (err) {
        if (seq !== syncSeqRef.current) return null;
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to connect to the ERP backend or database.',
        );
        return null;
      } finally {
        if (seq === syncSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [authedApiRequest, clearSessionState, loadSnapshot],
  );

  const refreshAll = useCallback(
    async (preferredCompanyId?: string | null) => {
      return syncSession(undefined, preferredCompanyId);
    },
    [syncSession],
  );

  useEffect(() => {
    void refreshAll();
    if (
      getBrowserPublicConfig().authMode === 'disabled' ||
      !isSupabaseConfiguredInBrowser()
    ) {
      return;
    }
    const supabase = createClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (event: AuthChangeEvent, session: Session | null) => {
        if (event === 'SIGNED_OUT' || !session?.access_token) {
          if (typeof window !== 'undefined') {
            window.localStorage.removeItem(ACTIVE_COMPANY_STORAGE_KEY);
          }
          clearSessionState();
          setLoading(false);
          return;
        }

        accessTokenRef.current = session.access_token;
        setAccessToken(session.access_token);

        if (event === 'PASSWORD_RECOVERY') {
          return;
        }

        const incomingUserId = session.user?.id ?? null;
        const userChanged =
          Boolean(incomingUserId) &&
          currentUserIdRef.current !== incomingUserId;
        const needsBootstrap =
          event === 'SIGNED_IN' ||
          userChanged ||
          !bootstrapRef.current ||
          (Boolean(bootstrapRef.current.activeCompanyId) &&
            !workspaceLoadedRef.current);

        if (needsBootstrap) {
          void syncSession(session);
        }
      },
    );
    return () => subscription.unsubscribe();
  }, [clearSessionState, refreshAll, syncSession]);

  const refreshWorkspace = useCallback(async () => {
    const token = accessTokenRef.current ?? accessToken;
    const companyId = activeCompanyIdRef.current ?? activeCompanyId;
    if (!companyId || (authModeRef.current !== 'disabled' && !token)) {
      await refreshAll();
      return;
    }
    await loadSnapshot(authModeRef.current === 'disabled' ? null : token, companyId);
  }, [accessToken, activeCompanyId, loadSnapshot, refreshAll]);

  const requireAuth = useCallback(() => {
    const token =
      authModeRef.current === 'disabled'
        ? null
        : (accessTokenRef.current ?? accessToken);
    const companyId = activeCompanyIdRef.current ?? activeCompanyId;
    if (!companyId || (authModeRef.current !== 'disabled' && !token)) {
      throw new Error('Active company workspace session is required.');
    }
    return { accessToken: token, companyId };
  }, [accessToken, activeCompanyId]);

  const switchCompany = useCallback(
    async (companyId: string) => {
      if (authModeRef.current === 'disabled') {
        const message =
          'Company switching is disabled in temporary direct-access development mode.';
        pushToast({
          type: 'error',
          title: 'Workspace switch disabled',
          description: message,
        });
        throw new Error(message);
      }
      const token = accessTokenRef.current ?? accessToken;
      if (!token) {
        throw new Error('Authentication session is required.');
      }
      const allowed = bootstrapRef.current?.companies.some(
        (c) => c.companyId === companyId,
      );
      if (bootstrapRef.current && !allowed) {
        const message = 'You are not authorized to access that company workspace.';
        pushToast({ type: 'error', title: 'Workspace switch blocked', description: message });
        throw new Error(message);
      }

      const prevCompanyId = activeCompanyIdRef.current;
      setLoading(true);
      setError(null);
      try {
        await loadSnapshot(token, companyId);
        activeCompanyIdRef.current = companyId;
        setActiveCompanyId(companyId);
        setBootstrap((prev) =>
          prev ? { ...prev, activeCompanyId: companyId } : prev,
        );
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(ACTIVE_COMPANY_STORAGE_KEY, companyId);
        }
      } catch (err) {
        activeCompanyIdRef.current = prevCompanyId;
        const message =
          err instanceof Error ? err.message : 'Unable to switch company workspace.';
        pushToast({
          type: 'error',
          title: 'Workspace switch failed',
          description: message,
        });
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [accessToken, loadSnapshot, pushToast],
  );

  const signOut = useCallback(async () => {
    clearSessionState();
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(ACTIVE_COMPANY_STORAGE_KEY);
    }
    if (isSupabaseConfiguredInBrowser()) {
      try {
        const supabase = createClient();
        await supabase.auth.signOut();
      } catch {
        // Proceed to login even if remote revocation fails
      }
    }
    if (typeof window !== 'undefined') {
      window.location.href = '/login';
    }
  }, [clearSessionState]);

  const completeOnboarding: ErpContextValue['completeOnboarding'] = useCallback(
    async (input) => {
      const token = authModeRef.current === 'disabled' ? null : accessToken;
      if (authModeRef.current !== 'disabled' && !token) {
        throw new Error('Authentication session expired. Please sign in again.');
      }
      const boot = await apiRequest<AuthSessionBootstrap>('/auth/onboarding', {
        method: 'POST',
        accessToken: token,
        body: input,
      });
      bootstrapRef.current = boot;
      activeCompanyIdRef.current = boot.activeCompanyId;
      setBootstrap(boot);
      setActiveCompanyId(boot.activeCompanyId);
      if (boot.activeCompanyId) {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(
            ACTIVE_COMPANY_STORAGE_KEY,
            boot.activeCompanyId,
          );
          const legacy = inspectAndBackupLegacyLocalStorage();
          if (legacy) setLegacyMigration(legacy);
        }
        await loadSnapshot(token, boot.activeCompanyId);
      }
      pushToast({
        type: 'success',
        title: 'Company workspace ready',
        description: `${input.companyName} created in PostgreSQL.`,
      });
    },
    [accessToken, loadSnapshot, pushToast],
  );

  const importLegacyRecords = useCallback(async () => {
    if (!legacyMigration) return;
    const auth = requireAuth();
    const res = await apiRequest<{
      importedCustomers: number;
      importedProducts: number;
      importedLeads: number;
    }>('/migration/localstorage', {
      method: 'POST',
      ...auth,
      body: {
        customers: legacyMigration.customers,
        leads: legacyMigration.leads,
        products: legacyMigration.products,
      },
    });
    markLegacyMigrationComplete('imported');
    setLegacyMigration(null);
    await loadSnapshot(auth.accessToken, auth.companyId);
    pushToast({
      type: 'success',
      title: 'Legacy LocalStorage migrated',
      description: `Imported ${res.importedCustomers} customers, ${res.importedProducts} products, and ${res.importedLeads} leads.`,
    });
  }, [legacyMigration, loadSnapshot, pushToast, requireAuth]);

  const dismissLegacyMigration = useCallback(() => {
    markLegacyMigrationComplete('dismissed');
    setLegacyMigration(null);
  }, []);

  const automationAlerts = useMemo(
    () => (activeCompanyId ? evaluateAutomationAlerts(db) : []),
    [activeCompanyId, db],
  );

  // Contacts
  const createContact: ErpContextValue['createContact'] = useCallback(
    async (input) => {
      const auth = requireAuth();
      const created = await apiRequest<Contact>('/contacts', {
        method: 'POST',
        ...auth,
        body: input,
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({
        type: 'success',
        title: 'Contact saved',
        description: created.fullName,
      });
      return created;
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const updateContact: ErpContextValue['updateContact'] = useCallback(
    async (contactId, input) => {
      const auth = requireAuth();
      await apiRequest(`/contacts/${contactId}`, {
        method: 'PATCH',
        ...auth,
        body: input,
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({ type: 'success', title: 'Contact updated' });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const deleteContact: ErpContextValue['deleteContact'] = useCallback(
    async (contactId) => {
      const auth = requireAuth();
      await apiRequest(`/contacts/${contactId}`, {
        method: 'DELETE',
        ...auth,
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({ type: 'info', title: 'Contact removed' });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const importContactsCsv: ErpContextValue['importContactsCsv'] = useCallback(
    async (csvText, overwriteManual = false) => {
      const auth = requireAuth();
      const res = await apiRequest<{
        importedCount: number;
        updatedCount: number;
        skippedCount: number;
        conflictCount: number;
      }>('/contacts/import-csv', {
        method: 'POST',
        ...auth,
        body: { csvText, overwriteManual },
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({
        type: 'success',
        title: 'CSV contacts imported',
        description: `${res.importedCount} created, ${res.updatedCount} updated, ${res.skippedCount} skipped.`,
      });
      return res;
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const convertContact: ErpContextValue['convertContact'] = useCallback(
    async (contactId, target) => {
      const auth = requireAuth();
      const res = await apiRequest<{ kind: 'customer' | 'lead'; id: string }>(
        `/contacts/${contactId}/convert/${target}`,
        { method: 'POST', ...auth },
      );
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({
        type: 'success',
        title:
          target === 'customer'
            ? 'Linked customer created'
            : 'Linked sales lead created',
      });
      return res;
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  // Leads & Follow-ups
  const addLead = useCallback(
    async (input: LeadInput) => {
      const auth = requireAuth();
      await apiRequest('/leads', { method: 'POST', ...auth, body: input });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({
        type: 'success',
        title: 'Lead created',
        description: `${input.company} added to ${input.status}.`,
      });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const updateLead = useCallback(
    async (leadId: string, input: Partial<LeadInput> & { archived?: boolean }) => {
      const auth = requireAuth();
      await apiRequest(`/leads/${leadId}`, {
        method: 'PATCH',
        ...auth,
        body: input,
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({ type: 'success', title: 'Lead updated' });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const moveLeadStage = useCallback(
    async (leadId: string, stage: LeadStage) => {
      const auth = requireAuth();
      await apiRequest(`/leads/${leadId}`, {
        method: 'PATCH',
        ...auth,
        body: { status: stage },
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({
        type: 'info',
        title: 'Pipeline stage updated',
        description: `Moved to ${stage}.`,
      });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const archiveLead = useCallback(
    async (leadId: string, archived: boolean) => {
      const auth = requireAuth();
      await apiRequest(`/leads/${leadId}`, {
        method: 'PATCH',
        ...auth,
        body: { archived },
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({
        type: 'info',
        title: archived ? 'Lead archived' : 'Lead restored',
      });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const deleteLead = useCallback(
    async (leadId: string) => {
      const auth = requireAuth();
      await apiRequest(`/leads/${leadId}`, { method: 'DELETE', ...auth });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({ type: 'info', title: 'Lead deleted' });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const addFollowUpTask = useCallback(
    async (input: {
      leadId: string;
      title: string;
      dueDate: string;
      priority: TaskPriority;
      owner: string;
    }) => {
      const auth = requireAuth();
      await apiRequest(`/leads/${input.leadId}/follow-ups`, {
        method: 'POST',
        ...auth,
        body: {
          title: input.title,
          dueDate: input.dueDate,
          priority: input.priority,
          owner: input.owner,
        },
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({
        type: 'success',
        title: 'Follow-up scheduled',
        description: input.title,
      });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const toggleFollowUpTask = useCallback(
    async (taskId: string) => {
      const auth = requireAuth();
      await apiRequest(`/follow-ups/${taskId}/toggle`, {
        method: 'PATCH',
        ...auth,
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
    },
    [loadSnapshot, requireAuth],
  );

  const deleteFollowUpTask = useCallback(
    async (taskId: string) => {
      const auth = requireAuth();
      await apiRequest(`/follow-ups/${taskId}`, { method: 'DELETE', ...auth });
      await loadSnapshot(auth.accessToken, auth.companyId);
    },
    [loadSnapshot, requireAuth],
  );

  const convertLeadToCustomer = useCallback(
    async (leadId: string) => {
      const auth = requireAuth();
      const res = await apiRequest<{
        customerId: string;
        alreadyConverted: boolean;
      }>(`/leads/${leadId}/convert`, { method: 'POST', ...auth });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({
        type: res.alreadyConverted ? 'info' : 'success',
        title: res.alreadyConverted
          ? 'Already converted'
          : 'Converted to customer',
      });
      return res.customerId;
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  // Customers
  const addCustomer = useCallback(
    async (input: CustomerInput) => {
      const auth = requireAuth();
      await apiRequest('/customers', { method: 'POST', ...auth, body: input });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({
        type: 'success',
        title: 'Customer account created',
        description: input.companyName || input.name,
      });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const updateCustomer = useCallback(
    async (customerId: string, input: Partial<CustomerInput>) => {
      const auth = requireAuth();
      await apiRequest(`/customers/${customerId}`, {
        method: 'PATCH',
        ...auth,
        body: input,
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({ type: 'success', title: 'Customer updated' });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  // Products & Inventory
  const addProduct = useCallback(
    async (input: ProductInput) => {
      const auth = requireAuth();
      await apiRequest('/products', { method: 'POST', ...auth, body: input });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({
        type: 'success',
        title: 'Product added',
        description: `${input.sku} — ${input.name}`,
      });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const updateProduct = useCallback(
    async (
      productId: string,
      input: Partial<Omit<ProductInput, 'stockQuantity'>>,
    ) => {
      const auth = requireAuth();
      await apiRequest(`/products/${productId}`, {
        method: 'PATCH',
        ...auth,
        body: input,
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({ type: 'success', title: 'Product updated' });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const adjustProductStock = useCallback(
    async (input: {
      productId: string;
      type: StockAdjustmentType;
      quantityChange: number;
      reason: string;
      referenceId?: string | null;
    }): Promise<boolean> => {
      const auth = requireAuth();
      try {
        await apiRequest(`/products/${input.productId}/adjust-stock`, {
          method: 'POST',
          ...auth,
          body: {
            type: input.type,
            quantityChange: input.quantityChange,
            reason: input.reason,
            referenceId: input.referenceId,
          },
        });
        await loadSnapshot(auth.accessToken, auth.companyId);
        pushToast({ type: 'success', title: 'Inventory adjusted' });
        return true;
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Stock adjustment failed',
          description: err instanceof Error ? err.message : 'Conflict error',
        });
        return false;
      }
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  // Quotes & Orders
  const addQuote = useCallback(
    async (input: QuoteInput) => {
      const auth = requireAuth();
      await apiRequest('/quotes', { method: 'POST', ...auth, body: input });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({ type: 'success', title: 'Quote saved' });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const updateQuote = useCallback(
    async (quoteId: string, input: Partial<QuoteInput>) => {
      const auth = requireAuth();
      await apiRequest(`/quotes/${quoteId}`, {
        method: 'PATCH',
        ...auth,
        body: input,
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({ type: 'success', title: 'Quote updated' });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const setQuoteStatus = useCallback(
    async (quoteId: string, status: QuoteStatus) => {
      const auth = requireAuth();
      await apiRequest(`/quotes/${quoteId}/status`, {
        method: 'PATCH',
        ...auth,
        body: { status },
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({
        type: 'info',
        title: `Quote marked ${status}`,
      });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const deleteQuote = useCallback(
    async (quoteId: string) => {
      const auth = requireAuth();
      await apiRequest(`/quotes/${quoteId}`, { method: 'DELETE', ...auth });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({ type: 'info', title: 'Quote deleted' });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const convertQuoteToOrder = useCallback(
    async (quoteId: string): Promise<OrderCreationResult> => {
      const auth = requireAuth();
      try {
        const order = await apiRequest<{ id: string; orderNumber: string }>(
          `/quotes/${quoteId}/convert`,
          { method: 'POST', ...auth },
        );
        await loadSnapshot(auth.accessToken, auth.companyId);
        pushToast({
          type: 'success',
          title: 'Order created & stock allocated',
          description: `${order.orderNumber} allocated in PostgreSQL transaction.`,
        });
        return { ok: true, orderId: order.id };
      } catch (err) {
        if (
          err instanceof ApiClientError &&
          err.status === 409 &&
          Array.isArray(err.problem?.conflicts)
        ) {
          return {
            ok: false,
            conflicts: err.problem.conflicts as StockConflict[],
          };
        }
        pushToast({
          type: 'error',
          title: 'Order conversion failed',
          description: err instanceof Error ? err.message : 'Server error',
        });
        return { ok: false };
      }
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const createDirectOrder = useCallback(
    async (input: DirectOrderInput): Promise<OrderCreationResult> => {
      const auth = requireAuth();
      try {
        const order = await apiRequest<{ id: string; orderNumber: string }>(
          '/orders',
          { method: 'POST', ...auth, body: input },
        );
        await loadSnapshot(auth.accessToken, auth.companyId);
        pushToast({
          type: 'success',
          title: 'Sales order created',
          description: `${order.orderNumber} allocated inventory.`,
        });
        return { ok: true, orderId: order.id };
      } catch (err) {
        if (
          err instanceof ApiClientError &&
          err.status === 409 &&
          Array.isArray(err.problem?.conflicts)
        ) {
          return {
            ok: false,
            conflicts: err.problem.conflicts as StockConflict[],
          };
        }
        pushToast({
          type: 'error',
          title: 'Could not create order',
          description: err instanceof Error ? err.message : 'Server error',
        });
        return { ok: false };
      }
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const updateOrderStatus = useCallback(
    async (orderId: string, status: OrderStatus) => {
      const auth = requireAuth();
      await apiRequest(`/orders/${orderId}/status`, {
        method: 'PATCH',
        ...auth,
        body: { status },
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({
        type: status === 'Cancelled' ? 'info' : 'success',
        title: `Order marked ${status}`,
      });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const updateOrderDeliveryStatus = useCallback(
    async (orderId: string, deliveryStatus: DeliveryStatus) => {
      const auth = requireAuth();
      await apiRequest(`/orders/${orderId}/delivery`, {
        method: 'PATCH',
        ...auth,
        body: { deliveryStatus },
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({
        type: 'info',
        title: 'Delivery status updated',
        description: deliveryStatus,
      });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  // Invoices & Payments
  const createInvoiceFromOrder: ErpContextValue['createInvoiceFromOrder'] =
    useCallback(
      async (input) => {
        const auth = requireAuth();
        try {
          const inv = await apiRequest<{ id: string; invoiceNumber: string }>(
            `/invoices/from-order/${input.orderId}`,
            {
              method: 'POST',
              ...auth,
              body: {
                issueDate: input.issueDate,
                dueDate: input.dueDate,
                notes: input.notes,
              },
            },
          );
          await loadSnapshot(auth.accessToken, auth.companyId);
          pushToast({
            type: 'success',
            title: 'Invoice generated',
            description: inv.invoiceNumber,
          });
          return { ok: true, invoiceId: inv.id };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to generate invoice',
          };
        }
      },
      [loadSnapshot, pushToast, requireAuth],
    );

  const recordInvoicePayment: ErpContextValue['recordInvoicePayment'] =
    useCallback(
      async (invoiceId, input) => {
        const auth = requireAuth();
        try {
          const idempotencyKey =
            input.idempotencyKey ||
            `pay-${invoiceId}-${input.date}-${input.amount}-${input.method}-${input.reference || createId('p')}`;
          const { idempotencyKey: _ignored, ...payload } = input;
          await authedApiRequest(`/invoices/${invoiceId}/payments`, {
            method: 'POST',
            ...auth,
            idempotencyKey,
            body: payload,
          });
          await loadSnapshot(auth.accessToken, auth.companyId);
          pushToast({ type: 'success', title: 'Payment recorded' });
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error:
              err instanceof Error ? err.message : 'Failed to record payment',
          };
        }
      },
      [authedApiRequest, loadSnapshot, pushToast, requireAuth],
    );

  const downloadQuotePdf = useCallback(
    async (quoteId: string, quoteNumber: string) => {
      const auth = requireAuth();
      await apiDownloadBlob(`/quotes/${quoteId}/pdf`, {
        ...auth,
        filename: `${quoteNumber}.pdf`,
      });
    },
    [requireAuth],
  );

  const downloadInvoicePdf = useCallback(
    async (invoiceId: string, invoiceNumber: string) => {
      const auth = requireAuth();
      await apiDownloadBlob(`/invoices/${invoiceId}/pdf`, {
        ...auth,
        filename: `${invoiceNumber}.pdf`,
      });
    },
    [requireAuth],
  );

  // Email
  const sendEmail: ErpContextValue['sendEmail'] = useCallback(
    async (input) => {
      const auth = requireAuth();
      const msg = await apiRequest<EmailMessageSummary>('/email/send', {
        method: 'POST',
        ...auth,
        body: {
          ...input,
          contactId: input.contactId ?? undefined,
          customerId: input.customerId ?? undefined,
          leadId: input.leadId ?? undefined,
          quoteId: input.quoteId ?? undefined,
          orderId: input.orderId ?? undefined,
          invoiceId: input.invoiceId ?? undefined,
          attachmentId: input.attachmentId ?? undefined,
        },
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({
        type: msg.status === 'FAILED' ? 'error' : 'success',
        title:
          msg.status === 'SCHEDULED'
            ? 'Email scheduled'
            : msg.status === 'SENT'
              ? 'Email delivered'
              : msg.status === 'QUEUED' || msg.status === 'SENDING'
                ? 'Email queued for delivery'
                : msg.status === 'DRAFT'
                  ? 'Email draft saved'
                  : 'Email delivery failed',
        description:
          msg.status === 'FAILED'
            ? msg.lastError ?? 'Delivery error'
            : `To ${msg.toEmail} via ${msg.provider}`,
      });
      return msg;
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const retryEmail = useCallback(
    async (emailId: string) => {
      const auth = requireAuth();
      const msg = await authedApiRequest<EmailMessageSummary>(
        `/email/messages/${emailId}/retry`,
        { method: 'POST', ...auth },
      );
      await loadSnapshot(auth.accessToken, auth.companyId);
      const isSuccess =
        msg.status === 'SENT' ||
        msg.status === 'QUEUED' ||
        msg.status === 'SCHEDULED' ||
        msg.status === 'SENDING';
      pushToast({
        type: isSuccess ? 'success' : 'error',
        title:
          msg.status === 'SENT'
            ? 'Email retry succeeded'
            : isSuccess
              ? 'Email queued for retry'
              : 'Retry failed',
        description: msg.lastError ?? undefined,
      });
    },
    [authedApiRequest, loadSnapshot, pushToast, requireAuth],
  );

  const saveEmailTemplate = useCallback(
    async (input: {
      id?: string;
      key?: string;
      name: string;
      category: EmailTemplate['category'];
      subject: string;
      bodyText: string;
      active?: boolean;
    }) => {
      const auth = requireAuth();
      await apiRequest('/email/templates', {
        method: 'POST',
        ...auth,
        body: input,
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({ type: 'success', title: 'Email template saved' });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  // Settings, Automation & Team
  const updateCompanySettings: ErpContextValue['updateCompanySettings'] =
    useCallback(
      async (input) => {
        const auth = requireAuth();
        await authedApiRequest('/settings', {
          method: 'PATCH',
          ...auth,
          body: input,
        });
        const snapshot = await loadSnapshot(auth.accessToken, auth.companyId);
        setBootstrap((prev) =>
          prev
            ? {
                ...prev,
                companies: prev.companies.map((c) =>
                  c.companyId === auth.companyId
                    ? {
                        ...c,
                        name: snapshot.settings.companyName || c.name,
                        currency: snapshot.settings.currency || c.currency,
                        timezone: snapshot.settings.timezone || c.timezone,
                      }
                    : c,
                ),
              }
            : prev,
        );
        pushToast({ type: 'success', title: 'Company settings saved' });
      },
      [authedApiRequest, loadSnapshot, pushToast, requireAuth],
    );

  const updateAutomationConfig = useCallback(
    async (
      input: Partial<AutomationConfig> & { confirmAutoEmailConsent?: boolean },
    ) => {
      const auth = requireAuth();
      await apiRequest('/automation/config', {
        method: 'PATCH',
        ...auth,
        body: input,
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({ type: 'success', title: 'Automation rules updated' });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const runAutomationNow = useCallback(async () => {
    const auth = requireAuth();
    const res = await apiRequest<{
      evaluatedAlerts: number;
      newlyQueuedJobs: number;
    }>('/automation/run', { method: 'POST', ...auth });
    await loadSnapshot(auth.accessToken, auth.companyId);
    pushToast({
      type: 'success',
      title: 'Automation cycle executed',
      description: `${res.evaluatedAlerts} alerts checked, ${res.newlyQueuedJobs} jobs queued.`,
    });
  }, [loadSnapshot, pushToast, requireAuth]);

  const inviteTeamMember = useCallback(
    async (input: {
      email: string;
      fullName?: string;
      roleName: SystemRoleName;
    }) => {
      const auth = requireAuth();
      await apiRequest('/team/invite', {
        method: 'POST',
        ...auth,
        body: input,
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({
        type: 'success',
        title: 'Team member invited',
        description: `${input.email} (${input.roleName})`,
      });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const updateTeamMemberRole = useCallback(
    async (membershipId: string, roleName: SystemRoleName) => {
      const auth = requireAuth();
      await apiRequest(`/team/${membershipId}/role`, {
        method: 'PATCH',
        ...auth,
        body: { roleName },
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({ type: 'success', title: `Role updated to ${roleName}` });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const removeTeamMember = useCallback(
    async (membershipId: string) => {
      const auth = requireAuth();
      await apiRequest(`/team/${membershipId}`, {
        method: 'DELETE',
        ...auth,
      });
      await loadSnapshot(auth.accessToken, auth.companyId);
      pushToast({ type: 'info', title: 'Team member removed' });
    },
    [loadSnapshot, pushToast, requireAuth],
  );

  const value = useMemo<ErpContextValue>(
    () => ({
      authMode,
      loading,
      error,
      bootstrap,
      accessToken,
      activeCompanyId,
      db,
      currency: db.settings.currency || 'USD',
      timezone: db.settings.timezone || 'UTC',
      automationAlerts,
      toasts,
      legacyMigration,
      emailComposerPrefill,
      pushToast,
      dismissToast,
      refreshAll,
      syncSession,
      refreshWorkspace,
      switchCompany,
      signOut,
      completeOnboarding,
      importLegacyRecords,
      dismissLegacyMigration,
      openEmailComposer: setEmailComposerPrefill,
      closeEmailComposer: () => setEmailComposerPrefill(null),
      createContact,
      updateContact,
      deleteContact,
      importContactsCsv,
      convertContact,
      addLead,
      updateLead,
      moveLeadStage,
      archiveLead,
      deleteLead,
      addFollowUpTask,
      toggleFollowUpTask,
      deleteFollowUpTask,
      convertLeadToCustomer,
      addCustomer,
      updateCustomer,
      addProduct,
      updateProduct,
      adjustProductStock,
      addQuote,
      updateQuote,
      setQuoteStatus,
      deleteQuote,
      convertQuoteToOrder,
      createDirectOrder,
      updateOrderStatus,
      updateOrderDeliveryStatus,
      createInvoiceFromOrder,
      recordInvoicePayment,
      downloadQuotePdf,
      downloadInvoicePdf,
      sendEmail,
      retryEmail,
      saveEmailTemplate,
      updateCompanySettings,
      updateAutomationConfig,
      runAutomationNow,
      inviteTeamMember,
      updateTeamMemberRole,
      removeTeamMember,
    }),
    [
      accessToken,
      activeCompanyId,
      addCustomer,
      addFollowUpTask,
      addLead,
      addProduct,
      addQuote,
      adjustProductStock,
      archiveLead,
      authMode,
      automationAlerts,
      bootstrap,
      completeOnboarding,
      convertContact,
      convertLeadToCustomer,
      convertQuoteToOrder,
      createContact,
      createDirectOrder,
      createInvoiceFromOrder,
      db,
      deleteContact,
      deleteFollowUpTask,
      deleteLead,
      deleteQuote,
      dismissLegacyMigration,
      dismissToast,
      downloadInvoicePdf,
      downloadQuotePdf,
      emailComposerPrefill,
      error,
      importContactsCsv,
      importLegacyRecords,
      inviteTeamMember,
      legacyMigration,
      loading,
      moveLeadStage,
      pushToast,
      recordInvoicePayment,
      refreshAll,
      refreshWorkspace,
      removeTeamMember,
      retryEmail,
      runAutomationNow,
      saveEmailTemplate,
      sendEmail,
      setQuoteStatus,
      signOut,
      switchCompany,
      syncSession,
      toasts,
      toggleFollowUpTask,
      updateAutomationConfig,
      updateCompanySettings,
      updateContact,
      updateCustomer,
      updateLead,
      updateOrderDeliveryStatus,
      updateOrderStatus,
      updateProduct,
      updateQuote,
      updateTeamMemberRole,
    ],
  );

  return <ErpContext.Provider value={value}>{children}</ErpContext.Provider>;
}
