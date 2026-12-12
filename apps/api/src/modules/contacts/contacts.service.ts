import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Contact, ContactSource } from '@salesflow/shared-types';
import {
  getPhoneMatchVariants,
  normalizeEmail,
  normalizePhone,
  todayISOInTimezone,
} from '../../common/utils/normalization.util';
import type { CompanyContext } from '../auth/auth.types';
import { deriveInvoiceStatus } from '../erp/erp-math';
import { PrismaService } from '../prisma/prisma.service';

export interface UpsertContactPayload {
  fullName: string;
  companyName?: string | null;
  jobTitle?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  googleResourceName?: string | null;
  googleEtag?: string | null;
  marketingOptIn?: boolean;
}

export interface UpsertContactResult {
  action: 'created' | 'updated' | 'skipped';
  contact: Contact;
  skippedManualFields: string[];
}

function serializeContact(row: {
  id: string;
  companyId: string;
  fullName: string;
  companyName: string | null;
  jobTitle: string | null;
  email: string | null;
  emailNormalized: string | null;
  phone: string | null;
  phoneNormalized: string | null;
  address: string | null;
  notes: string | null;
  source: ContactSource;
  googleResourceName: string | null;
  manuallyEditedFields: string[];
  marketingOptIn: boolean;
  unsubscribedAt: Date | null;
  lastSyncedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  customers?: Array<{ id: string }>;
  _count?: { leads: number };
}): Contact {
  return {
    id: row.id,
    companyId: row.companyId,
    fullName: row.fullName,
    companyName: row.companyName,
    jobTitle: row.jobTitle,
    email: row.email,
    emailNormalized: row.emailNormalized,
    phone: row.phone,
    phoneNormalized: row.phoneNormalized,
    address: row.address,
    notes: row.notes,
    source: row.source,
    googleResourceName: row.googleResourceName,
    manuallyEditedFields: row.manuallyEditedFields ?? [],
    marketingOptIn: row.marketingOptIn,
    unsubscribedAt: row.unsubscribedAt?.toISOString() ?? null,
    lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    linkedCustomerId: row.customers?.[0]?.id ?? null,
    linkedLeadCount: row._count?.leads ?? 0,
  };
}

function parseCsvRows(csvText: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let currentField = '';
  let currentRow: string[] = [];
  let inQuotes = false;

  const text = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim());
      if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }
  currentRow.push(currentField.trim());
  if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((vals) => {
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rec[h] = vals[idx] ?? '';
    });
    return rec;
  });
}

@Injectable()
export class ContactsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(ctx: CompanyContext, query?: string): Promise<Contact[]> {
    const q = query?.trim();
    const rows = await this.prisma.contact.findMany({
      where: {
        companyId: ctx.companyId,
        ...(q
          ? {
              OR: [
                { fullName: { contains: q, mode: 'insensitive' } },
                { companyName: { contains: q, mode: 'insensitive' } },
                { email: { contains: q, mode: 'insensitive' } },
                { phone: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        customers: { select: { id: true }, take: 1 },
        _count: { select: { leads: true } },
      },
      orderBy: [{ fullName: 'asc' }, { createdAt: 'desc' }],
    });
    return rows.map(serializeContact);
  }

  async createManual(
    ctx: CompanyContext,
    payload: UpsertContactPayload,
  ): Promise<Contact> {
    const fullName = payload.fullName?.trim();
    if (!fullName) {
      throw new BadRequestException('Contact full name is required.');
    }

    const emailNormalized = normalizeEmail(payload.email);
    const phoneNormalized = normalizePhone(payload.phone);
    const phoneVariants = getPhoneMatchVariants(phoneNormalized);

    if (emailNormalized || phoneVariants.length > 0) {
      const duplicate = await this.prisma.contact.findFirst({
        where: {
          companyId: ctx.companyId,
          OR: [
            ...(emailNormalized ? [{ emailNormalized }] : []),
            ...(phoneVariants.length > 0
              ? [{ phoneNormalized: { in: phoneVariants } }]
              : []),
          ],
        },
      });
      if (duplicate) {
        throw new ConflictException(
          `A contact already exists with matching email or phone (${duplicate.fullName}).`,
        );
      }
    }

    const manualFields: string[] = ['fullName'];
    if (payload.companyName?.trim()) manualFields.push('companyName');
    if (payload.jobTitle?.trim()) manualFields.push('jobTitle');
    if (payload.email?.trim()) manualFields.push('email');
    if (payload.phone?.trim()) manualFields.push('phone');
    if (payload.address?.trim()) manualFields.push('address');
    if (payload.notes?.trim()) manualFields.push('notes');

    const created = await this.prisma.contact.create({
      data: {
        companyId: ctx.companyId,
        fullName,
        companyName: payload.companyName?.trim() || null,
        jobTitle: payload.jobTitle?.trim() || null,
        email: payload.email?.trim() || null,
        emailNormalized,
        phone: payload.phone?.trim() || null,
        phoneNormalized,
        address: payload.address?.trim() || null,
        notes: payload.notes?.trim() || null,
        source: 'MANUAL',
        manuallyEditedFields: manualFields,
        marketingOptIn: payload.marketingOptIn ?? true,
        unsubscribeToken: randomBytes(18).toString('base64url'),
      },
      include: {
        customers: { select: { id: true }, take: 1 },
        _count: { select: { leads: true } },
      },
    });

    await this.prisma.activityLog.create({
      data: {
        companyId: ctx.companyId,
        entityType: 'contact',
        entityId: created.id,
        contactId: created.id,
        title: `Contact created: ${created.fullName}`,
        description: `Added contact ${created.email ?? created.phone ?? created.fullName}.`,
        actor: ctx.userName,
      },
    });

    return serializeContact(created);
  }

  async updateManual(
    ctx: CompanyContext,
    contactId: string,
    payload: Partial<UpsertContactPayload> & {
      marketingOptIn?: boolean;
      unsubscribed?: boolean;
    },
  ): Promise<Contact> {
    const existing = await this.prisma.contact.findFirst({
      where: { id: contactId, companyId: ctx.companyId },
    });
    if (!existing) {
      throw new NotFoundException('Contact not found.');
    }

    const nextEmail =
      payload.email !== undefined ? payload.email?.trim() || null : existing.email;
    const nextEmailNorm = normalizeEmail(nextEmail);
    const nextPhone =
      payload.phone !== undefined ? payload.phone?.trim() || null : existing.phone;
    const nextPhoneNorm = normalizePhone(nextPhone);
    const nextPhoneVariants = getPhoneMatchVariants(nextPhoneNorm);

    if (nextEmailNorm || nextPhoneVariants.length > 0) {
      const duplicate = await this.prisma.contact.findFirst({
        where: {
          companyId: ctx.companyId,
          id: { not: existing.id },
          OR: [
            ...(nextEmailNorm ? [{ emailNormalized: nextEmailNorm }] : []),
            ...(nextPhoneVariants.length > 0
              ? [{ phoneNormalized: { in: nextPhoneVariants } }]
              : []),
          ],
        },
      });
      if (duplicate) {
        throw new ConflictException(
          `Another contact (${duplicate.fullName}) already uses that email or phone.`,
        );
      }
    }

    const manualSet = new Set(existing.manuallyEditedFields ?? []);
    const trackFields: Array<keyof UpsertContactPayload> = [
      'fullName',
      'companyName',
      'jobTitle',
      'email',
      'phone',
      'address',
      'notes',
    ];
    for (const f of trackFields) {
      if (payload[f] !== undefined) {
        manualSet.add(f);
      }
    }

    const unsubscribedAt =
      payload.unsubscribed === true || payload.marketingOptIn === false
        ? existing.unsubscribedAt ?? new Date()
        : payload.unsubscribed === false || payload.marketingOptIn === true
          ? null
          : existing.unsubscribedAt;

    const nextMarketingOptIn =
      payload.unsubscribed === true
        ? false
        : payload.marketingOptIn !== undefined
          ? payload.marketingOptIn
          : payload.unsubscribed === false
            ? true
            : existing.marketingOptIn;

    const consentChanged =
      nextMarketingOptIn !== existing.marketingOptIn ||
      Boolean(unsubscribedAt) !== Boolean(existing.unsubscribedAt);

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.contact.update({
        where: { id: existing.id },
        data: {
          fullName:
            payload.fullName !== undefined
              ? payload.fullName.trim() || existing.fullName
              : existing.fullName,
          companyName:
            payload.companyName !== undefined
              ? payload.companyName?.trim() || null
              : existing.companyName,
          jobTitle:
            payload.jobTitle !== undefined
              ? payload.jobTitle?.trim() || null
              : existing.jobTitle,
          email: nextEmail,
          emailNormalized: nextEmailNorm,
          phone: nextPhone,
          phoneNormalized: nextPhoneNorm,
          address:
            payload.address !== undefined
              ? payload.address?.trim() || null
              : existing.address,
          notes:
            payload.notes !== undefined
              ? payload.notes?.trim() || null
              : existing.notes,
          manuallyEditedFields: Array.from(manualSet),
          marketingOptIn: nextMarketingOptIn,
          unsubscribedAt,
        },
        include: {
          customers: { select: { id: true }, take: 1 },
          _count: { select: { leads: true } },
        },
      });

      if (consentChanged) {
        const emailMatches = Array.from(
          new Set(
            [existing.emailNormalized, nextEmailNorm].filter(
              (v): v is string => Boolean(v),
            ),
          ),
        );
        await tx.customer.updateMany({
          where: {
            companyId: ctx.companyId,
            OR: [
              { contactId: row.id },
              ...(emailMatches.length > 0
                ? [{ emailNormalized: { in: emailMatches } }]
                : []),
            ],
          },
          data: { marketingOptIn: nextMarketingOptIn, unsubscribedAt },
        });
        await tx.lead.updateMany({
          where: {
            companyId: ctx.companyId,
            OR: [
              { contactId: row.id },
              ...(emailMatches.length > 0
                ? [{ emailNormalized: { in: emailMatches } }]
                : []),
            ],
          },
          data: { marketingOptIn: nextMarketingOptIn, unsubscribedAt },
        });
      }

      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'contact',
          entityId: row.id,
          contactId: row.id,
          title: `Contact updated: ${row.fullName}`,
          description: consentChanged
            ? `Updated details and marketing consent (${nextMarketingOptIn ? 'opted in' : 'unsubscribed'}).`
            : `Updated contact details.`,
          actor: ctx.userName,
        },
      });

      return row;
    });

    return serializeContact(updated);
  }

  /**
   * Deduplicates against normalized email, normalized phone, and Google Resource Name.
   * Respects manuallyEditedFields so Google Contacts or CSV sync NEVER overwrites CRM edits without explicit permission.
   */
  async upsertWithDedupe(
    companyId: string,
    payload: UpsertContactPayload,
    options: {
      source: ContactSource;
      overwriteManual?: boolean;
    },
  ): Promise<UpsertContactResult> {
    const fullName = payload.fullName?.trim();
    const emailNormalized = normalizeEmail(payload.email);
    const phoneNormalized = normalizePhone(payload.phone);
    const phoneVariants = getPhoneMatchVariants(phoneNormalized);
    const googleResourceName = payload.googleResourceName?.trim() || null;

    if (!fullName && !emailNormalized && !phoneNormalized) {
      throw new BadRequestException(
        'Contact must include at least a name, email, or phone number.',
      );
    }

    const orMatchers = [
      ...(googleResourceName ? [{ googleResourceName }] : []),
      ...(emailNormalized ? [{ emailNormalized }] : []),
      ...(phoneVariants.length > 0
        ? [{ phoneNormalized: { in: phoneVariants } }]
        : []),
    ];

    const existing =
      orMatchers.length > 0
        ? await this.prisma.contact.findFirst({
            where: {
              companyId,
              OR: orMatchers,
            },
            include: {
              customers: { select: { id: true }, take: 1 },
              _count: { select: { leads: true } },
            },
          })
        : await this.prisma.contact.findFirst({
            where: {
              companyId,
              fullName: { equals: fullName!, mode: 'insensitive' },
              ...(payload.companyName?.trim()
                ? {
                    companyName: {
                      equals: payload.companyName.trim(),
                      mode: 'insensitive',
                    },
                  }
                : {}),
            },
            include: {
              customers: { select: { id: true }, take: 1 },
              _count: { select: { leads: true } },
            },
          });

    if (!existing) {
      const created = await this.prisma.contact.create({
        data: {
          companyId,
          fullName: fullName || payload.email?.trim() || payload.phone?.trim() || 'Unnamed Contact',
          companyName: payload.companyName?.trim() || null,
          jobTitle: payload.jobTitle?.trim() || null,
          email: payload.email?.trim() || null,
          emailNormalized,
          phone: payload.phone?.trim() || null,
          phoneNormalized,
          address: payload.address?.trim() || null,
          notes: payload.notes?.trim() || null,
          source: options.source,
          googleResourceName,
          googleEtag: payload.googleEtag ?? null,
          lastSyncedAt:
            options.source === 'GOOGLE_CONTACTS' ? new Date() : null,
          marketingOptIn: payload.marketingOptIn ?? true,
          unsubscribeToken: randomBytes(18).toString('base64url'),
        },
        include: {
          customers: { select: { id: true }, take: 1 },
          _count: { select: { leads: true } },
        },
      });
      return {
        action: 'created',
        contact: serializeContact(created),
        skippedManualFields: [],
      };
    }

    const manualLocks = new Set(existing.manuallyEditedFields ?? []);
    const overwrite = Boolean(options.overwriteManual);
    const skippedManualFields: string[] = [];

    const canUpdate = (field: string, incoming: string | null | undefined) => {
      if (incoming === undefined || incoming === null || incoming === '') {
        return false;
      }
      if (!overwrite && manualLocks.has(field)) {
        skippedManualFields.push(field);
        return false;
      }
      return true;
    };

    const data: Record<string, unknown> = {
      ...(googleResourceName && !existing.googleResourceName
        ? { googleResourceName }
        : {}),
      ...(payload.googleEtag ? { googleEtag: payload.googleEtag } : {}),
      ...(options.source === 'GOOGLE_CONTACTS'
        ? { lastSyncedAt: new Date() }
        : {}),
    };

    let changed = false;
    if (canUpdate('fullName', fullName) && fullName !== existing.fullName) {
      data.fullName = fullName;
      changed = true;
    }
    if (
      canUpdate('companyName', payload.companyName?.trim() ?? null) &&
      payload.companyName?.trim() !== existing.companyName
    ) {
      data.companyName = payload.companyName?.trim() || null;
      changed = true;
    }
    if (
      canUpdate('jobTitle', payload.jobTitle?.trim() ?? null) &&
      payload.jobTitle?.trim() !== existing.jobTitle
    ) {
      data.jobTitle = payload.jobTitle?.trim() || null;
      changed = true;
    }
    if (canUpdate('email', payload.email?.trim() ?? null) && emailNormalized) {
      // Ensure we don't collide with a *different* contact sharing emailNormalized
      const conflict = await this.prisma.contact.findFirst({
        where: {
          companyId,
          id: { not: existing.id },
          emailNormalized,
        },
      });
      if (!conflict && emailNormalized !== existing.emailNormalized) {
        data.email = payload.email?.trim() || null;
        data.emailNormalized = emailNormalized;
        changed = true;
      }
    }
    if (canUpdate('phone', payload.phone?.trim() ?? null) && phoneNormalized) {
      const conflict = await this.prisma.contact.findFirst({
        where: {
          companyId,
          id: { not: existing.id },
          phoneNormalized,
        },
      });
      if (!conflict && phoneNormalized !== existing.phoneNormalized) {
        data.phone = payload.phone?.trim() || null;
        data.phoneNormalized = phoneNormalized;
        changed = true;
      }
    }
    if (
      canUpdate('address', payload.address?.trim() ?? null) &&
      payload.address?.trim() !== existing.address
    ) {
      data.address = payload.address?.trim() || null;
      changed = true;
    }
    if (
      canUpdate('notes', payload.notes?.trim() ?? null) &&
      payload.notes?.trim() !== existing.notes
    ) {
      data.notes = payload.notes?.trim() || null;
      changed = true;
    }

    if (overwrite) {
      data.manuallyEditedFields = [];
    }

    if (!changed && Object.keys(data).length === 0) {
      return {
        action: 'skipped',
        contact: serializeContact(existing),
        skippedManualFields,
      };
    }

    const updated = await this.prisma.contact.update({
      where: { id: existing.id },
      data,
      include: {
        customers: { select: { id: true }, take: 1 },
        _count: { select: { leads: true } },
      },
    });

    return {
      action: changed ? 'updated' : 'skipped',
      contact: serializeContact(updated),
      skippedManualFields,
    };
  }

  async deleteContact(ctx: CompanyContext, contactId: string) {
    const existing = await this.prisma.contact.findFirst({
      where: { id: contactId, companyId: ctx.companyId },
    });
    if (!existing) {
      throw new NotFoundException('Contact not found.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.contact.delete({ where: { id: existing.id } });
      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'contact',
          entityId: existing.id,
          title: `Contact deleted: ${existing.fullName}`,
          description: `Removed contact (${existing.email || existing.phone || 'no email/phone'}).`,
          actor: ctx.userName,
        },
      });
    });
    return { deleted: true };
  }

  async importCsv(
    ctx: CompanyContext,
    csvText: string,
    overwriteManual: boolean = false,
  ) {
    if (csvText.length > 5_000_000) {
      throw new BadRequestException('CSV file exceeds maximum size of 5 MB.');
    }
    const parsed = parseCsvRows(csvText);
    if (parsed.length === 0) {
      throw new BadRequestException(
        'CSV file is empty or missing a header row + data rows.',
      );
    }
    if (parsed.length > 5000) {
      throw new BadRequestException(
        'CSV import is limited to 5,000 rows per batch.',
      );
    }

    const syncLog = await this.prisma.syncLog.create({
      data: {
        companyId: ctx.companyId,
        provider: 'CSV_IMPORT',
        status: 'RUNNING',
        triggeredByUserId: ctx.userId,
      },
    });

    let importedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let conflictCount = 0;

    try {
      for (const row of parsed) {
        const fullName =
          row['full name'] ||
          row['fullname'] ||
          row['name'] ||
          [row['first name'], row['last name']].filter(Boolean).join(' ').trim();
        const email = row['email'] || row['email address'] || row['e-mail'] || '';
        const phone = row['phone'] || row['phone number'] || row['mobile'] || '';
        const companyName = row['company'] || row['company name'] || row['organization'] || '';
        const jobTitle = row['job title'] || row['title'] || '';
        const address = row['address'] || '';
        const notes = row['notes'] || '';

        if (!fullName && !email && !phone) {
          skippedCount += 1;
          continue;
        }

        const res = await this.upsertWithDedupe(
          ctx.companyId,
          { fullName, email, phone, companyName, jobTitle, address, notes },
          { source: 'CSV_IMPORT', overwriteManual },
        );
        if (res.action === 'created') importedCount += 1;
        else if (res.action === 'updated') updatedCount += 1;
        else skippedCount += 1;
        if (res.skippedManualFields.length > 0) conflictCount += 1;
      }

      await this.prisma.syncLog.update({
        where: { id: syncLog.id },
        data: {
          status: 'SUCCEEDED',
          importedCount,
          updatedCount,
          skippedCount,
          conflictCount,
          finishedAt: new Date(),
        },
      });

      return {
        syncLogId: syncLog.id,
        importedCount,
        updatedCount,
        skippedCount,
        conflictCount,
      };
    } catch (error) {
      await this.prisma.syncLog.update({
        where: { id: syncLog.id },
        data: {
          status: 'FAILED',
          importedCount,
          updatedCount,
          skippedCount,
          conflictCount,
          errorMessage: error instanceof Error ? error.message : 'CSV import failed',
          finishedAt: new Date(),
        },
      });
      throw error;
    }
  }

  async exportCsv(ctx: CompanyContext): Promise<string> {
    const contacts = await this.list(ctx);
    const escape = (v: unknown) => {
      let s = v === null || v === undefined ? '' : String(v);
      // Neutralize CSV formula injection (OWASP)
      if (/^[=+\-@\t\r]/.test(s)) {
        s = `'${s}`;
      }
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const headers = [
      'Full Name',
      'Company Name',
      'Job Title',
      'Email',
      'Phone',
      'Address',
      'Source',
      'Marketing Opt-In',
      'Notes',
    ];
    const lines = [
      headers.map(escape).join(','),
      ...contacts.map((c) =>
        [
          c.fullName,
          c.companyName ?? '',
          c.jobTitle ?? '',
          c.email ?? '',
          c.phone ?? '',
          c.address ?? '',
          c.source,
          c.marketingOptIn && !c.unsubscribedAt ? 'Yes' : 'Unsubscribed',
          c.notes ?? '',
        ]
          .map(escape)
          .join(','),
      ),
    ];
    return lines.join('\r\n');
  }

  async getCommunicationHistory(ctx: CompanyContext, contactId: string) {
    const contact = await this.prisma.contact.findFirst({
      where: { id: contactId, companyId: ctx.companyId },
      include: {
        customers: { select: { id: true }, take: 1 },
        _count: { select: { leads: true } },
      },
    });
    if (!contact) {
      throw new NotFoundException('Contact not found.');
    }

    const today = todayISOInTimezone(ctx.timezone);
    const [customers, leads, quotes, orders, invoices, emails, activities] =
      await Promise.all([
        this.prisma.customer.findMany({
          where: { companyId: ctx.companyId, contactId },
        }),
        this.prisma.lead.findMany({
          where: { companyId: ctx.companyId, contactId },
        }),
        this.prisma.quote.findMany({
          where: { companyId: ctx.companyId, contactId },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.salesOrder.findMany({
          where: { companyId: ctx.companyId, contactId },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.invoice.findMany({
          where: { companyId: ctx.companyId, contactId },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.emailMessage.findMany({
          where: {
            companyId: ctx.companyId,
            OR: [
              { contactId },
              ...(contact.emailNormalized
                ? [{ toEmail: { equals: contact.emailNormalized, mode: 'insensitive' as const } }]
                : []),
            ],
          },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.activityLog.findMany({
          where: { companyId: ctx.companyId, contactId },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
      ]);

    return {
      contact: serializeContact(contact),
      linkedCustomers: customers.map((c) => ({
        id: c.id,
        accountCode: c.accountCode,
        name: c.companyName || c.name,
      })),
      linkedLeads: leads.map((l) => ({
        id: l.id,
        company: l.companyName,
        status: l.status,
      })),
      linkedQuotes: quotes.map((q) => ({
        id: q.id,
        quoteNumber: q.quoteNumber,
        status: q.status,
        total: Number(q.total),
      })),
      linkedOrders: orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        total: Number(o.total),
      })),
      linkedInvoices: invoices.map((i) => ({
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        status: deriveInvoiceStatus(
          {
            status: i.status,
            dueDate: i.dueDate,
            total: Number(i.total),
            amountPaid: Number(i.amountPaid),
            balanceDue: Number(i.balanceDue),
          },
          today,
        ),
        balanceDue: Number(i.balanceDue),
      })),
      emails: emails.map((e) => ({
        id: e.id,
        provider: e.provider,
        status: e.status,
        fromEmail: e.fromEmail,
        toEmail: e.toEmail,
        ccEmail: e.ccEmail,
        subject: e.subject,
        bodyText: e.bodyText,
        attachmentType: e.attachmentType,
        attachmentFilename: e.attachmentFilename,
        providerMessageId: e.providerMessageId,
        retryCount: e.retryCount,
        lastError: e.lastError,
        scheduledFor: e.scheduledFor?.toISOString() ?? null,
        sentAt: e.sentAt?.toISOString() ?? null,
        createdAt: e.createdAt.toISOString(),
      })),
      activities: activities.map((a) => ({
        id: a.id,
        title: a.title,
        description: a.description,
        actor: a.actor,
        createdAt: a.createdAt.toISOString(),
      })),
    };
  }

  async convertToCustomerOrLead(
    ctx: CompanyContext,
    contactId: string,
    target: 'customer' | 'lead',
  ) {
    const contact = await this.prisma.contact.findFirst({
      where: { id: contactId, companyId: ctx.companyId },
    });
    if (!contact) {
      throw new NotFoundException('Contact not found.');
    }

    if (target === 'lead') {
      return this.prisma.$transaction(async (tx) => {
        const lead = await tx.lead.create({
          data: {
            companyId: ctx.companyId,
            contactId: contact.id,
            name: contact.fullName,
            companyName: contact.companyName || contact.fullName,
            email: contact.email ?? '',
            emailNormalized: contact.emailNormalized,
            phone: contact.phone ?? '',
            phoneNormalized: contact.phoneNormalized,
            source:
              contact.source === 'GOOGLE_CONTACTS'
                ? 'Google Contacts'
                : contact.source === 'CSV_IMPORT'
                  ? 'CSV Import'
                  : 'Inbound Web',
            owner: ctx.userName,
            ownerUserId: ctx.userId,
            status: 'New',
            marketingOptIn: contact.marketingOptIn,
            unsubscribedAt: contact.unsubscribedAt,
          },
        });
        await tx.activityLog.create({
          data: {
            companyId: ctx.companyId,
            entityType: 'lead',
            entityId: lead.id,
            contactId: contact.id,
            title: `Contact converted to lead: ${lead.companyName}`,
            description: `Created from contact ${contact.fullName}.`,
            actor: ctx.userName,
          },
        });
        return { kind: 'lead' as const, id: lead.id };
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const existingCustomer = await tx.customer.findFirst({
        where: { companyId: ctx.companyId, contactId: contact.id },
      });
      if (existingCustomer) {
        return { kind: 'customer' as const, id: existingCustomer.id };
      }

      const company = await tx.company.findUniqueOrThrow({
        where: { id: ctx.companyId },
      });
      const count = await tx.customer.count({
        where: { companyId: ctx.companyId },
      });
      let seq = count + 1;
      let accountCode = `CUST-${String(seq).padStart(4, '0')}`;
      while (
        await tx.customer.findUnique({
          where: {
            companyId_accountCode: { companyId: ctx.companyId, accountCode },
          },
        })
      ) {
        seq += 1;
        accountCode = `CUST-${String(seq).padStart(4, '0')}`;
      }

      const customer = await tx.customer.create({
        data: {
          companyId: ctx.companyId,
          contactId: contact.id,
          accountCode,
          type: contact.companyName ? 'company' : 'individual',
          name: contact.fullName,
          companyName: contact.companyName ?? '',
          email: contact.email ?? '',
          emailNormalized: contact.emailNormalized,
          phone: contact.phone ?? '',
          phoneNormalized: contact.phoneNormalized,
          billingAddress: contact.address ?? '',
          shippingAddress: contact.address ?? '',
          paymentTerms: company.defaultPaymentTerms,
          assignedRep: ctx.userName,
          assignedUserId: ctx.userId,
          marketingOptIn: contact.marketingOptIn,
          unsubscribedAt: contact.unsubscribedAt,
        },
      });
      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'customer',
          entityId: customer.id,
          customerId: customer.id,
          contactId: contact.id,
          title: `Contact converted to customer: ${customer.companyName || customer.name}`,
          description: `Account ${customer.accountCode} created from contact ${contact.fullName}.`,
          actor: ctx.userName,
        },
      });
      return { kind: 'customer' as const, id: customer.id };
    });
  }

  private maskEmail(email: string | null): string | null {
    if (!email || !email.includes('@')) return null;
    const [local, domain] = email.split('@');
    const maskedLocal =
      local.length <= 2
        ? `${local[0] ?? '*'}*`
        : `${local.slice(0, 2)}***${local.slice(-1)}`;
    return `${maskedLocal}@${domain}`;
  }

  async previewUnsubscribeToken(token: string) {
    if (!token) {
      throw new BadRequestException('Unsubscribe token is required.');
    }
    const contact = await this.prisma.contact.findUnique({
      where: { unsubscribeToken: token },
      include: { company: { select: { name: true } } },
    });
    if (!contact) {
      throw new NotFoundException('Invalid or expired unsubscribe link.');
    }
    return {
      valid: true,
      alreadyUnsubscribed:
        !contact.marketingOptIn || Boolean(contact.unsubscribedAt),
      companyName: contact.company.name,
      maskedEmail: this.maskEmail(contact.email),
      unsubscribedAt: contact.unsubscribedAt?.toISOString() ?? null,
    };
  }

  async processUnsubscribeToken(token: string) {
    if (!token) {
      throw new BadRequestException('Unsubscribe token is required.');
    }
    const contact = await this.prisma.contact.findUnique({
      where: { unsubscribeToken: token },
    });
    if (!contact) {
      throw new NotFoundException('Invalid or expired unsubscribe link.');
    }
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.contact.updateMany({
        where: {
          companyId: contact.companyId,
          OR: [
            { id: contact.id },
            ...(contact.emailNormalized
              ? [{ emailNormalized: contact.emailNormalized }]
              : []),
          ],
        },
        data: { marketingOptIn: false, unsubscribedAt: now },
      }),
      this.prisma.customer.updateMany({
        where: {
          companyId: contact.companyId,
          OR: [
            { contactId: contact.id },
            ...(contact.emailNormalized
              ? [{ emailNormalized: contact.emailNormalized }]
              : []),
          ],
        },
        data: { marketingOptIn: false, unsubscribedAt: now },
      }),
      this.prisma.lead.updateMany({
        where: {
          companyId: contact.companyId,
          OR: [
            { contactId: contact.id },
            ...(contact.emailNormalized
              ? [{ emailNormalized: contact.emailNormalized }]
              : []),
          ],
        },
        data: { marketingOptIn: false, unsubscribedAt: now },
      }),
    ]);

    return {
      unsubscribed: true,
      maskedEmail: this.maskEmail(contact.email),
      unsubscribedAt: now.toISOString(),
    };
  }
}
