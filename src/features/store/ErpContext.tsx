import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { erpRepository } from '../../data/repository';
import type {
  ActivityLogItem,
  Customer,
  DeliveryStatus,
  ErpDatabase,
  ErpSettings,
  FollowUpTask,
  Invoice,
  Lead,
  LeadStage,
  OrderStatus,
  Product,
  Quote,
  QuoteStatus,
  SalesOrder,
  StockAdjustment,
  StockAdjustmentType,
  TaskPriority,
} from '../../types/erp';
import { addDaysISO, getDueDaysForTerms, todayISO } from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import {
  createId,
  getNextAccountCode,
  getNextDocumentNumber,
} from '../../utils/id';
import { evaluateAutomationAlerts } from '../automation/automationEngine';
import {
  applyPaymentToInvoice,
  deriveInvoiceStatus,
  type PaymentInput,
} from '../invoices/invoiceService';
import {
  applyOrderCancellationRestock,
  applyOrderInventoryAllocation,
  checkStockAvailability,
} from '../orders/orderService';
import { calculateQuoteTotals } from '../quotes/quoteMath';
import {
  ErpContext,
  type CustomerInput,
  type DirectOrderInput,
  type ErpContextValue,
  type LeadInput,
  type OrderCreationResult,
  type ProductInput,
  type QuoteInput,
  type ToastMessage,
} from './useErp';

function makeActivity(
  entityType: ActivityLogItem['entityType'],
  entityId: string,
  title: string,
  description: string,
  actor: string,
  customerId: string | null = null,
): ActivityLogItem {
  return {
    id: createId('act'),
    entityType,
    entityId,
    customerId,
    title,
    description,
    actor,
    createdAt: new Date().toISOString(),
  };
}

export function ErpProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<ErpDatabase>(() => erpRepository.load());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    erpRepository.save(db);
  }, [db]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      const id = createId('toast');
      setToasts((prev) => [...prev, { ...toast, id }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    [],
  );

  const automationAlerts = useMemo(() => evaluateAutomationAlerts(db), [db]);

  const addLead = useCallback(
    (input: LeadInput): Lead => {
      const now = new Date().toISOString();
      const lead: Lead = {
        id: createId('lead'),
        name: input.name.trim(),
        company: input.company.trim(),
        email: input.email.trim(),
        phone: input.phone.trim(),
        source: input.source,
        owner: input.owner,
        estimatedValue: Number(input.estimatedValue) || 0,
        expectedCloseDate: input.expectedCloseDate,
        status: input.status,
        notes: input.notes.trim(),
        nextFollowUp: input.nextFollowUp,
        customerId: input.customerId ?? null,
        archived: false,
        lastActivityAt: now,
        createdAt: now,
        updatedAt: now,
      };
      setDb((prev) => ({
        ...prev,
        leads: [lead, ...prev.leads],
        activities: [
          makeActivity(
            'lead',
            lead.id,
            `Lead added: ${lead.company}`,
            `${lead.name} assigned to ${lead.owner} (${formatCurrency(lead.estimatedValue)}).`,
            prev.settings.currentUser,
            lead.customerId,
          ),
          ...prev.activities,
        ],
      }));
      pushToast({
        type: 'success',
        title: 'Lead created',
        description: `${lead.company} added to ${lead.status}.`,
      });
      return lead;
    },
    [pushToast],
  );

  const updateLead = useCallback(
    (leadId: string, input: Partial<LeadInput>) => {
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.leads.find((l) => l.id === leadId);
        if (!existing) return prev;
        const updated: Lead = {
          ...existing,
          ...input,
          name: input.name !== undefined ? input.name.trim() : existing.name,
          company: input.company !== undefined ? input.company.trim() : existing.company,
          email: input.email !== undefined ? input.email.trim() : existing.email,
          phone: input.phone !== undefined ? input.phone.trim() : existing.phone,
          notes: input.notes !== undefined ? input.notes.trim() : existing.notes,
          lastActivityAt: now,
          updatedAt: now,
        };
        return {
          ...prev,
          leads: prev.leads.map((l) => (l.id === leadId ? updated : l)),
          activities: [
            makeActivity(
              'lead',
              leadId,
              `Lead updated: ${updated.company}`,
              `Details updated (${updated.status}, ${formatCurrency(updated.estimatedValue)}).`,
              prev.settings.currentUser,
              updated.customerId,
            ),
            ...prev.activities,
          ],
        };
      });
      pushToast({ type: 'success', title: 'Lead saved' });
    },
    [pushToast],
  );

  const moveLeadStage = useCallback(
    (leadId: string, stage: LeadStage) => {
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.leads.find((l) => l.id === leadId);
        if (!existing || existing.status === stage) return prev;
        const updated: Lead = {
          ...existing,
          status: stage,
          lastActivityAt: now,
          updatedAt: now,
        };
        return {
          ...prev,
          leads: prev.leads.map((l) => (l.id === leadId ? updated : l)),
          activities: [
            makeActivity(
              'lead',
              leadId,
              `Pipeline stage updated: ${updated.company}`,
              `Moved from ${existing.status} to ${stage}.`,
              prev.settings.currentUser,
              updated.customerId,
            ),
            ...prev.activities,
          ],
        };
      });
      pushToast({
        type: 'info',
        title: `Moved to ${stage}`,
      });
    },
    [pushToast],
  );

  const toggleArchiveLead = useCallback(
    (leadId: string, archived: boolean) => {
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.leads.find((l) => l.id === leadId);
        if (!existing) return prev;
        return {
          ...prev,
          leads: prev.leads.map((l) =>
            l.id === leadId ? { ...l, archived, updatedAt: now } : l,
          ),
          activities: [
            makeActivity(
              'lead',
              leadId,
              archived
                ? `Lead archived: ${existing.company}`
                : `Lead restored: ${existing.company}`,
              archived
                ? 'Moved out of active pipeline view.'
                : 'Restored to active pipeline.',
              prev.settings.currentUser,
              existing.customerId,
            ),
            ...prev.activities,
          ],
        };
      });
      pushToast({
        type: 'info',
        title: archived ? 'Lead archived' : 'Lead restored',
      });
    },
    [pushToast],
  );

  const convertLeadToCustomer = useCallback(
    (leadId: string): Customer | null => {
      let created: Customer | null = null;
      const now = new Date().toISOString();
      setDb((prev) => {
        const lead = prev.leads.find((l) => l.id === leadId);
        if (!lead) return prev;
        if (lead.customerId) {
          const existingCust = prev.customers.find((c) => c.id === lead.customerId);
          if (existingCust) {
            created = existingCust;
            return prev;
          }
        }
        const customer: Customer = {
          id: createId('cust'),
          accountCode: getNextAccountCode(prev.customers.map((c) => c.accountCode)),
          type: lead.company.trim() ? 'company' : 'individual',
          name: lead.name,
          companyName: lead.company,
          email: lead.email,
          phone: lead.phone,
          billingAddress: '',
          shippingAddress: '',
          paymentTerms: 'Net 30',
          taxExempt: false,
          assignedRep: lead.owner,
          status: 'Active',
          notes: lead.notes
            ? `Converted from lead. ${lead.notes}`
            : 'Converted from sales pipeline lead.',
          createdAt: now,
          updatedAt: now,
        };
        created = customer;
        return {
          ...prev,
          customers: [customer, ...prev.customers],
          leads: prev.leads.map((l) =>
            l.id === leadId
              ? { ...l, customerId: customer.id, lastActivityAt: now, updatedAt: now }
              : l,
          ),
          activities: [
            makeActivity(
              'customer',
              customer.id,
              `Lead converted to customer: ${customer.companyName || customer.name}`,
              `Account ${customer.accountCode} created from pipeline lead.`,
              prev.settings.currentUser,
              customer.id,
            ),
            ...prev.activities,
          ],
        };
      });
      if (created) {
        pushToast({
          type: 'success',
          title: 'Customer profile ready',
          description: `${(created as Customer).companyName || (created as Customer).name} linked.`,
        });
      }
      return created;
    },
    [pushToast],
  );

  const addFollowUpTask = useCallback(
    (input: {
      leadId: string;
      title: string;
      dueDate: string;
      priority: TaskPriority;
      owner: string;
    }): FollowUpTask => {
      const now = new Date().toISOString();
      const task: FollowUpTask = {
        id: createId('task'),
        leadId: input.leadId,
        title: input.title.trim(),
        dueDate: input.dueDate,
        priority: input.priority,
        owner: input.owner,
        completed: false,
        completedAt: null,
        createdAt: now,
      };
      setDb((prev) => {
        const lead = prev.leads.find((l) => l.id === input.leadId);
        const nextDate =
          !lead?.nextFollowUp || input.dueDate < lead.nextFollowUp
            ? input.dueDate
            : lead.nextFollowUp;
        return {
          ...prev,
          followUps: [task, ...prev.followUps],
          leads: prev.leads.map((l) =>
            l.id === input.leadId
              ? {
                  ...l,
                  nextFollowUp: nextDate,
                  lastActivityAt: now,
                  updatedAt: now,
                }
              : l,
          ),
          activities: [
            makeActivity(
              'lead',
              input.leadId,
              `Follow-up scheduled for ${lead?.company ?? 'lead'}`,
              `${task.title} (due ${task.dueDate}, ${task.priority}).`,
              prev.settings.currentUser,
              lead?.customerId ?? null,
            ),
            ...prev.activities,
          ],
        };
      });
      pushToast({
        type: 'success',
        title: 'Follow-up scheduled',
        description: `Assigned to ${input.owner} for ${input.dueDate}.`,
      });
      return task;
    },
    [pushToast],
  );

  const toggleFollowUpTask = useCallback(
    (taskId: string) => {
      const now = new Date().toISOString();
      setDb((prev) => {
        const target = prev.followUps.find((t) => t.id === taskId);
        if (!target) return prev;
        const completed = !target.completed;
        const nextTasks = prev.followUps.map((t) =>
          t.id === taskId
            ? { ...t, completed, completedAt: completed ? now : null }
            : t,
        );
        const openLeadTasks = nextTasks
          .filter((t) => t.leadId === target.leadId && !t.completed)
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
        const lead = prev.leads.find((l) => l.id === target.leadId);
        return {
          ...prev,
          followUps: nextTasks,
          leads: prev.leads.map((l) =>
            l.id === target.leadId
              ? {
                  ...l,
                  nextFollowUp: openLeadTasks[0]?.dueDate ?? '',
                  lastActivityAt: now,
                  updatedAt: now,
                }
              : l,
          ),
          activities: [
            makeActivity(
              'lead',
              target.leadId,
              completed
                ? `Follow-up completed: ${target.title}`
                : `Follow-up reopened: ${target.title}`,
              `${lead?.company ?? 'Lead'} task updated.`,
              prev.settings.currentUser,
              lead?.customerId ?? null,
            ),
            ...prev.activities,
          ],
        };
      });
    },
    [],
  );

  const deleteFollowUpTask = useCallback((taskId: string) => {
    setDb((prev) => ({
      ...prev,
      followUps: prev.followUps.filter((t) => t.id !== taskId),
    }));
  }, []);

  const addCustomer = useCallback(
    (input: CustomerInput): Customer => {
      const now = new Date().toISOString();
      let created!: Customer;
      setDb((prev) => {
        const customer: Customer = {
          id: createId('cust'),
          accountCode: getNextAccountCode(prev.customers.map((c) => c.accountCode)),
          type: input.type,
          name: input.name.trim(),
          companyName: input.companyName.trim(),
          email: input.email.trim(),
          phone: input.phone.trim(),
          billingAddress: input.billingAddress.trim(),
          shippingAddress: input.shippingAddress.trim(),
          paymentTerms: input.paymentTerms,
          taxExempt: input.taxExempt,
          assignedRep: input.assignedRep,
          status: input.status,
          notes: input.notes.trim(),
          createdAt: now,
          updatedAt: now,
        };
        created = customer;
        return {
          ...prev,
          customers: [customer, ...prev.customers],
          activities: [
            makeActivity(
              'customer',
              customer.id,
              `Customer created: ${customer.companyName || customer.name}`,
              `Account ${customer.accountCode} (${customer.type}) added.`,
              prev.settings.currentUser,
              customer.id,
            ),
            ...prev.activities,
          ],
        };
      });
      pushToast({
        type: 'success',
        title: 'Customer created',
        description: `${input.companyName || input.name} added to directory.`,
      });
      return created;
    },
    [pushToast],
  );

  const updateCustomer = useCallback(
    (customerId: string, input: CustomerInput) => {
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.customers.find((c) => c.id === customerId);
        if (!existing) return prev;
        const updated: Customer = {
          ...existing,
          ...input,
          name: input.name.trim(),
          companyName: input.companyName.trim(),
          email: input.email.trim(),
          phone: input.phone.trim(),
          billingAddress: input.billingAddress.trim(),
          shippingAddress: input.shippingAddress.trim(),
          notes: input.notes.trim(),
          updatedAt: now,
        };
        return {
          ...prev,
          customers: prev.customers.map((c) => (c.id === customerId ? updated : c)),
          activities: [
            makeActivity(
              'customer',
              customerId,
              `Customer updated: ${updated.companyName || updated.name}`,
              'Contact details and account settings updated.',
              prev.settings.currentUser,
              customerId,
            ),
            ...prev.activities,
          ],
        };
      });
      pushToast({ type: 'success', title: 'Customer profile saved' });
    },
    [pushToast],
  );

  const addProduct = useCallback(
    (input: ProductInput): Product => {
      const now = new Date().toISOString();
      const product: Product = {
        id: createId('prod'),
        sku: input.sku.trim().toUpperCase(),
        name: input.name.trim(),
        category: input.category.trim(),
        unit: input.unit.trim(),
        unitPrice: Number(input.unitPrice),
        cost: Number(input.cost),
        stockQuantity: Math.max(0, Math.floor(Number(input.stockQuantity))),
        reorderLevel: Math.max(0, Math.floor(Number(input.reorderLevel))),
        active: input.active,
        updatedAt: now,
      };
      setDb((prev) => {
        const initialAdjustment: StockAdjustment = {
          id: createId('adj'),
          productId: product.id,
          sku: product.sku,
          productName: product.name,
          type: 'Initial',
          quantityChange: product.stockQuantity,
          previousQuantity: 0,
          newQuantity: product.stockQuantity,
          reason: 'Initial catalog opening stock',
          referenceId: null,
          performedBy: prev.settings.currentUser,
          createdAt: now,
        };
        return {
          ...prev,
          products: [product, ...prev.products],
          stockAdjustments: [initialAdjustment, ...prev.stockAdjustments],
          activities: [
            makeActivity(
              'inventory',
              product.id,
              `Product added: ${product.sku}`,
              `${product.name} added with ${product.stockQuantity} ${product.unit} on hand.`,
              prev.settings.currentUser,
            ),
            ...prev.activities,
          ],
        };
      });
      pushToast({
        type: 'success',
        title: 'Product added',
        description: `${product.sku} — ${product.name}`,
      });
      return product;
    },
    [pushToast],
  );

  const updateProduct = useCallback(
    (productId: string, input: ProductInput) => {
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.products.find((p) => p.id === productId);
        if (!existing) return prev;
        const nextQty = Math.max(0, Math.floor(Number(input.stockQuantity)));
        const delta = nextQty - existing.stockQuantity;
        const nextAdjustments = [...prev.stockAdjustments];
        if (delta !== 0) {
          nextAdjustments.unshift({
            id: createId('adj'),
            productId,
            sku: input.sku.trim().toUpperCase(),
            productName: input.name.trim(),
            type: 'Manual Adjustment',
            quantityChange: delta,
            previousQuantity: existing.stockQuantity,
            newQuantity: nextQty,
            reason: 'Updated from product editor',
            referenceId: null,
            performedBy: prev.settings.currentUser,
            createdAt: now,
          });
        }
        return {
          ...prev,
          products: prev.products.map((p) =>
            p.id === productId
              ? {
                  ...p,
                  sku: input.sku.trim().toUpperCase(),
                  name: input.name.trim(),
                  category: input.category.trim(),
                  unit: input.unit.trim(),
                  unitPrice: Number(input.unitPrice),
                  cost: Number(input.cost),
                  stockQuantity: nextQty,
                  reorderLevel: Math.max(0, Math.floor(Number(input.reorderLevel))),
                  active: input.active,
                  updatedAt: now,
                }
              : p,
          ),
          stockAdjustments: nextAdjustments,
        };
      });
      pushToast({ type: 'success', title: 'Product updated' });
    },
    [pushToast],
  );

  const adjustStock = useCallback(
    (input: {
      productId: string;
      quantityChange: number;
      type: StockAdjustmentType;
      reason: string;
      referenceId?: string | null;
    }): { ok: boolean; error?: string } => {
      const product = db.products.find((p) => p.id === input.productId);
      if (!product) {
        return { ok: false, error: 'Product not found.' };
      }
      const nextQty = product.stockQuantity + input.quantityChange;
      if (nextQty < 0) {
        return {
          ok: false,
          error: `Adjustment would reduce stock below 0 (current stock: ${product.stockQuantity}).`,
        };
      }
      const now = new Date().toISOString();
      setDb((prev) => {
        const current = prev.products.find((p) => p.id === input.productId);
        if (!current) return prev;
        const newQuantity = current.stockQuantity + input.quantityChange;
        const adj: StockAdjustment = {
          id: createId('adj'),
          productId: current.id,
          sku: current.sku,
          productName: current.name,
          type: input.type,
          quantityChange: input.quantityChange,
          previousQuantity: current.stockQuantity,
          newQuantity,
          reason: input.reason.trim(),
          referenceId: input.referenceId ?? null,
          performedBy: prev.settings.currentUser,
          createdAt: now,
        };
        return {
          ...prev,
          products: prev.products.map((p) =>
            p.id === current.id
              ? { ...p, stockQuantity: newQuantity, updatedAt: now }
              : p,
          ),
          stockAdjustments: [adj, ...prev.stockAdjustments],
          activities: [
            makeActivity(
              'inventory',
              current.id,
              `Stock adjusted: ${current.sku} (${input.quantityChange >= 0 ? '+' : ''}${input.quantityChange})`,
              `${current.name}: ${current.stockQuantity} → ${newQuantity} (${input.reason}).`,
              prev.settings.currentUser,
            ),
            ...prev.activities,
          ],
        };
      });
      pushToast({
        type: 'success',
        title: 'Inventory updated',
        description: `${product.sku} adjusted by ${input.quantityChange >= 0 ? '+' : ''}${input.quantityChange}.`,
      });
      return { ok: true };
    },
    [db.products, pushToast],
  );

  const addQuote = useCallback(
    (input: QuoteInput): Quote => {
      const now = new Date().toISOString();
      const totals = calculateQuoteTotals(
        input.lineItems,
        input.discountPercent,
        input.taxRate,
      );
      const quote: Quote = {
        id: createId('quote'),
        quoteNumber: input.quoteNumber.trim(),
        customerId: input.customerId,
        leadId: input.leadId ?? null,
        owner: input.owner,
        issueDate: input.issueDate,
        expiryDate: input.expiryDate,
        status: input.status,
        lineItems: input.lineItems,
        ...totals,
        discountPercent: input.discountPercent,
        taxRate: input.taxRate,
        notes: input.notes.trim(),
        convertedOrderId: null,
        createdAt: now,
        updatedAt: now,
      };
      setDb((prev) => {
        const customer = prev.customers.find((c) => c.id === quote.customerId);
        const custName = customer ? customer.companyName || customer.name : 'Customer';
        const exceedsThreshold =
          prev.settings.automation.enableHighDiscountManagerAlert &&
          quote.discountPercent > prev.settings.automation.quoteDiscountThresholdPercent;
        return {
          ...prev,
          quotes: [quote, ...prev.quotes],
          activities: [
            makeActivity(
              'quote',
              quote.id,
              `Quote ${quote.quoteNumber} created (${quote.status})`,
              `${custName} • ${formatCurrency(quote.total)}${
                exceedsThreshold
                  ? ` • Discount (${quote.discountPercent}%) flagged for manager review`
                  : ''
              }`,
              prev.settings.currentUser,
              quote.customerId,
            ),
            ...prev.activities,
          ],
        };
      });
      pushToast({
        type: 'success',
        title: `Quote ${quote.quoteNumber} saved`,
        description: `Total: ${formatCurrency(totals.total)}`,
      });
      return quote;
    },
    [pushToast],
  );

  const updateQuote = useCallback(
    (quoteId: string, input: QuoteInput) => {
      const now = new Date().toISOString();
      const totals = calculateQuoteTotals(
        input.lineItems,
        input.discountPercent,
        input.taxRate,
      );
      setDb((prev) => {
        const existing = prev.quotes.find((q) => q.id === quoteId);
        if (!existing) return prev;
        const updated: Quote = {
          ...existing,
          quoteNumber: input.quoteNumber.trim(),
          customerId: input.customerId,
          leadId: input.leadId ?? existing.leadId,
          owner: input.owner,
          issueDate: input.issueDate,
          expiryDate: input.expiryDate,
          status: input.status,
          lineItems: input.lineItems,
          ...totals,
          discountPercent: input.discountPercent,
          taxRate: input.taxRate,
          notes: input.notes.trim(),
          updatedAt: now,
        };
        return {
          ...prev,
          quotes: prev.quotes.map((q) => (q.id === quoteId ? updated : q)),
          activities: [
            makeActivity(
              'quote',
              quoteId,
              `Quote ${updated.quoteNumber} updated`,
              `Status: ${updated.status} • Total: ${formatCurrency(updated.total)}.`,
              prev.settings.currentUser,
              updated.customerId,
            ),
            ...prev.activities,
          ],
        };
      });
      pushToast({ type: 'success', title: 'Quote updated' });
    },
    [pushToast],
  );

  const updateQuoteStatus = useCallback(
    (quoteId: string, status: QuoteStatus) => {
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.quotes.find((q) => q.id === quoteId);
        if (!existing || existing.status === status) return prev;
        return {
          ...prev,
          quotes: prev.quotes.map((q) =>
            q.id === quoteId ? { ...q, status, updatedAt: now } : q,
          ),
          activities: [
            makeActivity(
              'quote',
              quoteId,
              `Quote ${existing.quoteNumber} marked ${status}`,
              `Transitioned from ${existing.status} to ${status}.`,
              prev.settings.currentUser,
              existing.customerId,
            ),
            ...prev.activities,
          ],
        };
      });
      pushToast({ type: 'info', title: `Quote marked ${status}` });
    },
    [pushToast],
  );

  const convertQuoteToOrder = useCallback(
    (quoteId: string): OrderCreationResult => {
      const quote = db.quotes.find((q) => q.id === quoteId);
      if (!quote) {
        return { ok: false, conflicts: [], error: 'Quote not found.' };
      }
      if (quote.status !== 'Accepted') {
        return {
          ok: false,
          conflicts: [],
          error: 'Only Accepted quotes can be converted into a sales order.',
        };
      }
      if (quote.convertedOrderId) {
        return {
          ok: false,
          conflicts: [],
          error: 'This quote has already been converted to an order.',
        };
      }

      const stockCheck = checkStockAvailability(quote.lineItems, db.products);
      if (!stockCheck.ok) {
        return { ok: false, conflicts: stockCheck.conflicts };
      }

      const now = new Date().toISOString();
      const orderNumber = getNextDocumentNumber(
        'SO',
        db.orders.map((o) => o.orderNumber),
      );
      const newOrder: SalesOrder = {
        id: createId('ord'),
        orderNumber,
        customerId: quote.customerId,
        quoteId: quote.id,
        quoteNumber: quote.quoteNumber,
        owner: quote.owner,
        orderDate: todayISO(),
        status: 'Confirmed',
        paymentStatus: 'Unpaid',
        deliveryStatus: 'Not Shipped',
        lineItems: quote.lineItems.map((li) => ({ ...li })),
        subtotal: quote.subtotal,
        discountPercent: quote.discountPercent,
        discountAmount: quote.discountAmount,
        taxRate: quote.taxRate,
        taxAmount: quote.taxAmount,
        total: quote.total,
        notes: quote.notes,
        createdAt: now,
        updatedAt: now,
      };

      setDb((prev) => {
        const { updatedProducts, adjustments } = applyOrderInventoryAllocation(
          newOrder,
          prev.products,
          prev.settings.currentUser,
          now,
        );
        const customer = prev.customers.find((c) => c.id === newOrder.customerId);
        const custLabel = customer ? customer.companyName || customer.name : 'Customer';
        return {
          ...prev,
          orders: [newOrder, ...prev.orders],
          quotes: prev.quotes.map((q) =>
            q.id === quote.id
              ? { ...q, convertedOrderId: newOrder.id, updatedAt: now }
              : q,
          ),
          products: updatedProducts,
          stockAdjustments: [...adjustments, ...prev.stockAdjustments],
          activities: [
            makeActivity(
              'order',
              newOrder.id,
              `Order ${newOrder.orderNumber} created from ${quote.quoteNumber}`,
              `${custLabel} • ${formatCurrency(newOrder.total)} • Inventory allocated.`,
              prev.settings.currentUser,
              newOrder.customerId,
            ),
            ...prev.activities,
          ],
        };
      });

      pushToast({
        type: 'success',
        title: `Order ${orderNumber} created`,
        description: `Converted from ${quote.quoteNumber} and stock allocated.`,
      });
      return { ok: true, order: newOrder };
    },
    [db.orders, db.products, db.quotes, pushToast],
  );

  const createDirectOrder = useCallback(
    (input: DirectOrderInput): OrderCreationResult => {
      const stockCheck = checkStockAvailability(input.lineItems, db.products);
      if (!stockCheck.ok) {
        return { ok: false, conflicts: stockCheck.conflicts };
      }

      const now = new Date().toISOString();
      const totals = calculateQuoteTotals(
        input.lineItems,
        input.discountPercent,
        input.taxRate,
      );
      const orderNumber = getNextDocumentNumber(
        'SO',
        db.orders.map((o) => o.orderNumber),
      );
      const newOrder: SalesOrder = {
        id: createId('ord'),
        orderNumber,
        customerId: input.customerId,
        quoteId: null,
        quoteNumber: null,
        owner: input.owner,
        orderDate: input.orderDate,
        status: 'Confirmed',
        paymentStatus: 'Unpaid',
        deliveryStatus: 'Not Shipped',
        lineItems: input.lineItems,
        ...totals,
        discountPercent: input.discountPercent,
        taxRate: input.taxRate,
        notes: input.notes.trim(),
        createdAt: now,
        updatedAt: now,
      };

      setDb((prev) => {
        const { updatedProducts, adjustments } = applyOrderInventoryAllocation(
          newOrder,
          prev.products,
          prev.settings.currentUser,
          now,
        );
        const customer = prev.customers.find((c) => c.id === newOrder.customerId);
        const custLabel = customer ? customer.companyName || customer.name : 'Customer';
        return {
          ...prev,
          orders: [newOrder, ...prev.orders],
          products: updatedProducts,
          stockAdjustments: [...adjustments, ...prev.stockAdjustments],
          activities: [
            makeActivity(
              'order',
              newOrder.id,
              `Direct order ${newOrder.orderNumber} created`,
              `${custLabel} • ${formatCurrency(newOrder.total)} • Inventory allocated.`,
              prev.settings.currentUser,
              newOrder.customerId,
            ),
            ...prev.activities,
          ],
        };
      });

      pushToast({
        type: 'success',
        title: `Sales order ${orderNumber} created`,
        description: 'Stock allocated in inventory.',
      });
      return { ok: true, order: newOrder };
    },
    [db.orders, db.products, pushToast],
  );

  const updateOrderStatus = useCallback((orderId: string, status: OrderStatus) => {
    const now = new Date().toISOString();
    setDb((prev) => {
      const existing = prev.orders.find((o) => o.id === orderId);
      if (!existing || existing.status === status) return prev;
      return {
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId ? { ...o, status, updatedAt: now } : o,
        ),
        activities: [
          makeActivity(
            'order',
            orderId,
            `Order ${existing.orderNumber} marked ${status}`,
            `Order status updated from ${existing.status}.`,
            prev.settings.currentUser,
            existing.customerId,
          ),
          ...prev.activities,
        ],
      };
    });
    pushToast({ type: 'info', title: `Order status set to ${status}` });
  }, [pushToast]);

  const updateOrderDeliveryStatus = useCallback(
    (orderId: string, deliveryStatus: DeliveryStatus) => {
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.orders.find((o) => o.id === orderId);
        if (!existing || existing.deliveryStatus === deliveryStatus) return prev;
        const nextStatus: OrderStatus =
          deliveryStatus === 'Delivered' && existing.status !== 'Cancelled'
            ? 'Fulfilled'
            : existing.status;
        return {
          ...prev,
          orders: prev.orders.map((o) =>
            o.id === orderId
              ? { ...o, deliveryStatus, status: nextStatus, updatedAt: now }
              : o,
          ),
          activities: [
            makeActivity(
              'order',
              orderId,
              `Delivery updated: ${existing.orderNumber}`,
              `Shipment status set to ${deliveryStatus}.`,
              prev.settings.currentUser,
              existing.customerId,
            ),
            ...prev.activities,
          ],
        };
      });
      pushToast({ type: 'info', title: `Delivery set to ${deliveryStatus}` });
    },
    [pushToast],
  );

  const cancelOrder = useCallback(
    (orderId: string) => {
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.orders.find((o) => o.id === orderId);
        if (!existing || existing.status === 'Cancelled') return prev;
        const { updatedProducts, adjustments } = applyOrderCancellationRestock(
          existing,
          prev.products,
          prev.settings.currentUser,
          now,
        );
        return {
          ...prev,
          orders: prev.orders.map((o) =>
            o.id === orderId ? { ...o, status: 'Cancelled', updatedAt: now } : o,
          ),
          products: updatedProducts,
          stockAdjustments: [...adjustments, ...prev.stockAdjustments],
          activities: [
            makeActivity(
              'order',
              orderId,
              `Order ${existing.orderNumber} cancelled`,
              'Allocated inventory quantities returned to available stock.',
              prev.settings.currentUser,
              existing.customerId,
            ),
            ...prev.activities,
          ],
        };
      });
      pushToast({
        type: 'info',
        title: 'Order cancelled',
        description: 'Allocated inventory restored to stock.',
      });
    },
    [pushToast],
  );

  const createInvoiceFromOrder = useCallback(
    (input: {
      orderId: string;
      issueDate: string;
      dueDate: string;
      initialStatus: 'Draft' | 'Unpaid';
      notes?: string;
    }): { ok: boolean; invoice?: Invoice; error?: string } => {
      const order = db.orders.find((o) => o.id === input.orderId);
      if (!order) {
        return { ok: false, error: 'Selected sales order was not found.' };
      }
      if (order.status === 'Cancelled') {
        return { ok: false, error: 'Cannot create an invoice for a cancelled order.' };
      }
      const existingInvoice = db.invoices.find((inv) => inv.orderId === order.id);
      if (existingInvoice) {
        return {
          ok: false,
          error: `Order ${order.orderNumber} already has invoice ${existingInvoice.invoiceNumber}.`,
        };
      }

      const customer = db.customers.find((c) => c.id === order.customerId);
      const dueDate =
        input.dueDate ||
        addDaysISO(
          input.issueDate,
          getDueDaysForTerms(customer?.paymentTerms ?? 'Net 30'),
        );
      const now = new Date().toISOString();
      const invoiceNumber = getNextDocumentNumber(
        'INV',
        db.invoices.map((i) => i.invoiceNumber),
      );
      const draftInv: Invoice = {
        id: createId('inv'),
        invoiceNumber,
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerId: order.customerId,
        issueDate: input.issueDate,
        dueDate,
        status: input.initialStatus,
        lineItems: order.lineItems.map((li) => ({ ...li })),
        subtotal: order.subtotal,
        discountAmount: order.discountAmount,
        taxAmount: order.taxAmount,
        total: order.total,
        amountPaid: 0,
        balanceDue: order.total,
        payments: [],
        notes: (input.notes ?? '').trim(),
        createdAt: now,
        updatedAt: now,
      };
      const finalStatus = deriveInvoiceStatus(draftInv, todayISO());
      const invoice: Invoice = { ...draftInv, status: finalStatus };

      setDb((prev) => ({
        ...prev,
        invoices: [invoice, ...prev.invoices],
        activities: [
          makeActivity(
            'invoice',
            invoice.id,
            `Invoice ${invoice.invoiceNumber} created (${invoice.status})`,
            `Generated from ${order.orderNumber} for ${formatCurrency(invoice.total)}.`,
            prev.settings.currentUser,
            invoice.customerId,
          ),
          ...prev.activities,
        ],
      }));

      pushToast({
        type: 'success',
        title: `Invoice ${invoiceNumber} created`,
        description: `Status: ${invoice.status}`,
      });
      return { ok: true, invoice };
    },
    [db.customers, db.invoices, db.orders, pushToast],
  );

  const issueDraftInvoice = useCallback(
    (invoiceId: string) => {
      const now = new Date().toISOString();
      const today = todayISO();
      setDb((prev) => {
        const existing = prev.invoices.find((i) => i.id === invoiceId);
        if (!existing || existing.status !== 'Draft') return prev;
        const nextStatus = deriveInvoiceStatus(
          { ...existing, status: 'Unpaid' },
          today,
        );
        return {
          ...prev,
          invoices: prev.invoices.map((i) =>
            i.id === invoiceId
              ? { ...i, status: nextStatus, updatedAt: now }
              : i,
          ),
          activities: [
            makeActivity(
              'invoice',
              invoiceId,
              `Invoice ${existing.invoiceNumber} issued`,
              `Moved from Draft to ${nextStatus} (Due ${existing.dueDate}).`,
              prev.settings.currentUser,
              existing.customerId,
            ),
            ...prev.activities,
          ],
        };
      });
      pushToast({ type: 'success', title: 'Invoice issued' });
    },
    [pushToast],
  );

  const recordInvoicePayment = useCallback(
    (
      invoiceId: string,
      input: PaymentInput,
    ): { ok: boolean; error?: string } => {
      const target = db.invoices.find((i) => i.id === invoiceId);
      if (!target) {
        return { ok: false, error: 'Invoice not found.' };
      }
      if (target.balanceDue <= 0.005) {
        return { ok: false, error: 'This invoice is already paid in full.' };
      }
      const { updatedInvoice, orderPaymentStatus, payment } =
        applyPaymentToInvoice(
          target,
          input,
          db.settings.currentUser,
          todayISO(),
        );

      setDb((prev) => ({
        ...prev,
        invoices: prev.invoices.map((i) =>
          i.id === invoiceId ? updatedInvoice : i,
        ),
        orders: prev.orders.map((o) =>
          o.id === target.orderId
            ? { ...o, paymentStatus: orderPaymentStatus, updatedAt: payment.createdAt }
            : o,
        ),
        activities: [
          makeActivity(
            'invoice',
            invoiceId,
            `Payment recorded on ${target.invoiceNumber}`,
            `${formatCurrency(payment.amount)} via ${payment.method} (${payment.reference}) • Status: ${updatedInvoice.status}.`,
            prev.settings.currentUser,
            target.customerId,
          ),
          ...prev.activities,
        ],
      }));

      pushToast({
        type: 'success',
        title: 'Payment recorded',
        description: `${formatCurrency(payment.amount)} applied to ${target.invoiceNumber}.`,
      });
      return { ok: true };
    },
    [db.invoices, db.settings.currentUser, pushToast],
  );

  const updateSettings = useCallback(
    (nextSettings: ErpSettings) => {
      setDb((prev) => ({
        ...prev,
        settings: nextSettings,
        activities: [
          makeActivity(
            'system',
            'settings',
            'ERP & automation settings updated',
            `Discount alert: >${nextSettings.automation.quoteDiscountThresholdPercent}% • Stalled threshold: ${nextSettings.automation.stalledOpportunityDays}d • Reorder reminder: ${nextSettings.automation.customerReorderReminderDays}d.`,
            nextSettings.currentUser,
          ),
          ...prev.activities,
        ],
      }));
      pushToast({
        type: 'success',
        title: 'Settings saved',
        description: 'Automation thresholds updated immediately.',
      });
    },
    [pushToast],
  );

  const resetDemoData = useCallback(() => {
    const fresh = erpRepository.reset();
    setDb(fresh);
    pushToast({
      type: 'info',
      title: 'Sample data restored',
      description: 'All demo records have been reset to factory defaults.',
    });
  }, [pushToast]);

  const value = useMemo<ErpContextValue>(
    () => ({
      db,
      automationAlerts,
      toasts,
      pushToast,
      dismissToast,
      addLead,
      updateLead,
      moveLeadStage,
      toggleArchiveLead,
      convertLeadToCustomer,
      addFollowUpTask,
      toggleFollowUpTask,
      deleteFollowUpTask,
      addCustomer,
      updateCustomer,
      addProduct,
      updateProduct,
      adjustStock,
      addQuote,
      updateQuote,
      updateQuoteStatus,
      convertQuoteToOrder,
      createDirectOrder,
      updateOrderStatus,
      updateOrderDeliveryStatus,
      cancelOrder,
      createInvoiceFromOrder,
      issueDraftInvoice,
      recordInvoicePayment,
      updateSettings,
      resetDemoData,
    }),
    [
      db,
      automationAlerts,
      toasts,
      pushToast,
      dismissToast,
      addLead,
      updateLead,
      moveLeadStage,
      toggleArchiveLead,
      convertLeadToCustomer,
      addFollowUpTask,
      toggleFollowUpTask,
      deleteFollowUpTask,
      addCustomer,
      updateCustomer,
      addProduct,
      updateProduct,
      adjustStock,
      addQuote,
      updateQuote,
      updateQuoteStatus,
      convertQuoteToOrder,
      createDirectOrder,
      updateOrderStatus,
      updateOrderDeliveryStatus,
      cancelOrder,
      createInvoiceFromOrder,
      issueDraftInvoice,
      recordInvoicePayment,
      updateSettings,
      resetDemoData,
    ],
  );

  return <ErpContext.Provider value={value}>{children}</ErpContext.Provider>;
}
