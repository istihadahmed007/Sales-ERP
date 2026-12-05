import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AccountSubType,
  ArApDocumentStatus,
  ArApDocumentType,
  BankStatementLineStatus,
  BankStatementStatus,
  CommissionStatus,
  DomainEventStatus,
  ExpenseStatus,
  JournalSourceType,
  ModuleInstallStatus,
  PaymentDirection,
  PaymentMethod,
  PaymentStatus,
  PaymentType,
  PostingEventType,
  Prisma,
} from '@prisma/client';
import { DOMAIN_EVENT_NAMES, PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import {
  assertCompanyAndBranchBelongToTenant,
  assertRecordScopeAccess,
  buildScopedCompanyFilter,
  buildScopedLocationFilter,
} from '../../../common/utils/scope-helper';
import {
  buildPaginatedResponse,
  resolvePaginationParams,
} from '../../../common/utils/pagination';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { generateRecordCode } from '../../crm/utils/normalization';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  AccountingScopeQueryDto,
  AllocatePaymentDto,
  CreateApBillDto,
  CreateArInvoiceDto,
  CreateBankAccountDto,
  CreateBankStatementDto,
  CreateCommissionDto,
  CreateExpenseDto,
  CreatePaymentDto,
  MatchBankStatementLineDto,
} from '../dto/accounting.dto';
import {
  calculateRealizedFxGainLoss,
  calculateTaxSplit,
  convertToBaseCurrency,
  roundMoney,
} from '../utils/accounting-math';
import {
  AccountingLedgerService,
  CommittedDomainEventRef,
} from './accounting-ledger.service';

@Injectable()
export class AccountingSubledgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly domainEventsService: DomainEventsService,
    private readonly ledgerService: AccountingLedgerService,
  ) {}

  // ===========================================================================
  // Cross-Module Transactional Integration Helpers
  // ===========================================================================

  async ensureAccountingReadyForSalesInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    companyId: string,
    actorUserId: string,
    referenceDate: Date = new Date(),
  ): Promise<{ enabled: boolean; defaultBankAccountId: string | null }> {
    const mod = await tx.tenantModule.findFirst({
      where: {
        tenantId,
        status: { in: [ModuleInstallStatus.ENABLED, ModuleInstallStatus.TRIAL] },
        module: { key: 'ACCOUNTING', isActive: true },
      },
      include: { module: { select: { id: true } } },
    });
    if (!mod) {
      return { enabled: false, defaultBankAccountId: null };
    }

    const companyOverride = await tx.companyModule.findUnique({
      where: { companyId_moduleId: { companyId, moduleId: mod.moduleId } },
      select: { isEnabled: true },
    });
    if (companyOverride && !companyOverride.isEnabled) {
      return { enabled: false, defaultBankAccountId: null };
    }

    const existingRuleCount = await tx.accountingPostingRule.count({
      where: { companyId, isActive: true },
    });
    if (existingRuleCount === 0) {
      await this.ledgerService.bootstrapCompanyCoaAndRulesInTx(tx, {
        tenantId,
        companyId,
        userId: actorUserId,
        fiscalYear: referenceDate.getUTCFullYear(),
      });
    }

    let bank = await tx.bankAccount.findFirst({
      where: { companyId, isActive: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    if (!bank) {
      const cashGl = await tx.account.findFirst({
        where: {
          companyId,
          accountSubType: { in: [AccountSubType.BANK, AccountSubType.CASH] },
          allowPosting: true,
          isActive: true,
        },
        orderBy: { code: 'asc' },
      });
      const company = await tx.company.findUnique({ where: { id: companyId }, select: { baseCurrency: true } });
      if (cashGl && company) {
        bank = await tx.bankAccount.create({
          data: {
            tenantId,
            companyId,
            glAccountId: cashGl.id,
            code: 'BANK-MAIN',
            name: 'Default Operating Bank',
            bankName: 'Primary Settlement Bank',
            accountNumberLast4: '0001',
            currency: company.baseCurrency,
            isDefault: true,
            isActive: true,
          },
        });
      }
    }

    return { enabled: true, defaultBankAccountId: bank?.id ?? null };
  }

  async postSalesReturnRestockInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      companyId: string;
      branchId?: string | null;
      actorUserId: string;
      returnNumber: string;
      restockCost: number;
      postDate: Date;
      correlationId?: string;
    },
  ): Promise<{ journalEntryId: string | null; committedEvents: CommittedDomainEventRef[] }> {
    const cleanCost = roundMoney(params.restockCost);
    if (cleanCost <= 0) return { journalEntryId: null, committedEvents: [] };

    const rule = await this.ledgerService.getActivePostingRule(
      tx,
      params.companyId,
      PostingEventType.SALE_INVOICE,
    );
    if (!rule.secondaryDebitAccountId || !rule.secondaryCreditAccountId) {
      return { journalEntryId: null, committedEvents: [] };
    }

    const company = await tx.company.findUnique({
      where: { id: params.companyId },
      select: { baseCurrency: true },
    });

    const { entry, committedEvents } = await this.ledgerService.createAndPostJournalInTx(tx, {
      tenantId: params.tenantId,
      companyId: params.companyId,
      branchId: params.branchId ?? null,
      entryDate: params.postDate,
      sourceType: JournalSourceType.INVENTORY,
      sourceId: params.returnNumber,
      referenceNumber: params.returnNumber,
      description: `Sales Return Inventory Restock · ${params.returnNumber}`,
      currency: company?.baseCurrency ?? 'USD',
      exchangeRate: 1,
      requiresApproval: false,
      postImmediately: true,
      idempotencyKey: `JE:SRET-INV:${params.companyId}:${params.returnNumber}`,
      createdByUserId: params.actorUserId,
      correlationId: params.correlationId,
      lines: [
        {
          accountId: rule.secondaryCreditAccountId, // Inventory Asset
          description: `Inventory Restock (${params.returnNumber})`,
          debitAmount: cleanCost,
          creditAmount: 0,
        },
        {
          accountId: rule.secondaryDebitAccountId, // COGS Reversal
          description: `COGS Reversal on Return (${params.returnNumber})`,
          debitAmount: 0,
          creditAmount: cleanCost,
        },
      ],
    });

    return { journalEntryId: entry.id, committedEvents };
  }

  // ===========================================================================
  // Accounts Receivable (Sales Invoices, Credit Notes, Customer Refunds)
  // ===========================================================================

  async listArInvoices(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AccountingScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_AR_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.ArInvoiceWhereInput = { tenantId, ...locationFilter };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.arInvoice.findMany({
            where,
            skip,
            take: limit,
            include: {
              party: { select: { id: true, code: true, name: true } },
              journalEntry: { select: { id: true, entryNumber: true, status: true } },
            },
            orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.arInvoice.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async createArInvoice(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateArInvoiceDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_AR_MANAGE,
      { companyId: dto.companyId, branchId: dto.branchId },
    );

    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => this.createArInvoiceInTx(tx, tenantId, actor, dto, meta),
    );

    await this.ledgerService.dispatchEvents(result.committedEvents);
    return result.invoice;
  }

  async createArInvoiceInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actor: AuthenticatedUser,
    dto: CreateArInvoiceDto,
    meta: RequestClientMeta,
    overrides?: { subtotalOverride?: number; taxAmountOverride?: number },
  ) {
    const idemKey = dto.idempotencyKey?.trim() || `AR-${crypto.randomUUID()}`;
    const docType = dto.documentType ?? ArApDocumentType.INVOICE;
    await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);

    const dup = await tx.arInvoice.findUnique({
      where: { companyId_idempotencyKey: { companyId: dto.companyId, idempotencyKey: idemKey } },
    });
    if (dup) throw new ConflictException(`Duplicate AR document prevented for '${idemKey}'`);

    const [company, party, taxRate] = await Promise.all([
      tx.company.findFirst({ where: { id: dto.companyId, tenantId, deletedAt: null } }),
      tx.crmParty.findFirst({ where: { id: dto.partyId, companyId: dto.companyId, deletedAt: null } }),
      dto.taxRateId
        ? tx.taxRate.findFirst({ where: { id: dto.taxRateId, companyId: dto.companyId } })
        : Promise.resolve(null),
    ]);
    if (!company || !party) throw new NotFoundException('Company or customer not found');
    if (dto.taxRateId && !taxRate) throw new NotFoundException('Tax rate not found');

    const issueDate = new Date(dto.issueDate);
    const dueDate = dto.dueDate
      ? new Date(dto.dueDate)
      : new Date(issueDate.getTime() + (party.paymentTermsDays || 15) * 86_400_000);

    const txCurr = (dto.currency || company.baseCurrency).toUpperCase();
    const fxRate = await this.ledgerService.resolveExchangeRate(
      tx,
      dto.companyId,
      txCurr,
      company.baseCurrency,
      issueDate,
      dto.exchangeRate,
    );

    const split =
      overrides?.subtotalOverride !== undefined && overrides?.taxAmountOverride !== undefined
        ? {
            netAmount: roundMoney(overrides.subtotalOverride),
            taxAmount: roundMoney(overrides.taxAmountOverride),
            totalAmount: roundMoney(overrides.subtotalOverride + overrides.taxAmountOverride),
          }
        : calculateTaxSplit(
            dto.amount,
            taxRate ? Number(taxRate.ratePercent) : 0,
            taxRate?.isInclusive ?? false,
          );
    const baseTotal = convertToBaseCurrency(split.totalAmount, fxRate);

    const eventType =
      docType === ArApDocumentType.CREDIT_NOTE
        ? PostingEventType.CUSTOMER_CREDIT_NOTE
        : docType === ArApDocumentType.REFUND
          ? PostingEventType.CUSTOMER_REFUND
          : PostingEventType.SALE_INVOICE;

    const rule = await this.ledgerService.getActivePostingRule(tx, dto.companyId, eventType);
    const taxAccountId = taxRate?.outputAccountId || rule.taxAccountId || rule.creditAccountId;

    const lines: Array<{
      accountId: string;
      partyId?: string;
      taxRateId?: string;
      description: string;
      debitAmount: number;
      creditAmount: number;
    }> = [];

    if (docType === ArApDocumentType.INVOICE) {
      lines.push({
        accountId: rule.debitAccountId,
        partyId: party.id,
        description: `AR Receivable - ${party.name}`,
        debitAmount: split.totalAmount,
        creditAmount: 0,
      });
      lines.push({
        accountId: rule.creditAccountId,
        partyId: party.id,
        description: `Sales Revenue - ${party.name}`,
        debitAmount: 0,
        creditAmount: split.netAmount,
      });
      if (split.taxAmount > 0) {
        lines.push({
          accountId: taxAccountId,
          partyId: party.id,
          taxRateId: taxRate?.id,
          description: `Output Tax (${taxRate?.code ?? 'TAX'})`,
          debitAmount: 0,
          creditAmount: split.taxAmount,
        });
      }
      if (dto.cogsAmount && dto.cogsAmount > 0 && rule.secondaryDebitAccountId && rule.secondaryCreditAccountId) {
        lines.push({
          accountId: rule.secondaryDebitAccountId,
          description: 'COGS Recognition on Sale',
          debitAmount: roundMoney(dto.cogsAmount),
          creditAmount: 0,
        });
        lines.push({
          accountId: rule.secondaryCreditAccountId,
          description: 'Inventory Depletion on Sale',
          debitAmount: 0,
          creditAmount: roundMoney(dto.cogsAmount),
        });
      }
    } else {
      lines.push({
        accountId: rule.debitAccountId,
        partyId: party.id,
        description: `${docType === ArApDocumentType.REFUND ? 'Customer Refund' : 'Credit Note'} - ${party.name}`,
        debitAmount: split.netAmount,
        creditAmount: 0,
      });
      if (split.taxAmount > 0) {
        lines.push({
          accountId: taxAccountId,
          partyId: party.id,
          taxRateId: taxRate?.id,
          description: `Output Tax Reversal (${taxRate?.code ?? 'TAX'})`,
          debitAmount: split.taxAmount,
          creditAmount: 0,
        });
      }
      lines.push({
        accountId: rule.creditAccountId,
        partyId: party.id,
        description: `${docType} Settlement - ${party.name}`,
        debitAmount: 0,
        creditAmount: split.totalAmount,
      });
    }

    const docNumPrefix = docType === ArApDocumentType.CREDIT_NOTE ? 'CN' : docType === ArApDocumentType.REFUND ? 'CREF' : 'INV';
    const docNumber = generateRecordCode(docNumPrefix);

    const { entry, committedEvents } = await this.ledgerService.createAndPostJournalInTx(tx, {
      tenantId,
      companyId: dto.companyId,
      branchId: dto.branchId ?? null,
      entryDate: issueDate,
      sourceType:
        docType === ArApDocumentType.CREDIT_NOTE
          ? JournalSourceType.CREDIT_NOTE
          : docType === ArApDocumentType.REFUND
            ? JournalSourceType.REFUND
            : JournalSourceType.SALES,
      sourceId: docNumber,
      referenceNumber: dto.referenceNumber ?? docNumber,
      description: `${docNumber} · ${party.name}`,
      currency: txCurr,
      exchangeRate: fxRate,
      requiresApproval: false,
      postImmediately: true,
      idempotencyKey: `JE:${idemKey}`,
      createdByUserId: actor.userId,
      correlationId: meta.requestId,
      lines,
    });

    const isRefundClosed = docType === ArApDocumentType.REFUND;
    const invoice = await tx.arInvoice.create({
      data: {
        tenantId,
        companyId: dto.companyId,
        branchId: dto.branchId ?? null,
        partyId: party.id,
        documentType: docType,
        invoiceNumber: docNumber,
        referenceNumber: dto.referenceNumber ?? null,
        issueDate,
        dueDate,
        currency: txCurr,
        exchangeRate: fxRate,
        subtotal: split.netAmount,
        taxAmount: split.taxAmount,
        totalAmount: split.totalAmount,
        baseTotalAmount: baseTotal,
        paidAmount: isRefundClosed ? split.totalAmount : 0,
        balanceAmount: isRefundClosed ? 0 : split.totalAmount,
        status: isRefundClosed ? ArApDocumentStatus.PAID : ArApDocumentStatus.OPEN,
        journalEntryId: entry.id,
        notes: dto.notes?.trim() ?? null,
        idempotencyKey: idemKey,
      },
      include: {
        party: { select: { id: true, code: true, name: true } },
        journalEntry: { select: { id: true, entryNumber: true, status: true } },
      },
    });

    return { invoice, committedEvents };
  }

  // ===========================================================================
  // Accounts Payable (Purchase Bills, Vendor Credit Notes, Supplier Refunds)
  // ===========================================================================

  async listApBills(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AccountingScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_AP_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.ApBillWhereInput = { tenantId, ...locationFilter };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.apBill.findMany({
            where,
            skip,
            take: limit,
            include: {
              party: { select: { id: true, code: true, name: true } },
              purchaseOrder: { select: { id: true, poNumber: true } },
              journalEntry: { select: { id: true, entryNumber: true, status: true } },
            },
            orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.apBill.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async createApBill(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateApBillDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_AP_MANAGE,
      { companyId: dto.companyId, branchId: dto.branchId },
    );

    const idemKey = dto.idempotencyKey?.trim() || `AP-${crypto.randomUUID()}`;
    const docType = dto.documentType ?? ArApDocumentType.INVOICE;

    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);

        const dup = await tx.apBill.findUnique({
          where: { companyId_idempotencyKey: { companyId: dto.companyId, idempotencyKey: idemKey } },
        });
        if (dup) throw new ConflictException(`Duplicate AP document prevented for '${idemKey}'`);

        const [company, party, taxRate] = await Promise.all([
          tx.company.findFirst({ where: { id: dto.companyId, tenantId, deletedAt: null } }),
          tx.crmParty.findFirst({ where: { id: dto.partyId, companyId: dto.companyId, deletedAt: null } }),
          dto.taxRateId
            ? tx.taxRate.findFirst({ where: { id: dto.taxRateId, companyId: dto.companyId } })
            : Promise.resolve(null),
        ]);
        if (!company || !party) throw new NotFoundException('Company or supplier not found');

        const issueDate = new Date(dto.issueDate);
        const dueDate = dto.dueDate
          ? new Date(dto.dueDate)
          : new Date(issueDate.getTime() + (party.paymentTermsDays || 30) * 86_400_000);
        const txCurr = (dto.currency || company.baseCurrency).toUpperCase();
        const fxRate = await this.ledgerService.resolveExchangeRate(
          tx,
          dto.companyId,
          txCurr,
          company.baseCurrency,
          issueDate,
          dto.exchangeRate,
        );

        const split = calculateTaxSplit(
          dto.amount,
          taxRate ? Number(taxRate.ratePercent) : 0,
          taxRate?.isInclusive ?? false,
        );
        const baseTotal = convertToBaseCurrency(split.totalAmount, fxRate);

        const eventType =
          docType === ArApDocumentType.CREDIT_NOTE
            ? PostingEventType.VENDOR_CREDIT_NOTE
            : docType === ArApDocumentType.REFUND
              ? PostingEventType.SUPPLIER_REFUND
              : PostingEventType.PURCHASE_BILL;

        const rule = await this.ledgerService.getActivePostingRule(tx, dto.companyId, eventType);
        const targetDebitAccountId = dto.debitAccountId ?? rule.debitAccountId;
        const taxAccountId = taxRate?.inputAccountId || rule.taxAccountId || targetDebitAccountId;

        const lines = [];
        if (docType === ArApDocumentType.CREDIT_NOTE || docType === ArApDocumentType.REFUND) {
          lines.push({
            accountId: rule.debitAccountId,
            partyId: party.id,
            description: `${docType} - ${party.name}`,
            debitAmount: split.totalAmount,
            creditAmount: 0,
          });
          lines.push({
            accountId: rule.creditAccountId,
            partyId: party.id,
            description: `${docType} Clearing - ${party.name}`,
            debitAmount: 0,
            creditAmount: split.netAmount,
          });
          if (split.taxAmount > 0) {
            lines.push({
              accountId: taxAccountId,
              partyId: party.id,
              taxRateId: taxRate?.id,
              description: `Input Tax Reversal (${taxRate?.code ?? 'TAX'})`,
              debitAmount: 0,
              creditAmount: split.taxAmount,
            });
          }
        } else {
          lines.push({
            accountId: targetDebitAccountId,
            partyId: party.id,
            description: `Purchase / GRNI Clearing - ${party.name}`,
            debitAmount: split.netAmount,
            creditAmount: 0,
          });
          if (split.taxAmount > 0) {
            lines.push({
              accountId: taxAccountId,
              partyId: party.id,
              taxRateId: taxRate?.id,
              description: `Input Tax Recoverable (${taxRate?.code ?? 'TAX'})`,
              debitAmount: split.taxAmount,
              creditAmount: 0,
            });
          }
          lines.push({
            accountId: rule.creditAccountId,
            partyId: party.id,
            description: `Accounts Payable - ${party.name}`,
            debitAmount: 0,
            creditAmount: split.totalAmount,
          });
        }

        const billPrefix = docType === ArApDocumentType.CREDIT_NOTE ? 'VCN' : 'BILL';
        const billNumber = generateRecordCode(billPrefix);

        const { entry, committedEvents } = await this.ledgerService.createAndPostJournalInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          branchId: dto.branchId ?? null,
          entryDate: issueDate,
          sourceType:
            docType === ArApDocumentType.CREDIT_NOTE
              ? JournalSourceType.CREDIT_NOTE
              : docType === ArApDocumentType.REFUND
                ? JournalSourceType.REFUND
                : JournalSourceType.PURCHASE,
          sourceId: billNumber,
          referenceNumber: dto.vendorInvoiceNo ?? billNumber,
          description: `${billNumber} · ${party.name}`,
          currency: txCurr,
          exchangeRate: fxRate,
          requiresApproval: false,
          postImmediately: true,
          idempotencyKey: `JE:${idemKey}`,
          createdByUserId: actor.userId,
          correlationId: meta.requestId,
          lines,
        });

        const bill = await tx.apBill.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            partyId: party.id,
            purchaseOrderId: dto.purchaseOrderId ?? null,
            goodsReceiptId: dto.goodsReceiptId ?? null,
            documentType: docType,
            billNumber,
            vendorInvoiceNo: dto.vendorInvoiceNo ?? null,
            issueDate,
            dueDate,
            currency: txCurr,
            exchangeRate: fxRate,
            subtotal: split.netAmount,
            taxAmount: split.taxAmount,
            totalAmount: split.totalAmount,
            baseTotalAmount: baseTotal,
            paidAmount: 0,
            balanceAmount: split.totalAmount,
            status: ArApDocumentStatus.OPEN,
            journalEntryId: entry.id,
            notes: dto.notes?.trim() ?? null,
            idempotencyKey: idemKey,
          },
          include: {
            party: { select: { id: true, code: true, name: true } },
            journalEntry: { select: { id: true, entryNumber: true, status: true } },
          },
        });

        return { bill, committedEvents };
      },
    );

    await this.ledgerService.dispatchEvents(result.committedEvents);
    return result.bill;
  }

  // ===========================================================================
  // Bank Accounts & Payments + Multi-Currency Allocations
  // ===========================================================================

  async listBankAccounts(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AccountingScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_BANK_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const banks = await tx.bankAccount.findMany({
          where: { tenantId, ...locationFilter },
          include: { glAccount: { select: { id: true, code: true, name: true } } },
          orderBy: [{ isDefault: 'desc' }, { code: 'asc' }],
        });

        const glIds = banks.map((b) => b.glAccountId);
        const glRows =
          glIds.length > 0
            ? await tx.generalLedgerEntry.findMany({
                where: { tenantId, accountId: { in: glIds } },
                select: { accountId: true, baseDebitAmount: true, baseCreditAmount: true },
              })
            : [];
        const balMap = new Map<string, number>();
        for (const r of glRows) {
          balMap.set(
            r.accountId,
            roundMoney((balMap.get(r.accountId) ?? 0) + Number(r.baseDebitAmount) - Number(r.baseCreditAmount)),
          );
        }

        return banks.map((b) => ({
          ...b,
          bookBalance: balMap.get(b.glAccountId) ?? 0,
        }));
      },
    );
  }

  async createBankAccount(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateBankAccountDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_BANK_MANAGE,
      { companyId: dto.companyId, branchId: dto.branchId },
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);

        const glAcc = await tx.account.findFirst({
          where: { id: dto.glAccountId, companyId: dto.companyId, isActive: true, allowPosting: true },
        });
        if (!glAcc) throw new NotFoundException('Linked GL bank/cash account not found');

        const dup = await tx.bankAccount.findUnique({
          where: { companyId_code: { companyId: dto.companyId, code: dto.code.trim().toUpperCase() } },
        });
        if (dup) throw new ConflictException(`Bank account code '${dto.code}' already exists`);

        const bank = await tx.bankAccount.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            glAccountId: glAcc.id,
            code: dto.code.trim().toUpperCase(),
            name: dto.name.trim(),
            bankName: dto.bankName.trim(),
            accountNumberLast4: dto.accountNumberLast4 ?? '0000',
            currency: (dto.currency ?? glAcc.currency ?? 'USD').toUpperCase(),
            isDefault: dto.isDefault ?? false,
            isActive: true,
          },
          include: { glAccount: { select: { id: true, code: true, name: true } } },
        });

        await this.ledgerService.recordFinancialAuditInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          branchId: dto.branchId,
          actorUserId: actor.userId,
          action: 'BANK_ACCOUNT_CREATED',
          entityType: 'bank_account',
          entityId: bank.id,
          afterState: { code: bank.code, glAccountId: bank.glAccountId },
          correlationId: meta.requestId,
        });

        return bank;
      },
    );
  }

  async listPayments(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AccountingScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_PAYMENT_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.PaymentWhereInput = { tenantId, ...locationFilter };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.payment.findMany({
            where,
            skip,
            take: limit,
            include: {
              party: { select: { id: true, code: true, name: true } },
              bankAccount: { select: { id: true, code: true, name: true, currency: true } },
              journalEntry: { select: { id: true, entryNumber: true, status: true } },
              allocations: {
                include: {
                  arInvoice: { select: { id: true, invoiceNumber: true } },
                  apBill: { select: { id: true, billNumber: true } },
                },
              },
            },
            orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.payment.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async createPayment(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreatePaymentDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_PAYMENT_MANAGE,
      { companyId: dto.companyId, branchId: dto.branchId },
    );

    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => this.createPaymentInTx(tx, tenantId, actor, dto, meta),
    );

    await this.ledgerService.dispatchEvents(result.committedEvents);
    return result.payment;
  }

  async createPaymentInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actor: AuthenticatedUser,
    dto: CreatePaymentDto,
    meta: RequestClientMeta,
  ) {
    const idemKey = dto.idempotencyKey?.trim() || `PAY-${crypto.randomUUID()}`;
    await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);

    const dup = await tx.payment.findUnique({
      where: { companyId_idempotencyKey: { companyId: dto.companyId, idempotencyKey: idemKey } },
    });
    if (dup) throw new ConflictException(`Duplicate payment prevented for '${idemKey}'`);

    const [company, bankAccount] = await Promise.all([
      tx.company.findFirst({ where: { id: dto.companyId, tenantId, deletedAt: null } }),
      tx.bankAccount.findFirst({ where: { id: dto.bankAccountId, companyId: dto.companyId, isActive: true } }),
    ]);
    if (!company || !bankAccount) throw new NotFoundException('Company or active bank account not found');

    const paymentDate = new Date(dto.paymentDate);
    const txCurr = (dto.currency || bankAccount.currency || company.baseCurrency).toUpperCase();
    const fxRate = await this.ledgerService.resolveExchangeRate(
      tx,
      dto.companyId,
      txCurr,
      company.baseCurrency,
      paymentDate,
      dto.exchangeRate,
    );
    const amount = roundMoney(dto.amount);
    const baseAmount = convertToBaseCurrency(amount, fxRate);

    const isInbound =
      dto.paymentType === PaymentType.CUSTOMER_RECEIPT ||
      dto.paymentType === PaymentType.SUPPLIER_REFUND;
    const direction = isInbound ? PaymentDirection.INBOUND : PaymentDirection.OUTBOUND;

    const ruleEvent =
      dto.paymentType === PaymentType.CUSTOMER_RECEIPT
        ? PostingEventType.PAYMENT_RECEIPT
        : dto.paymentType === PaymentType.COMMISSION_PAYOUT
          ? PostingEventType.COMMISSION_PAYOUT
          : dto.paymentType === PaymentType.CUSTOMER_REFUND
            ? PostingEventType.CUSTOMER_REFUND
            : PostingEventType.PAYMENT_DISBURSEMENT;
    const rule = await this.ledgerService.getActivePostingRule(tx, dto.companyId, ruleEvent);

    const counterpartyAccountId =
      dto.offsetAccountId ?? (isInbound ? rule.creditAccountId : rule.debitAccountId);
    const payNumber = generateRecordCode('PAY');

    const lines = isInbound
      ? [
          {
            accountId: bankAccount.glAccountId,
            partyId: dto.partyId ?? null,
            description: `${payNumber} Deposit into ${bankAccount.code}`,
            debitAmount: amount,
            creditAmount: 0,
          },
          {
            accountId: counterpartyAccountId,
            partyId: dto.partyId ?? null,
            description: `${payNumber} ${dto.paymentType}`,
            debitAmount: 0,
            creditAmount: amount,
          },
        ]
      : [
          {
            accountId: counterpartyAccountId,
            partyId: dto.partyId ?? null,
            description: `${payNumber} ${dto.paymentType}`,
            debitAmount: amount,
            creditAmount: 0,
          },
          {
            accountId: bankAccount.glAccountId,
            partyId: dto.partyId ?? null,
            description: `${payNumber} Disbursement from ${bankAccount.code}`,
            debitAmount: 0,
            creditAmount: amount,
          },
        ];

    const { entry, committedEvents } = await this.ledgerService.createAndPostJournalInTx(tx, {
      tenantId,
      companyId: dto.companyId,
      branchId: dto.branchId ?? null,
      entryDate: paymentDate,
      sourceType:
        dto.paymentType === PaymentType.CUSTOMER_REFUND ||
        dto.paymentType === PaymentType.SUPPLIER_REFUND
          ? JournalSourceType.REFUND
          : dto.paymentType === PaymentType.COMMISSION_PAYOUT
            ? JournalSourceType.COMMISSION
            : JournalSourceType.PAYMENT,
      sourceId: payNumber,
      referenceNumber: dto.referenceNumber ?? payNumber,
      description: `${payNumber} · ${dto.paymentType}`,
      currency: txCurr,
      exchangeRate: fxRate,
      requiresApproval: false,
      postImmediately: true,
      idempotencyKey: `JE:${idemKey}`,
      createdByUserId: actor.userId,
      correlationId: meta.requestId,
      lines,
    });

    const payment = await tx.payment.create({
      data: {
        tenantId,
        companyId: dto.companyId,
        branchId: dto.branchId ?? null,
        paymentNumber: payNumber,
        direction,
        paymentType: dto.paymentType,
        partyId: dto.partyId ?? null,
        bankAccountId: bankAccount.id,
        paymentMethod: dto.paymentMethod ?? PaymentMethod.BANK_TRANSFER,
        paymentDate,
        currency: txCurr,
        exchangeRate: fxRate,
        amount,
        baseAmount,
        unallocatedAmount: amount,
        referenceNumber: dto.referenceNumber ?? null,
        notes: dto.notes?.trim() ?? null,
        status: PaymentStatus.POSTED,
        journalEntryId: entry.id,
        idempotencyKey: idemKey,
        createdByUserId: actor.userId,
      },
    });

    const payEvt = await this.domainEventsService.recordInTransaction(tx, {
      tenantId,
      companyId: dto.companyId,
      branchId: dto.branchId,
      aggregateType: 'PAYMENT',
      aggregateId: payment.id,
      eventName: DOMAIN_EVENT_NAMES.ACCOUNTING_PAYMENT_POSTED,
      correlationId: meta.requestId,
      idempotencyKey: `EVT:PAY:${payment.id}`,
      payload: {
        paymentId: payment.id,
        paymentNumber: payment.paymentNumber,
        direction,
        amount,
        baseAmount,
        currency: txCurr,
      },
    });
    committedEvents.push(payEvt);

    if (dto.allocations && dto.allocations.length > 0) {
      const allocEvents = await this.applyPaymentAllocationsInTx(tx, {
        tenantId,
        companyId: dto.companyId,
        baseCurrency: company.baseCurrency,
        paymentId: payment.id,
        actorUserId: actor.userId,
        allocations: dto.allocations,
        correlationId: meta.requestId,
      });
      committedEvents.push(...allocEvents);
    }

    const hydrated = await tx.payment.findUnique({
      where: { id: payment.id },
      include: {
        party: { select: { id: true, code: true, name: true } },
        bankAccount: { select: { id: true, code: true, name: true } },
        journalEntry: { select: { id: true, entryNumber: true, status: true } },
        allocations: true,
      },
    });

    return { payment: hydrated!, committedEvents };
  }

  async allocatePayment(
    tenantId: string,
    paymentId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: AllocatePaymentDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId },
      async (tx) => {
        const payment = await tx.payment.findFirst({ where: { id: paymentId, tenantId } });
        if (!payment) throw new NotFoundException('Payment was not found');
        assertRecordScopeAccess(
          this.rbacService,
          scope,
          PERMISSION_KEYS.ACCOUNTING_PAYMENT_MANAGE,
          { companyId: payment.companyId, branchId: payment.branchId },
        );

        const company = await tx.company.findUnique({ where: { id: payment.companyId } });
        const committedEvents = await this.applyPaymentAllocationsInTx(tx, {
          tenantId,
          companyId: payment.companyId,
          baseCurrency: company?.baseCurrency ?? 'USD',
          paymentId: payment.id,
          actorUserId: actor.userId,
          allocations: dto.allocations,
          correlationId: meta.requestId,
        });

        const updated = await tx.payment.findUnique({
          where: { id: payment.id },
          include: { allocations: true },
        });
        return { payment: updated!, committedEvents };
      },
    );

    await this.ledgerService.dispatchEvents(result.committedEvents);
    return result.payment;
  }

  async applyPaymentAllocationsInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      companyId: string;
      baseCurrency: string;
      paymentId: string;
      actorUserId: string;
      allocations: Array<{ arInvoiceId?: string; apBillId?: string; allocatedAmount: number }>;
      correlationId?: string;
    },
  ): Promise<CommittedDomainEventRef[]> {
    const payment = await tx.payment.findFirst({ where: { id: params.paymentId, companyId: params.companyId } });
    if (!payment) throw new NotFoundException('Payment not found');

    let remainingUnallocated = Number(payment.unallocatedAmount);
    const committedEvents: CommittedDomainEventRef[] = [];
    const paymentRate = Number(payment.exchangeRate);

    for (const line of params.allocations) {
      const allocAmt = roundMoney(line.allocatedAmount);
      if (allocAmt <= 0 || allocAmt > remainingUnallocated) {
        throw new BadRequestException(
          `Allocation ${allocAmt} exceeds remaining unallocated payment (${remainingUnallocated})`,
        );
      }

      if (line.arInvoiceId && line.apBillId) {
        throw new BadRequestException('Allocation cannot reference both AR invoice and AP bill');
      }
      if (!line.arInvoiceId && !line.apBillId) {
        throw new BadRequestException('Allocation must reference either arInvoiceId or apBillId');
      }

      if (line.arInvoiceId) {
        const inv = await tx.arInvoice.findFirst({
          where: { id: line.arInvoiceId, companyId: params.companyId },
        });
        if (!inv) throw new NotFoundException('Target AR invoice not found');
        if (inv.currency !== payment.currency) {
          throw new BadRequestException(
            `Currency mismatch between payment (${payment.currency}) and invoice (${inv.currency})`,
          );
        }
        const currBal = Number(inv.balanceAmount);
        if (allocAmt > currBal) {
          throw new BadRequestException(
            `Allocation ${allocAmt} exceeds open AR invoice balance ${currBal}`,
          );
        }

        const fxDiff = calculateRealizedFxGainLoss({
          direction: 'INBOUND',
          settledForeignAmount: allocAmt,
          documentRate: Number(inv.exchangeRate),
          paymentRate,
        });
        const baseAlloc = convertToBaseCurrency(allocAmt, paymentRate);

        await tx.paymentAllocation.create({
          data: {
            companyId: params.companyId,
            paymentId: payment.id,
            arInvoiceId: inv.id,
            allocatedAmount: allocAmt,
            baseAllocatedAmount: baseAlloc,
            fxGainLoss: fxDiff,
          },
        });

        const nextPaid = roundMoney(Number(inv.paidAmount) + allocAmt);
        const nextBalance = roundMoney(currBal - allocAmt);
        const arInvUpdate = await tx.arInvoice.updateMany({
          where: { id: inv.id, balanceAmount: currBal },
          data: {
            paidAmount: nextPaid,
            balanceAmount: nextBalance,
            status: nextBalance <= 0 ? ArApDocumentStatus.PAID : ArApDocumentStatus.PARTIALLY_PAID,
          },
        });
        if (arInvUpdate.count === 0) {
          throw new ConflictException(
            `Concurrent allocation collision on AR invoice '${inv.invoiceNumber}'; retry request`,
          );
        }

        if (fxDiff !== 0) {
          const fxAccount = await tx.account.findFirst({
            where: { companyId: params.companyId, accountSubType: AccountSubType.FX_GAIN_LOSS, isActive: true },
          });
          const arAccount = await tx.account.findFirst({
            where: { companyId: params.companyId, accountSubType: AccountSubType.ACCOUNTS_RECEIVABLE, isActive: true },
          });
          if (fxAccount && arAccount) {
            const absFx = roundMoney(Math.abs(fxDiff));
            const { committedEvents: fxEvts } = await this.ledgerService.createAndPostJournalInTx(tx, {
              tenantId: params.tenantId,
              companyId: params.companyId,
              branchId: payment.branchId,
              entryDate: payment.paymentDate,
              sourceType: JournalSourceType.PAYMENT,
              sourceId: payment.id,
              referenceNumber: inv.invoiceNumber,
              description: `Realized FX ${fxDiff > 0 ? 'Gain' : 'Loss'} on ${inv.invoiceNumber}`,
              currency: params.baseCurrency,
              exchangeRate: 1,
              requiresApproval: false,
              postImmediately: true,
              idempotencyKey: `FX:AR:${payment.id}:${inv.id}`,
              createdByUserId: params.actorUserId,
              correlationId: params.correlationId,
              lines:
                fxDiff > 0
                  ? [
                      { accountId: arAccount.id, partyId: inv.partyId, debitAmount: absFx, creditAmount: 0 },
                      { accountId: fxAccount.id, partyId: inv.partyId, debitAmount: 0, creditAmount: absFx },
                    ]
                  : [
                      { accountId: fxAccount.id, partyId: inv.partyId, debitAmount: absFx, creditAmount: 0 },
                      { accountId: arAccount.id, partyId: inv.partyId, debitAmount: 0, creditAmount: absFx },
                    ],
            });
            committedEvents.push(...fxEvts);
          }
        }
      } else if (line.apBillId) {
        const bill = await tx.apBill.findFirst({
          where: { id: line.apBillId, companyId: params.companyId },
        });
        if (!bill) throw new NotFoundException('Target AP bill not found');
        if (bill.currency !== payment.currency) {
          throw new BadRequestException(
            `Currency mismatch between payment (${payment.currency}) and bill (${bill.currency})`,
          );
        }
        const currBal = Number(bill.balanceAmount);
        if (allocAmt > currBal) {
          throw new BadRequestException(
            `Allocation ${allocAmt} exceeds open AP bill balance ${currBal}`,
          );
        }

        const fxDiff = calculateRealizedFxGainLoss({
          direction: 'OUTBOUND',
          settledForeignAmount: allocAmt,
          documentRate: Number(bill.exchangeRate),
          paymentRate,
        });
        const baseAlloc = convertToBaseCurrency(allocAmt, paymentRate);

        await tx.paymentAllocation.create({
          data: {
            companyId: params.companyId,
            paymentId: payment.id,
            apBillId: bill.id,
            allocatedAmount: allocAmt,
            baseAllocatedAmount: baseAlloc,
            fxGainLoss: fxDiff,
          },
        });

        const nextPaid = roundMoney(Number(bill.paidAmount) + allocAmt);
        const nextBalance = roundMoney(currBal - allocAmt);
        const apBillUpdate = await tx.apBill.updateMany({
          where: { id: bill.id, balanceAmount: currBal },
          data: {
            paidAmount: nextPaid,
            balanceAmount: nextBalance,
            status: nextBalance <= 0 ? ArApDocumentStatus.PAID : ArApDocumentStatus.PARTIALLY_PAID,
          },
        });
        if (apBillUpdate.count === 0) {
          throw new ConflictException(
            `Concurrent allocation collision on AP bill '${bill.billNumber}'; retry request`,
          );
        }

        if (fxDiff !== 0) {
          const fxAccount = await tx.account.findFirst({
            where: { companyId: params.companyId, accountSubType: AccountSubType.FX_GAIN_LOSS, isActive: true },
          });
          const apAccount = await tx.account.findFirst({
            where: { companyId: params.companyId, accountSubType: AccountSubType.ACCOUNTS_PAYABLE, isActive: true },
          });
          if (fxAccount && apAccount) {
            const absFx = roundMoney(Math.abs(fxDiff));
            const { committedEvents: fxEvts } = await this.ledgerService.createAndPostJournalInTx(tx, {
              tenantId: params.tenantId,
              companyId: params.companyId,
              branchId: payment.branchId,
              entryDate: payment.paymentDate,
              sourceType: JournalSourceType.PAYMENT,
              sourceId: payment.id,
              referenceNumber: bill.billNumber,
              description: `Realized FX ${fxDiff > 0 ? 'Gain' : 'Loss'} on ${bill.billNumber}`,
              currency: params.baseCurrency,
              exchangeRate: 1,
              requiresApproval: false,
              postImmediately: true,
              idempotencyKey: `FX:AP:${payment.id}:${bill.id}`,
              createdByUserId: params.actorUserId,
              correlationId: params.correlationId,
              lines:
                fxDiff > 0
                  ? [
                      { accountId: apAccount.id, partyId: bill.partyId, debitAmount: absFx, creditAmount: 0 },
                      { accountId: fxAccount.id, partyId: bill.partyId, debitAmount: 0, creditAmount: absFx },
                    ]
                  : [
                      { accountId: fxAccount.id, partyId: bill.partyId, debitAmount: absFx, creditAmount: 0 },
                      { accountId: apAccount.id, partyId: bill.partyId, debitAmount: 0, creditAmount: absFx },
                    ],
            });
            committedEvents.push(...fxEvts);
          }
        }
      }

      remainingUnallocated = roundMoney(remainingUnallocated - allocAmt);
    }

    const payUpdate = await tx.payment.updateMany({
      where: { id: payment.id, unallocatedAmount: Number(payment.unallocatedAmount) },
      data: { unallocatedAmount: remainingUnallocated },
    });
    if (payUpdate.count === 0) {
      throw new ConflictException(
        `Concurrent allocation collision on payment '${payment.paymentNumber}'; retry request`,
      );
    }

    return committedEvents;
  }

  // ===========================================================================
  // Expenses (Submit -> Approve -> Post to GL / AP or Bank)
  // ===========================================================================

  async listExpenses(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AccountingScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_EXPENSE_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.ExpenseWhereInput = { tenantId, ...locationFilter };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.expense.findMany({
            where,
            skip,
            take: limit,
            include: {
              expenseAccount: { select: { id: true, code: true, name: true } },
              paymentBankAccount: { select: { id: true, code: true, name: true } },
              submittedBy: { select: { id: true, displayName: true } },
              approvedBy: { select: { id: true, displayName: true } },
              journalEntry: { select: { id: true, entryNumber: true, status: true } },
            },
            orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.expense.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async createExpense(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateExpenseDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_EXPENSE_CREATE,
      { companyId: dto.companyId, branchId: dto.branchId },
    );

    const idemKey = dto.idempotencyKey?.trim() || `EXP-${crypto.randomUUID()}`;

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);
        const dup = await tx.expense.findUnique({
          where: { companyId_idempotencyKey: { companyId: dto.companyId, idempotencyKey: idemKey } },
        });
        if (dup) throw new ConflictException(`Duplicate expense prevented for '${idemKey}'`);

        const [company, expAccount, taxRate] = await Promise.all([
          tx.company.findFirst({ where: { id: dto.companyId, tenantId, deletedAt: null } }),
          tx.account.findFirst({
            where: { id: dto.expenseAccountId, companyId: dto.companyId, isActive: true, allowPosting: true },
          }),
          dto.taxRateId
            ? tx.taxRate.findFirst({ where: { id: dto.taxRateId, companyId: dto.companyId } })
            : Promise.resolve(null),
        ]);
        if (!company || !expAccount) throw new NotFoundException('Company or expense GL account not found');

        if (dto.paymentBankAccountId) {
          const bank = await tx.bankAccount.findFirst({
            where: { id: dto.paymentBankAccountId, companyId: dto.companyId, isActive: true },
          });
          if (!bank) throw new NotFoundException('Selected bank account not found');
        }

        const expDate = new Date(dto.expenseDate);
        const txCurr = (dto.currency || company.baseCurrency).toUpperCase();
        const fxRate = await this.ledgerService.resolveExchangeRate(
          tx,
          dto.companyId,
          txCurr,
          company.baseCurrency,
          expDate,
          dto.exchangeRate,
        );

        const split = calculateTaxSplit(
          dto.amount,
          taxRate ? Number(taxRate.ratePercent) : 0,
          taxRate?.isInclusive ?? false,
        );
        const baseTotal = convertToBaseCurrency(split.totalAmount, fxRate);

        const expense = await tx.expense.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            expenseNumber: generateRecordCode('EXP'),
            vendorPartyId: dto.vendorPartyId ?? null,
            submittedByUserId: actor.userId,
            expenseAccountId: expAccount.id,
            paymentBankAccountId: dto.paymentBankAccountId ?? null,
            taxRateId: dto.taxRateId ?? null,
            expenseDate: expDate,
            currency: txCurr,
            exchangeRate: fxRate,
            netAmount: split.netAmount,
            taxAmount: split.taxAmount,
            totalAmount: split.totalAmount,
            baseTotalAmount: baseTotal,
            description: dto.description.trim(),
            receiptRef: dto.receiptRef?.trim() ?? null,
            status: ExpenseStatus.SUBMITTED,
            idempotencyKey: idemKey,
          },
          include: {
            expenseAccount: { select: { id: true, code: true, name: true } },
            paymentBankAccount: { select: { id: true, code: true, name: true } },
          },
        });

        await this.ledgerService.recordFinancialAuditInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          branchId: dto.branchId,
          actorUserId: actor.userId,
          action: 'EXPENSE_SUBMITTED',
          entityType: 'expense',
          entityId: expense.id,
          afterState: { expenseNumber: expense.expenseNumber, totalAmount: split.totalAmount },
          correlationId: meta.requestId,
        });

        return expense;
      },
    );
  }

  async approveAndPostExpense(
    tenantId: string,
    expenseId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId },
      async (tx) => {
        const exp = await tx.expense.findFirst({ where: { id: expenseId, tenantId } });
        if (!exp) throw new NotFoundException('Expense record was not found');
        assertRecordScopeAccess(
          this.rbacService,
          scope,
          PERMISSION_KEYS.ACCOUNTING_EXPENSE_APPROVE,
          { companyId: exp.companyId, branchId: exp.branchId },
        );
        if (exp.status !== ExpenseStatus.SUBMITTED && exp.status !== ExpenseStatus.APPROVED) {
          throw new BadRequestException(`Expense '${exp.expenseNumber}' is already ${exp.status}`);
        }

        const rule = await this.ledgerService.getActivePostingRule(
          tx,
          exp.companyId,
          PostingEventType.EXPENSE_CLAIM,
        );
        const taxRate = exp.taxRateId
          ? await tx.taxRate.findUnique({ where: { id: exp.taxRateId } })
          : null;
        const taxAccountId = taxRate?.inputAccountId || rule.taxAccountId || exp.expenseAccountId;

        let creditAccountId = rule.creditAccountId; // Accounts Payable
        if (exp.paymentBankAccountId) {
          const bank = await tx.bankAccount.findUnique({ where: { id: exp.paymentBankAccountId } });
          if (bank) creditAccountId = bank.glAccountId;
        }

        const netAmt = Number(exp.netAmount);
        const taxAmt = Number(exp.taxAmount);
        const totAmt = Number(exp.totalAmount);

        const lines = [
          {
            accountId: exp.expenseAccountId,
            partyId: exp.vendorPartyId,
            description: `${exp.expenseNumber}: ${exp.description}`,
            debitAmount: netAmt,
            creditAmount: 0,
          },
          ...(taxAmt > 0
            ? [
                {
                  accountId: taxAccountId,
                  partyId: exp.vendorPartyId,
                  taxRateId: exp.taxRateId,
                  description: `Input Tax on ${exp.expenseNumber}`,
                  debitAmount: taxAmt,
                  creditAmount: 0,
                },
              ]
            : []),
          {
            accountId: creditAccountId,
            partyId: exp.vendorPartyId,
            description: `Settlement ${exp.expenseNumber}`,
            debitAmount: 0,
            creditAmount: totAmt,
          },
        ];

        const { entry, committedEvents } = await this.ledgerService.createAndPostJournalInTx(tx, {
          tenantId,
          companyId: exp.companyId,
          branchId: exp.branchId,
          entryDate: exp.expenseDate,
          sourceType: JournalSourceType.EXPENSE,
          sourceId: exp.id,
          referenceNumber: exp.receiptRef ?? exp.expenseNumber,
          description: `${exp.expenseNumber} · ${exp.description}`,
          currency: exp.currency,
          exchangeRate: Number(exp.exchangeRate),
          requiresApproval: false,
          postImmediately: true,
          idempotencyKey: `JE:EXP:${exp.id}`,
          createdByUserId: actor.userId,
          correlationId: meta.requestId,
          lines,
        });

        let apBillId: string | null = null;
        if (!exp.paymentBankAccountId) {
          const ap = await tx.apBill.create({
            data: {
              tenantId,
              companyId: exp.companyId,
              branchId: exp.branchId,
              partyId: exp.vendorPartyId ?? null,
              documentType: ArApDocumentType.EXPENSE_PAYABLE,
              billNumber: generateRecordCode('EXPBILL'),
              vendorInvoiceNo: exp.receiptRef ?? exp.expenseNumber,
              issueDate: exp.expenseDate,
              dueDate: exp.expenseDate,
              currency: exp.currency,
              exchangeRate: Number(exp.exchangeRate),
              subtotal: netAmt,
              taxAmount: taxAmt,
              totalAmount: totAmt,
              baseTotalAmount: Number(exp.baseTotalAmount),
              paidAmount: 0,
              balanceAmount: totAmt,
              status: ArApDocumentStatus.OPEN,
              journalEntryId: entry.id,
              idempotencyKey: `AP:EXP:${exp.id}`,
            },
          });
          apBillId = ap.id;
        }

        const posted = await tx.expense.update({
          where: { id: exp.id },
          data: {
            status: ExpenseStatus.POSTED,
            approvedByUserId: actor.userId,
            approvedAt: new Date(),
            apBillId,
            journalEntryId: entry.id,
          },
          include: {
            expenseAccount: { select: { id: true, code: true, name: true } },
            journalEntry: { select: { id: true, entryNumber: true, status: true } },
          },
        });

        const evt = await this.domainEventsService.recordInTransaction(tx, {
          tenantId,
          companyId: exp.companyId,
          branchId: exp.branchId,
          aggregateType: 'EXPENSE',
          aggregateId: posted.id,
          eventName: DOMAIN_EVENT_NAMES.ACCOUNTING_EXPENSE_POSTED,
          correlationId: meta.requestId,
          idempotencyKey: `EVT:EXP:${posted.id}`,
          payload: {
            expenseId: posted.id,
            expenseNumber: posted.expenseNumber,
            totalAmount: totAmt,
            journalEntryId: entry.id,
          },
        });
        committedEvents.push(evt);

        return { expense: posted, committedEvents };
      },
    );

    await this.ledgerService.dispatchEvents(result.committedEvents);
    return result.expense;
  }

  // ===========================================================================
  // Commissions (Accrual & Payout Posting Rules)
  // ===========================================================================

  async listCommissions(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AccountingScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_AP_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.commissionRecord.findMany({
          where: { tenantId, ...locationFilter },
          include: {
            salesperson: { select: { id: true, displayName: true, email: true } },
            accrualJournal: { select: { id: true, entryNumber: true, status: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
    );
  }

  async recordCommission(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateCommissionDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_AP_MANAGE,
      { companyId: dto.companyId, branchId: dto.branchId },
    );

    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => this.recordCommissionInTx(tx, tenantId, actor, dto, meta),
    );

    await this.ledgerService.dispatchEvents(result.committedEvents);
    return result.record;
  }

  async recordCommissionInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actor: AuthenticatedUser,
    dto: CreateCommissionDto,
    meta: RequestClientMeta,
  ) {
    const idemKey = dto.idempotencyKey?.trim() || `COMM-${crypto.randomUUID()}`;
    await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);
    const dup = await tx.commissionRecord.findUnique({
      where: { companyId_idempotencyKey: { companyId: dto.companyId, idempotencyKey: idemKey } },
    });
    if (dup) throw new ConflictException(`Duplicate commission prevented for '${idemKey}'`);

    const [company, sp] = await Promise.all([
      tx.company.findFirst({ where: { id: dto.companyId, tenantId, deletedAt: null } }),
      tx.user.findUnique({ where: { id: dto.salespersonUserId } }),
    ]);
    if (!company || !sp) throw new NotFoundException('Company or salesperson not found');

    const commissionAmount = roundMoney((dto.baseSalesAmount * dto.commissionRatePercent) / 100);
    if (commissionAmount <= 0) throw new BadRequestException('Calculated commission must be > 0');

    const postDate = dto.postingDate ? new Date(dto.postingDate) : new Date();
    const accRule = await this.ledgerService.getActivePostingRule(
      tx,
      dto.companyId,
      PostingEventType.COMMISSION_ACCRUAL,
    );
    const commNum = generateRecordCode('COMM');

    const { entry: accrualJe, committedEvents } = await this.ledgerService.createAndPostJournalInTx(tx, {
      tenantId,
      companyId: dto.companyId,
      branchId: dto.branchId ?? null,
      entryDate: postDate,
      sourceType: JournalSourceType.COMMISSION,
      sourceId: commNum,
      referenceNumber: dto.sourceRef,
      description: `Commission Accrual ${commNum} for ${sp.displayName} (${dto.sourceRef})`,
      currency: company.baseCurrency,
      exchangeRate: 1,
      requiresApproval: false,
      postImmediately: true,
      idempotencyKey: `JE:COMM:${idemKey}`,
      createdByUserId: actor.userId,
      correlationId: meta.requestId,
      lines: [
        { accountId: accRule.debitAccountId, debitAmount: commissionAmount, creditAmount: 0 },
        { accountId: accRule.creditAccountId, debitAmount: 0, creditAmount: commissionAmount },
      ],
    });

    let payoutPaymentId: string | null = null;
    if (dto.bankAccountId) {
      const bank = await tx.bankAccount.findFirst({
        where: { id: dto.bankAccountId, companyId: dto.companyId, isActive: true },
      });
      if (!bank) throw new NotFoundException('Payout bank account not found');
      const payRule = await this.ledgerService.getActivePostingRule(
        tx,
        dto.companyId,
        PostingEventType.COMMISSION_PAYOUT,
      );
      const { entry: payJe, committedEvents: payEvts } = await this.ledgerService.createAndPostJournalInTx(tx, {
        tenantId,
        companyId: dto.companyId,
        branchId: dto.branchId ?? null,
        entryDate: postDate,
        sourceType: JournalSourceType.COMMISSION,
        sourceId: commNum,
        referenceNumber: dto.sourceRef,
        description: `Commission Payout ${commNum} to ${sp.displayName}`,
        currency: company.baseCurrency,
        exchangeRate: 1,
        requiresApproval: false,
        postImmediately: true,
        idempotencyKey: `JE:COMMPAY:${idemKey}`,
        createdByUserId: actor.userId,
        correlationId: meta.requestId,
        lines: [
          { accountId: payRule.debitAccountId, debitAmount: commissionAmount, creditAmount: 0 },
          { accountId: bank.glAccountId, debitAmount: 0, creditAmount: commissionAmount },
        ],
      });
      committedEvents.push(...payEvts);
      const payout = await tx.payment.create({
        data: {
          tenantId,
          companyId: dto.companyId,
          branchId: dto.branchId ?? null,
          paymentNumber: generateRecordCode('PAYC'),
          direction: PaymentDirection.OUTBOUND,
          paymentType: PaymentType.COMMISSION_PAYOUT,
          bankAccountId: bank.id,
          paymentMethod: PaymentMethod.BANK_TRANSFER,
          paymentDate: postDate,
          currency: company.baseCurrency,
          exchangeRate: 1,
          amount: commissionAmount,
          baseAmount: commissionAmount,
          unallocatedAmount: 0,
          status: PaymentStatus.POSTED,
          journalEntryId: payJe.id,
          idempotencyKey: `PAY:COMM:${idemKey}`,
          createdByUserId: actor.userId,
        },
      });
      payoutPaymentId = payout.id;
    }

    const record = await tx.commissionRecord.create({
      data: {
        tenantId,
        companyId: dto.companyId,
        branchId: dto.branchId ?? null,
        commissionNumber: commNum,
        salespersonUserId: sp.id,
        sourceRef: dto.sourceRef.trim(),
        baseSalesAmount: dto.baseSalesAmount,
        commissionRatePercent: dto.commissionRatePercent,
        commissionAmount,
        currency: company.baseCurrency,
        status: payoutPaymentId ? CommissionStatus.PAID : CommissionStatus.POSTED,
        accrualJournalId: accrualJe.id,
        payoutPaymentId,
        idempotencyKey: idemKey,
      },
      include: {
        salesperson: { select: { id: true, displayName: true, email: true } },
        accrualJournal: { select: { id: true, entryNumber: true } },
      },
    });

    return { record, committedEvents };
  }

  // ===========================================================================
  // Bank Reconciliation Workflow
  // ===========================================================================

  async listBankStatements(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AccountingScopeQueryDto,
  ) {
    const companyFilter = buildScopedCompanyFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_BANK_READ,
      query.companyId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.bankStatement.findMany({
          where: { tenantId, ...companyFilter },
          include: {
            bankAccount: { select: { id: true, code: true, name: true, currency: true } },
            lines: true,
          },
          orderBy: { statementDate: 'desc' },
        }),
    );
  }

  async createBankStatement(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateBankStatementDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_RECONCILE_MANAGE,
      { companyId: dto.companyId },
    );

    const netDelta = roundMoney(dto.lines.reduce((s, l) => s + Number(l.amount), 0));
    const computedClose = roundMoney(dto.openingBalance + netDelta);
    if (computedClose !== roundMoney(dto.closingBalance)) {
      throw new BadRequestException(
        `Bank statement is internally unbalanced: opening (${dto.openingBalance}) + lines (${netDelta}) = ${computedClose} != closingBalance (${dto.closingBalance})`,
      );
    }

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        const bank = await tx.bankAccount.findFirst({
          where: { id: dto.bankAccountId, companyId: dto.companyId },
        });
        if (!bank) throw new NotFoundException('Bank account was not found');

        const stmt = await tx.bankStatement.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            bankAccountId: bank.id,
            statementNumber: generateRecordCode('STMT'),
            statementDate: new Date(dto.statementDate),
            openingBalance: roundMoney(dto.openingBalance),
            closingBalance: roundMoney(dto.closingBalance),
            status: BankStatementStatus.OPEN,
            createdByUserId: actor.userId,
          },
        });

        for (const line of dto.lines) {
          await tx.bankStatementLine.create({
            data: {
              companyId: dto.companyId,
              bankStatementId: stmt.id,
              lineDate: new Date(line.lineDate),
              description: line.description.trim(),
              reference: line.reference?.trim() ?? null,
              amount: roundMoney(line.amount),
              status: BankStatementLineStatus.UNMATCHED,
            },
          });
        }

        await this.ledgerService.recordFinancialAuditInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          actorUserId: actor.userId,
          action: 'BANK_STATEMENT_IMPORTED',
          entityType: 'bank_statement',
          entityId: stmt.id,
          afterState: { statementNumber: stmt.statementNumber, closingBalance: Number(stmt.closingBalance) },
          correlationId: meta.requestId,
        });

        return tx.bankStatement.findUnique({
          where: { id: stmt.id },
          include: { bankAccount: true, lines: true },
        });
      },
    );
  }

  async matchBankStatementLine(
    tenantId: string,
    statementId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: MatchBankStatementLineDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId },
      async (tx) => {
        const stmt = await tx.bankStatement.findFirst({
          where: { id: statementId, tenantId },
          include: { bankAccount: true },
        });
        if (!stmt) throw new NotFoundException('Bank statement was not found');
        assertRecordScopeAccess(
          this.rbacService,
          scope,
          PERMISSION_KEYS.ACCOUNTING_RECONCILE_MANAGE,
          { companyId: stmt.companyId },
        );
        if (stmt.status === BankStatementStatus.RECONCILED) {
          throw new BadRequestException('Reconciled bank statements cannot be altered');
        }

        const line = await tx.bankStatementLine.findFirst({
          where: { id: dto.statementLineId, bankStatementId: stmt.id },
        });
        if (!line) throw new NotFoundException('Bank statement line not found');

        const lineAmt = Number(line.amount);
        const committedEvents: CommittedDomainEventRef[] = [];

        if (dto.adjustmentAccountId) {
          const absAmt = roundMoney(Math.abs(lineAmt));
          const isDeposit = lineAmt > 0;
          const { entry, committedEvents: adjEvts } = await this.ledgerService.createAndPostJournalInTx(tx, {
            tenantId,
            companyId: stmt.companyId,
            entryDate: line.lineDate,
            sourceType: JournalSourceType.PAYMENT,
            sourceId: line.id,
            referenceNumber: line.reference ?? stmt.statementNumber,
            description: `Bank Reconciliation Adjustment: ${line.description}`,
            currency: stmt.bankAccount.currency,
            exchangeRate: 1,
            requiresApproval: false,
            postImmediately: true,
            idempotencyKey: `RECON:ADJ:${line.id}`,
            createdByUserId: actor.userId,
            correlationId: meta.requestId,
            lines: isDeposit
              ? [
                  { accountId: stmt.bankAccount.glAccountId, debitAmount: absAmt, creditAmount: 0 },
                  { accountId: dto.adjustmentAccountId, debitAmount: 0, creditAmount: absAmt },
                ]
              : [
                  { accountId: dto.adjustmentAccountId, debitAmount: absAmt, creditAmount: 0 },
                  { accountId: stmt.bankAccount.glAccountId, debitAmount: 0, creditAmount: absAmt },
                ],
          });
          committedEvents.push(...adjEvts);

          await tx.bankStatementLine.update({
            where: { id: line.id },
            data: {
              status: BankStatementLineStatus.ADJUSTED,
              adjustmentJournalId: entry.id,
              matchedAt: new Date(),
            },
          });
        } else {
          let targetJournalLineId = dto.journalLineId ?? null;
          const matchedPaymentId = dto.paymentId ?? null;

          if (matchedPaymentId && !targetJournalLineId) {
            const payment = await tx.payment.findFirst({
              where: { id: matchedPaymentId, companyId: stmt.companyId },
            });
            if (!payment || !payment.journalEntryId) {
              throw new NotFoundException('Matched payment or its GL journal not found');
            }
            const jl = await tx.journalLine.findFirst({
              where: {
                journalEntryId: payment.journalEntryId,
                accountId: stmt.bankAccount.glAccountId,
              },
            });
            if (!jl) throw new BadRequestException('Payment journal does not touch this bank GL account');
            targetJournalLineId = jl.id;
          }

          if (!targetJournalLineId) {
            throw new BadRequestException('Provide paymentId, journalLineId, or adjustmentAccountId');
          }

          const jl = await tx.journalLine.findFirst({
            where: { id: targetJournalLineId, companyId: stmt.companyId },
          });
          if (!jl) throw new NotFoundException('Target journal line not found');

          const jlTxnNet = roundMoney(Number(jl.debitAmount) - Number(jl.creditAmount));
          const jlBaseNet = roundMoney(Number(jl.baseDebitAmount) - Number(jl.baseCreditAmount));
          let comparableLedgerAmt = jlTxnNet;
          if (jl.currency !== stmt.bankAccount.currency) {
            const company = await tx.company.findUnique({
              where: { id: stmt.companyId },
              select: { baseCurrency: true },
            });
            if (company && company.baseCurrency === stmt.bankAccount.currency) {
              comparableLedgerAmt = jlBaseNet;
            } else {
              throw new BadRequestException(
                `Ledger line currency (${jl.currency}) does not match bank account currency (${stmt.bankAccount.currency})`,
              );
            }
          }
          if (comparableLedgerAmt !== roundMoney(lineAmt)) {
            throw new BadRequestException(
              `Statement line amount (${lineAmt}) does not match ledger line amount (${comparableLedgerAmt})`,
            );
          }

          await tx.journalLine.update({
            where: { id: jl.id },
            data: { reconciledAt: new Date(), bankStatementLineId: line.id },
          });
          await tx.bankStatementLine.update({
            where: { id: line.id },
            data: {
              status: BankStatementLineStatus.MATCHED,
              matchedJournalLineId: jl.id,
              matchedPaymentId,
              matchedAt: new Date(),
            },
          });
        }

        const updatedStmt = await tx.bankStatement.findUnique({
          where: { id: stmt.id },
          include: { bankAccount: true, lines: true },
        });
        return { statement: updatedStmt!, committedEvents };
      },
    );

    await this.ledgerService.dispatchEvents(result.committedEvents);
    return result.statement;
  }

  async completeBankReconciliation(
    tenantId: string,
    statementId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId },
      async (tx) => {
        const stmt = await tx.bankStatement.findFirst({
          where: { id: statementId, tenantId },
          include: { lines: true, bankAccount: true },
        });
        if (!stmt) throw new NotFoundException('Bank statement was not found');
        assertRecordScopeAccess(
          this.rbacService,
          scope,
          PERMISSION_KEYS.ACCOUNTING_RECONCILE_MANAGE,
          { companyId: stmt.companyId },
        );

        const unmatched = stmt.lines.filter((l) => l.status === BankStatementLineStatus.UNMATCHED);
        if (unmatched.length > 0) {
          throw new BadRequestException(
            `Cannot complete reconciliation: ${unmatched.length} unmatched statement line(s) remain`,
          );
        }

        const reconciled = await tx.bankStatement.update({
          where: { id: stmt.id },
          data: {
            status: BankStatementStatus.RECONCILED,
            reconciledByUserId: actor.userId,
            reconciledAt: new Date(),
          },
          include: { bankAccount: true, lines: true },
        });

        await tx.bankAccount.update({
          where: { id: stmt.bankAccountId },
          data: {
            lastReconciledBalance: Number(stmt.closingBalance),
            lastReconciledAt: new Date(),
          },
        });

        await this.ledgerService.recordFinancialAuditInTx(tx, {
          tenantId,
          companyId: stmt.companyId,
          actorUserId: actor.userId,
          action: 'BANK_RECONCILIATION_COMPLETED',
          entityType: 'bank_statement',
          entityId: stmt.id,
          afterState: { closingBalance: Number(stmt.closingBalance) },
          correlationId: meta.requestId,
        });

        const evt = await this.domainEventsService.recordInTransaction(tx, {
          tenantId,
          companyId: stmt.companyId,
          aggregateType: 'BANK_STATEMENT',
          aggregateId: stmt.id,
          eventName: DOMAIN_EVENT_NAMES.ACCOUNTING_RECONCILIATION_COMPLETED,
          correlationId: meta.requestId,
          idempotencyKey: `EVT:RECON:${stmt.id}`,
          payload: {
            bankStatementId: stmt.id,
            bankAccountId: stmt.bankAccountId,
            closingBalance: Number(stmt.closingBalance),
          },
        });

        return { reconciled, committedEvents: [evt] };
      },
    );

    await this.ledgerService.dispatchEvents(result.committedEvents);
    return result.reconciled;
  }

  // ===========================================================================
  // Inventory & Procurement Domain Events -> Automated GL Valuation Posting
  // ===========================================================================

  async postInventoryDomainEvent(
    tenantId: string,
    eventId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId },
      async (tx) => {
        const evt = await tx.domainEvent.findFirst({ where: { id: eventId, tenantId } });
        if (!evt) throw new NotFoundException('Domain event was not found');
        assertRecordScopeAccess(
          this.rbacService,
          scope,
          PERMISSION_KEYS.ACCOUNTING_RULES_MANAGE,
          { companyId: evt.companyId, branchId: evt.branchId },
        );
        if (evt.status === DomainEventStatus.PROCESSED) {
          throw new ConflictException(`Domain event '${evt.eventName}' was already posted to the GL`);
        }

        const company = await tx.company.findUnique({ where: { id: evt.companyId } });
        const payload = (evt.payload ?? {}) as Record<string, unknown>;
        const postingDate = new Date(evt.occurredAt);
        let entry;
        const committedEvents: CommittedDomainEventRef[] = [];

        if (evt.eventName === DOMAIN_EVENT_NAMES.PROCUREMENT_GRN_POSTED) {
          const val = roundMoney(Number(payload.totalReceivedValue ?? 0));
          if (val > 0) {
            const rule = await this.ledgerService.getActivePostingRule(
              tx,
              evt.companyId,
              PostingEventType.INVENTORY_RECEIPT,
            );
            const res = await this.ledgerService.createAndPostJournalInTx(tx, {
              tenantId,
              companyId: evt.companyId,
              branchId: evt.branchId,
              entryDate: postingDate,
              sourceType: JournalSourceType.INVENTORY,
              sourceId: evt.aggregateId,
              referenceNumber: String(payload.grnNumber ?? evt.aggregateId),
              description: `Inventory Valuation Receipt · GRN ${String(payload.grnNumber ?? '')}`,
              currency: company?.baseCurrency ?? 'USD',
              exchangeRate: 1,
              requiresApproval: false,
              postImmediately: true,
              idempotencyKey: `GL:EVT:${evt.id}`,
              createdByUserId: actor.userId,
              correlationId: meta.requestId,
              lines: [
                { accountId: rule.debitAccountId, debitAmount: val, creditAmount: 0 },
                { accountId: rule.creditAccountId, debitAmount: 0, creditAmount: val },
              ],
            });
            entry = res.entry;
            committedEvents.push(...res.committedEvents);
          }
        } else if (evt.eventName === DOMAIN_EVENT_NAMES.PROCUREMENT_RETURN_POSTED) {
          const val = roundMoney(Number(payload.totalReturnValue ?? 0));
          if (val > 0) {
            const rule = await this.ledgerService.getActivePostingRule(
              tx,
              evt.companyId,
              PostingEventType.SUPPLIER_REFUND,
            );
            const res = await this.ledgerService.createAndPostJournalInTx(tx, {
              tenantId,
              companyId: evt.companyId,
              branchId: evt.branchId,
              entryDate: postingDate,
              sourceType: JournalSourceType.INVENTORY,
              sourceId: evt.aggregateId,
              referenceNumber: String(payload.returnNumber ?? evt.aggregateId),
              description: `Supplier Return Inventory Valuation · ${String(payload.returnNumber ?? '')}`,
              currency: company?.baseCurrency ?? 'USD',
              exchangeRate: 1,
              requiresApproval: false,
              postImmediately: true,
              idempotencyKey: `GL:EVT:${evt.id}`,
              createdByUserId: actor.userId,
              correlationId: meta.requestId,
              lines: [
                { accountId: rule.debitAccountId, debitAmount: val, creditAmount: 0 },
                { accountId: rule.creditAccountId, debitAmount: 0, creditAmount: val },
              ],
            });
            entry = res.entry;
            committedEvents.push(...res.committedEvents);
          }
        } else if (evt.eventName === DOMAIN_EVENT_NAMES.INVENTORY_STOCK_ISSUED) {
          const val = roundMoney(Number(payload.totalCost ?? 0));
          if (val > 0) {
            const rule = await this.ledgerService.getActivePostingRule(
              tx,
              evt.companyId,
              PostingEventType.INVENTORY_ISSUE,
            );
            const res = await this.ledgerService.createAndPostJournalInTx(tx, {
              tenantId,
              companyId: evt.companyId,
              branchId: evt.branchId,
              entryDate: postingDate,
              sourceType: JournalSourceType.INVENTORY,
              sourceId: evt.aggregateId,
              referenceNumber: String(payload.sku ?? evt.aggregateId),
              description: `COGS Valuation Issue · ${String(payload.sku ?? '')}`,
              currency: company?.baseCurrency ?? 'USD',
              exchangeRate: 1,
              requiresApproval: false,
              postImmediately: true,
              idempotencyKey: `GL:EVT:${evt.id}`,
              createdByUserId: actor.userId,
              correlationId: meta.requestId,
              lines: [
                { accountId: rule.debitAccountId, debitAmount: val, creditAmount: 0 },
                { accountId: rule.creditAccountId, debitAmount: 0, creditAmount: val },
              ],
            });
            entry = res.entry;
            committedEvents.push(...res.committedEvents);
          }
        } else if (
          evt.eventName === DOMAIN_EVENT_NAMES.INVENTORY_STOCK_ADJUSTED ||
          evt.eventName === DOMAIN_EVENT_NAMES.INVENTORY_COUNT_POSTED
        ) {
          const delta = roundMoney(
            Number(payload.netValuationDelta ?? payload.netVarianceValue ?? payload.valuationDelta ?? 0),
          );
          if (delta !== 0) {
            const absVal = roundMoney(Math.abs(delta));
            const rule = await this.ledgerService.getActivePostingRule(
              tx,
              evt.companyId,
              PostingEventType.INVENTORY_ADJUSTMENT,
            );
            const res = await this.ledgerService.createAndPostJournalInTx(tx, {
              tenantId,
              companyId: evt.companyId,
              branchId: evt.branchId,
              entryDate: postingDate,
              sourceType: JournalSourceType.INVENTORY,
              sourceId: evt.aggregateId,
              description: `Inventory Valuation Adjustment · ${evt.eventName}`,
              currency: company?.baseCurrency ?? 'USD',
              exchangeRate: 1,
              requiresApproval: false,
              postImmediately: true,
              idempotencyKey: `GL:EVT:${evt.id}`,
              createdByUserId: actor.userId,
              correlationId: meta.requestId,
              lines:
                delta > 0
                  ? [
                      { accountId: rule.debitAccountId, debitAmount: absVal, creditAmount: 0 },
                      { accountId: rule.creditAccountId, debitAmount: 0, creditAmount: absVal },
                    ]
                  : [
                      { accountId: rule.creditAccountId, debitAmount: absVal, creditAmount: 0 },
                      { accountId: rule.debitAccountId, debitAmount: 0, creditAmount: absVal },
                    ],
            });
            entry = res.entry;
            committedEvents.push(...res.committedEvents);
          }
        } else {
          throw new BadRequestException(`Event '${evt.eventName}' has no GL valuation rule mapping`);
        }

        await tx.domainEvent.update({
          where: { id: evt.id },
          data: { status: DomainEventStatus.PROCESSED },
        });

        return { eventId: evt.id, journalEntry: entry ?? null, committedEvents };
      },
    );

    await this.ledgerService.dispatchEvents(result.committedEvents);
    return { eventId: result.eventId, journalEntry: result.journalEntry };
  }
}
