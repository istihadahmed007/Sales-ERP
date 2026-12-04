import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  AccountSubType,
  AccountType,
  JournalEntryStatus,
  JournalSourceType,
  NormalBalance,
  PaymentType,
  Prisma,
} from '@prisma/client';
import { PERMISSION_KEYS } from '@salesflow/shared';
import crypto from 'node:crypto';
import { InMemoryPrismaService } from '../../../../test/helpers/in-memory-prisma';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { AccountingLedgerService } from './accounting-ledger.service';
import { AccountingSetupService } from './accounting-setup.service';
import { AccountingSubledgerService } from './accounting-subledger.service';

describe('Accounting Ledger Integrity & Transaction Rollbacks', () => {
  let prisma: InMemoryPrismaService;
  let ledgerService: AccountingLedgerService;
  let setupService: AccountingSetupService;
  let subledgerService: AccountingSubledgerService;

  const tenantId = crypto.randomUUID();
  const companyId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const customerId = crypto.randomUUID();
  const actor: AuthenticatedUser = {
    userId,
    sessionId: crypto.randomUUID(),
    email: 'cfo@example.com',
    displayName: 'Chief Accountant',
    tokenVersion: 1,
  };
  const ownerScope: ResolvedAuthorizationScope = {
    tenantId,
    membershipId: crypto.randomUUID(),
    isOwner: true,
    maxRank: 100,
    tenantPermissions: Object.values(PERMISSION_KEYS),
    companyPermissions: {},
    branchPermissions: {},
    branchToCompany: {},
  };

  let bankAccountId = '';
  let headerAccountId = '';
  let arAccountId = '';
  let cashAccountId = '';
  let revenueAccountId = '';
  let activePeriodId = '';
  let closedPeriodId = '';

  beforeEach(async () => {
    prisma = new InMemoryPrismaService();
    const mockLogger = {
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };
    const mockQueueService = {
      enqueueDomainEvent: jest.fn().mockResolvedValue({ jobId: 'evt-1' }),
    };
    const domainEventsService = new DomainEventsService(
      prisma as never,
      mockLogger as never,
      mockQueueService as never,
    );
    const mockRbacService = {
      hasPermissions: jest.fn().mockReturnValue(true),
    };
    const mockAuditService = {
      record: jest.fn().mockResolvedValue(undefined),
    };

    ledgerService = new AccountingLedgerService(domainEventsService);
    setupService = new AccountingSetupService(
      prisma as never,
      mockRbacService as never,
      mockAuditService as never,
      domainEventsService,
      ledgerService,
    );
    subledgerService = new AccountingSubledgerService(
      prisma as never,
      mockRbacService as never,
      domainEventsService,
      ledgerService,
    );

    await prisma.withSystemContext(async (tx: Prisma.TransactionClient) => {
      await tx.tenant.create({
        data: { id: tenantId, name: 'Rollback Tenant', slug: 'rollback-tenant' },
      });
      await tx.company.create({
        data: {
          id: companyId,
          tenantId,
          code: 'COMP-RB',
          legalName: 'Rollback Corp Ltd',
          displayName: 'Rollback Corp',
          baseCurrency: 'USD',
        },
      });
      await tx.user.create({
        data: {
          id: userId,
          email: 'cfo@example.com',
          firstName: 'Chief',
          lastName: 'Accountant',
          displayName: 'Chief Accountant',
          passwordHash: 'hash',
        },
      });
      await tx.crmParty.create({
        data: {
          id: customerId,
          tenantId,
          companyId,
          code: 'CUST-1',
          name: 'Acme Buyer',
        },
      });

      await ledgerService.bootstrapCompanyCoaAndRulesInTx(tx, {
        tenantId,
        companyId,
        userId,
        fiscalYear: 2026,
      });

      const hdr = await tx.account.create({
        data: {
          tenantId,
          companyId,
          code: '1000-HDR',
          name: 'Cash Summary Header (Non-Postable)',
          accountType: AccountType.ASSET,
          accountSubType: AccountSubType.CASH,
          normalBalance: NormalBalance.DEBIT,
          allowPosting: false,
        },
      });
      headerAccountId = hdr.id;

      const [arAcc, cashAcc, revAcc, bankAcc, novPeriod, janPeriod] = await Promise.all([
        tx.account.findUnique({ where: { companyId_code: { companyId, code: '1100' } } }),
        tx.account.findUnique({ where: { companyId_code: { companyId, code: '1000' } } }),
        tx.account.findUnique({ where: { companyId_code: { companyId, code: '4000' } } }),
        tx.bankAccount.findUnique({ where: { companyId_code: { companyId, code: 'BANK-MAIN' } } }),
        tx.fiscalPeriod.findUnique({ where: { companyId_code: { companyId, code: '2026-11' } } }),
        tx.fiscalPeriod.findUnique({ where: { companyId_code: { companyId, code: '2026-01' } } }),
      ]);
      arAccountId = arAcc!.id;
      cashAccountId = cashAcc!.id;
      revenueAccountId = revAcc!.id;
      bankAccountId = bankAcc!.id;
      activePeriodId = novPeriod!.id;
      closedPeriodId = janPeriod!.id;
    });
  });

  it('rolls back all journal, line, GL, and audit records if unbalanced or invalid account fails mid-transaction', async () => {
    const journalsBefore = prisma.state.journalEntries.length;
    const linesBefore = prisma.state.journalLines.length;
    const glBefore = prisma.state.generalLedgerEntries.length;
    const auditsBefore = prisma.state.financialAuditLogs.length;

    // 1. Simulate caller inserting another row in the same transaction then posting unbalanced journal -> entire TX rolls back
    await expect(
      prisma.withRlsContext({ userId, tenantId, companyId }, async (tx: Prisma.TransactionClient) => {
        await tx.account.create({
          data: {
            tenantId,
            companyId,
            code: '1999',
            name: 'Temporary Account That Must Roll Back',
            accountType: AccountType.ASSET,
            normalBalance: NormalBalance.DEBIT,
          },
        });
        await ledgerService.createAndPostJournalInTx(tx, {
          tenantId,
          companyId,
          entryDate: new Date('2026-11-15T12:00:00Z'),
          sourceType: JournalSourceType.MANUAL,
          description: 'Unbalanced transaction test',
          postImmediately: true,
          createdByUserId: userId,
          lines: [
            { accountId: cashAccountId, debitAmount: 150, creditAmount: 0 },
            { accountId: revenueAccountId, debitAmount: 0, creditAmount: 140 },
          ],
        });
      }),
    ).rejects.toThrow(BadRequestException);

    expect(prisma.state.accounts.some((a) => a.code === '1999')).toBe(false);
    expect(prisma.state.journalEntries).toHaveLength(journalsBefore);
    expect(prisma.state.journalLines).toHaveLength(linesBefore);
    expect(prisma.state.generalLedgerEntries).toHaveLength(glBefore);
    expect(prisma.state.financialAuditLogs).toHaveLength(auditsBefore);

    // 2. Non-postable header account rejected without partial writes
    await expect(
      prisma.withRlsContext({ userId, tenantId, companyId }, (tx: Prisma.TransactionClient) =>
        ledgerService.createAndPostJournalInTx(tx, {
          tenantId,
          companyId,
          entryDate: new Date('2026-11-15T12:00:00Z'),
          sourceType: JournalSourceType.MANUAL,
          description: 'Header account test',
          postImmediately: true,
          createdByUserId: userId,
          lines: [
            { accountId: headerAccountId, debitAmount: 100, creditAmount: 0 },
            { accountId: revenueAccountId, debitAmount: 0, creditAmount: 100 },
          ],
        }),
      ),
    ).rejects.toThrow(BadRequestException);

    expect(prisma.state.journalEntries).toHaveLength(journalsBefore);
  });

  it('rolls back entire payment, GL journal, and prior invoice allocations when a later allocation fails', async () => {
    const inv1 = await subledgerService.createArInvoice(
      tenantId,
      actor,
      ownerScope,
      {
        companyId,
        partyId: customerId,
        issueDate: '2026-11-10T00:00:00Z',
        amount: 200,
      },
      { requestId: 'req-1' },
    );
    const inv2 = await subledgerService.createArInvoice(
      tenantId,
      actor,
      ownerScope,
      {
        companyId,
        partyId: customerId,
        issueDate: '2026-11-11T00:00:00Z',
        amount: 100,
      },
      { requestId: 'req-2' },
    );

    const paymentsBefore = prisma.state.payments.length;
    const allocsBefore = prisma.state.paymentAllocations.length;
    const glBefore = prisma.state.generalLedgerEntries.length;

    // Pay $300 allocating $200 to inv1 (valid) and $150 to inv2 (exceeds $100 balance AND total $300 -> fails!)
    await expect(
      subledgerService.createPayment(
        tenantId,
        actor,
        ownerScope,
        {
          companyId,
          paymentType: PaymentType.CUSTOMER_RECEIPT,
          partyId: customerId,
          bankAccountId,
          paymentDate: '2026-11-12T00:00:00Z',
          amount: 300,
          allocations: [
            { arInvoiceId: inv1.id, allocatedAmount: 200 },
            { arInvoiceId: inv2.id, allocatedAmount: 150 },
          ],
        },
        { requestId: 'req-rollback-pay' },
      ),
    ).rejects.toThrow(BadRequestException);

    // Every write in that transaction must have rolled back cleanly!
    expect(prisma.state.payments).toHaveLength(paymentsBefore);
    expect(prisma.state.paymentAllocations).toHaveLength(allocsBefore);
    expect(prisma.state.generalLedgerEntries).toHaveLength(glBefore);

    const reloadedInv1 = prisma.state.arInvoices.find((i) => i.id === inv1.id)!;
    expect(Number(reloadedInv1.paidAmount)).toBe(0);
    expect(Number(reloadedInv1.balanceAmount)).toBe(200);
  });

  it('enforces immutable posted GL entries, blocks closed-period posting, and prevents period close with unposted drafts', async () => {
    const draft = await prisma.withRlsContext(
      { userId, tenantId, companyId },
      (tx: Prisma.TransactionClient) =>
        ledgerService.createAndPostJournalInTx(tx, {
          tenantId,
          companyId,
          entryDate: new Date('2026-11-20T00:00:00Z'),
          sourceType: JournalSourceType.MANUAL,
          description: 'Draft blocking November close',
          requiresApproval: true,
          postImmediately: false,
          createdByUserId: userId,
          lines: [
            { accountId: arAccountId, debitAmount: 50, creditAmount: 0 },
            { accountId: revenueAccountId, debitAmount: 0, creditAmount: 50 },
          ],
        }),
    );

    // Closing November fails while a draft/pending entry exists
    await expect(
      setupService.closeFiscalPeriod(
        tenantId,
        activePeriodId,
        actor,
        ownerScope,
        {},
        { requestId: 'close-fail' },
      ),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.state.fiscalPeriods.find((p) => p.id === activePeriodId)?.status).toBe('OPEN');

    // Remove draft by deleting while unposted, then verify closed period (January) rejects posting
    await prisma.withSystemContext((tx: Prisma.TransactionClient) =>
      tx.journalEntry.delete({ where: { id: draft.entry.id } }),
    );

    await setupService.closeFiscalPeriod(
      tenantId,
      closedPeriodId,
      actor,
      ownerScope,
      {},
      { requestId: 'close-jan' },
    );

    await expect(
      prisma.withRlsContext({ userId, tenantId, companyId }, (tx: Prisma.TransactionClient) =>
        ledgerService.createAndPostJournalInTx(tx, {
          tenantId,
          companyId,
          entryDate: new Date('2026-01-15T00:00:00Z'),
          sourceType: JournalSourceType.MANUAL,
          description: 'Backdated posting into closed January period',
          postImmediately: true,
          createdByUserId: userId,
          lines: [
            { accountId: cashAccountId, debitAmount: 50, creditAmount: 0 },
            { accountId: revenueAccountId, debitAmount: 0, creditAmount: 50 },
          ],
        }),
      ),
    ).rejects.toThrow(ForbiddenException);

    // Verify posted GL entry cannot be mutated or deleted directly
    const posted = await prisma.withRlsContext(
      { userId, tenantId, companyId },
      (tx: Prisma.TransactionClient) =>
        ledgerService.createAndPostJournalInTx(tx, {
          tenantId,
          companyId,
          entryDate: new Date('2026-11-22T00:00:00Z'),
          sourceType: JournalSourceType.MANUAL,
          description: 'Posted immutable test',
          postImmediately: true,
          createdByUserId: userId,
          lines: [
            { accountId: cashAccountId, debitAmount: 250, creditAmount: 0 },
            { accountId: revenueAccountId, debitAmount: 0, creditAmount: 250 },
          ],
        }),
    );

    expect(posted.entry.status).toBe(JournalEntryStatus.POSTED);
    await expect(
      prisma.withSystemContext((tx: Prisma.TransactionClient) =>
        tx.journalEntry.delete({ where: { id: posted.entry.id } }),
      ),
    ).rejects.toThrow();

    const glRow = prisma.state.generalLedgerEntries.find((g) => g.journalEntryId === posted.entry.id)!;
    await expect(
      prisma.withSystemContext((tx: Prisma.TransactionClient) =>
        tx.generalLedgerEntry.delete({ where: { id: glRow.id } }),
      ),
    ).rejects.toThrow();
  });
});
