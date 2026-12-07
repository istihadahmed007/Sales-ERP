'use client';

import type { ReactNode } from 'react';
import type {
  DeliveryStatus,
  EmailDeliveryStatus,
  InvoiceStatus,
  LeadStage,
  OrderStatus,
  PaymentStatus,
  QuoteStatus,
  SystemRoleName,
  TaskPriority,
} from '@salesflow/shared-types';

type BadgeTone =
  | 'slate'
  | 'lavender'
  | 'indigo'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'violet';

const TONE_CLASSES: Record<BadgeTone, string> = {
  slate: 'bg-[#f4f4fa] text-[#52536b] border-[#e5e4f3]',
  lavender: 'bg-lavender-50 text-lavender-700 border-lavender-200',
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  rose: 'bg-rose-50 text-rose-700 border-rose-200',
  violet: 'bg-violet-50 text-violet-700 border-violet-200',
};

export function Badge({
  children,
  tone = 'slate',
  className = '',
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

const LEAD_STAGE_TONE: Record<LeadStage, BadgeTone> = {
  New: 'lavender',
  Contacted: 'indigo',
  Qualified: 'violet',
  Proposal: 'amber',
  Negotiation: 'amber',
  Won: 'emerald',
  Lost: 'rose',
};

export function LeadStageBadge({ stage }: { stage: LeadStage }) {
  return <Badge tone={LEAD_STAGE_TONE[stage]}>{stage}</Badge>;
}

const PRIORITY_TONE: Record<TaskPriority, BadgeTone> = {
  Low: 'slate',
  Medium: 'lavender',
  High: 'amber',
  Urgent: 'rose',
};

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  return <Badge tone={PRIORITY_TONE[priority]}>{priority}</Badge>;
}

const QUOTE_STATUS_TONE: Record<QuoteStatus, BadgeTone> = {
  Draft: 'slate',
  Sent: 'lavender',
  Accepted: 'emerald',
  Rejected: 'rose',
  Expired: 'amber',
};

export function QuoteStatusBadge({ status }: { status: QuoteStatus }) {
  return <Badge tone={QUOTE_STATUS_TONE[status]}>{status}</Badge>;
}

const ORDER_STATUS_TONE: Record<OrderStatus, BadgeTone> = {
  Pending: 'amber',
  Confirmed: 'lavender',
  Processing: 'indigo',
  Fulfilled: 'emerald',
  Cancelled: 'rose',
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge tone={ORDER_STATUS_TONE[status]}>{status}</Badge>;
}

const PAYMENT_STATUS_TONE: Record<PaymentStatus, BadgeTone> = {
  Unpaid: 'rose',
  'Partially Paid': 'amber',
  Paid: 'emerald',
};

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return <Badge tone={PAYMENT_STATUS_TONE[status]}>{status}</Badge>;
}

const DELIVERY_STATUS_TONE: Record<DeliveryStatus, BadgeTone> = {
  'Not Shipped': 'slate',
  'Picking & Packing': 'amber',
  'In Transit': 'lavender',
  Delivered: 'emerald',
};

export function DeliveryStatusBadge({ status }: { status: DeliveryStatus }) {
  return <Badge tone={DELIVERY_STATUS_TONE[status]}>{status}</Badge>;
}

const INVOICE_STATUS_TONE: Record<InvoiceStatus, BadgeTone> = {
  Draft: 'slate',
  Unpaid: 'lavender',
  'Partially Paid': 'amber',
  Paid: 'emerald',
  Overdue: 'rose',
};

export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
  return <Badge tone={INVOICE_STATUS_TONE[status]}>{status}</Badge>;
}

const EMAIL_STATUS_TONE: Record<EmailDeliveryStatus, BadgeTone> = {
  DRAFT: 'slate',
  SCHEDULED: 'indigo',
  QUEUED: 'lavender',
  SENDING: 'amber',
  SENT: 'emerald',
  FAILED: 'rose',
  CANCELLED: 'slate',
};

export function EmailStatusBadge({ status }: { status: EmailDeliveryStatus }) {
  return <Badge tone={EMAIL_STATUS_TONE[status]}>{status}</Badge>;
}

const ROLE_TONE: Record<SystemRoleName, BadgeTone> = {
  Owner: 'violet',
  Admin: 'indigo',
  Sales: 'lavender',
  Inventory: 'amber',
  Accountant: 'emerald',
};

export function RoleBadge({ role }: { role: SystemRoleName }) {
  return <Badge tone={ROLE_TONE[role] ?? 'slate'}>{role}</Badge>;
}
