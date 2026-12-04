import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { JournalEntryStatus, JournalSourceType, Prisma } from '@prisma/client';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import {
  assertCompanyAndBranchBelongToTenant,
  assertRecordScopeAccess,
  buildScopedLocationFilter,
} from '../../../common/utils/scope-helper';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  CreateJournalEntryDto,
  JournalQueryDto,
  RejectJournalDto,
  ReverseJournalDto,
} from '../dto/accounting.dto';
import { AccountingLedgerService } from './accounting-ledger.service';

@Injectable()
export class AccountingJournalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
    private readonly ledgerService: AccountingLedgerService,
  ) {}

  async listJournals(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: JournalQueryDto,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 30;
    const skip = (page - 1) * limit;

    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_JOURNAL_READ,
      query.companyId,
      query.branchId,
    );

    const where: Prisma.JournalEntryWhereInput = {
      tenantId,
      ...locationFilter,
      ...(query.status ? { status: query.status } : {}),
      ...(query.sourceType ? { sourceType: query.sourceType } : {}),
      ...(query.fiscalPeriodId ? { fiscalPeriodId: query.fiscalPeriodId } : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.journalEntry.findMany({
            where,
            skip,
            take: limit,
            include: {
              fiscalPeriod: { select: { id: true, code: true, status: true } },
              createdBy: { select: { id: true, displayName: true, email: true } },
              approvedBy: { select: { id: true, displayName: true } },
              postedBy: { select: { id: true, displayName: true } },
              lines: {
                include: {
                  account: { select: { id: true, code: true, name: true, accountType: true } },
                  party: { select: { id: true, code: true, name: true } },
                },
                orderBy: { lineNumber: 'asc' },
              },
            },
            orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
          }),
          tx.journalEntry.count({ where }),
        ]);

        return {
          items,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
          },
        };
      },
    );
  }

  async getJournal(
    tenantId: string,
    journalId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const entry = await tx.journalEntry.findFirst({
        where: { id: journalId, tenantId },
        include: {
          fiscalPeriod: true,
          lines: {
            include: {
              account: { select: { id: true, code: true, name: true, accountType: true } },
              party: { select: { id: true, code: true, name: true } },
            },
            orderBy: { lineNumber: 'asc' },
          },
        },
      });
      if (!entry) throw new NotFoundException('Journal entry was not found');
      assertRecordScopeAccess(
        this.rbacService,
        scope,
        PERMISSION_KEYS.ACCOUNTING_JOURNAL_READ,
        { companyId: entry.companyId, branchId: entry.branchId },
      );
      return entry;
    });
  }

  async createJournal(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateJournalEntryDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_JOURNAL_CREATE,
      { companyId: dto.companyId, branchId: dto.branchId },
    );

    if (dto.postImmediately && !dto.requiresApproval) {
      assertRecordScopeAccess(
        this.rbacService,
        scope,
        PERMISSION_KEYS.ACCOUNTING_JOURNAL_POST,
        { companyId: dto.companyId, branchId: dto.branchId },
      );
    }

    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);
        return this.ledgerService.createAndPostJournalInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          branchId: dto.branchId ?? null,
          entryDate: new Date(dto.entryDate),
          sourceType: dto.sourceType ?? JournalSourceType.MANUAL,
          referenceNumber: dto.referenceNumber,
          description: dto.description,
          currency: dto.currency,
          exchangeRate: dto.exchangeRate,
          requiresApproval: dto.requiresApproval ?? false,
          postImmediately: dto.postImmediately ?? false,
          idempotencyKey: dto.idempotencyKey,
          createdByUserId: actor.userId,
          correlationId: meta.requestId,
          lines: dto.lines.map((l) => ({
            accountId: l.accountId,
            partyId: l.partyId,
            taxRateId: l.taxRateId,
            description: l.description,
            debitAmount: l.debitAmount,
            creditAmount: l.creditAmount,
          })),
        });
      },
    );

    await this.ledgerService.dispatchEvents(result.committedEvents);
    return result.entry;
  }

  async submitJournal(
    tenantId: string,
    journalId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const entry = await tx.journalEntry.findFirst({ where: { id: journalId, tenantId } });
      if (!entry) throw new NotFoundException('Journal entry was not found');
      assertRecordScopeAccess(
        this.rbacService,
        scope,
        PERMISSION_KEYS.ACCOUNTING_JOURNAL_CREATE,
        { companyId: entry.companyId, branchId: entry.branchId },
      );
      if (entry.status !== JournalEntryStatus.DRAFT) {
        throw new BadRequestException('Only DRAFT journals can be submitted for approval');
      }
      const updated = await tx.journalEntry.update({
        where: { id: entry.id },
        data: { status: JournalEntryStatus.PENDING_APPROVAL, requiresApproval: true },
      });
      await this.ledgerService.recordFinancialAuditInTx(tx, {
        tenantId,
        companyId: entry.companyId,
        branchId: entry.branchId,
        actorUserId: actor.userId,
        action: 'JOURNAL_SUBMITTED',
        entityType: 'journal_entry',
        entityId: entry.id,
        afterState: { status: updated.status },
        correlationId: meta.requestId,
      });
      return updated;
    });
  }

  async approveJournal(
    tenantId: string,
    journalId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const entry = await tx.journalEntry.findFirst({ where: { id: journalId, tenantId } });
      if (!entry) throw new NotFoundException('Journal entry was not found');
      assertRecordScopeAccess(
        this.rbacService,
        scope,
        PERMISSION_KEYS.ACCOUNTING_JOURNAL_APPROVE,
        { companyId: entry.companyId, branchId: entry.branchId },
      );
      if (entry.status !== JournalEntryStatus.PENDING_APPROVAL) {
        throw new BadRequestException('Only PENDING_APPROVAL journals can be approved');
      }
      // Enforce segregation of duties unless user holds Tenant Owner bypass
      if (entry.createdByUserId === actor.userId && !scope.isOwner) {
        throw new ForbiddenException('Creator cannot self-approve this journal entry');
      }

      const approved = await tx.journalEntry.update({
        where: { id: entry.id },
        data: {
          status: JournalEntryStatus.APPROVED,
          approvedByUserId: actor.userId,
          approvedAt: new Date(),
        },
      });
      await this.ledgerService.recordFinancialAuditInTx(tx, {
        tenantId,
        companyId: entry.companyId,
        branchId: entry.branchId,
        actorUserId: actor.userId,
        action: 'JOURNAL_APPROVED',
        entityType: 'journal_entry',
        entityId: entry.id,
        beforeState: { status: entry.status },
        afterState: { status: approved.status },
        correlationId: meta.requestId,
      });
      return approved;
    });
  }

  async rejectJournal(
    tenantId: string,
    journalId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: RejectJournalDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const entry = await tx.journalEntry.findFirst({ where: { id: journalId, tenantId } });
      if (!entry) throw new NotFoundException('Journal entry was not found');
      assertRecordScopeAccess(
        this.rbacService,
        scope,
        PERMISSION_KEYS.ACCOUNTING_JOURNAL_APPROVE,
        { companyId: entry.companyId, branchId: entry.branchId },
      );
      if (entry.status !== JournalEntryStatus.PENDING_APPROVAL) {
        throw new BadRequestException('Only PENDING_APPROVAL journals can be rejected');
      }

      const updated = await tx.journalEntry.update({
        where: { id: entry.id },
        data: {
          status: JournalEntryStatus.DRAFT,
          rejectedReason: dto.reason.trim(),
        },
      });
      await this.ledgerService.recordFinancialAuditInTx(tx, {
        tenantId,
        companyId: entry.companyId,
        branchId: entry.branchId,
        actorUserId: actor.userId,
        action: 'JOURNAL_REJECTED',
        entityType: 'journal_entry',
        entityId: entry.id,
        afterState: { status: updated.status, reason: updated.rejectedReason },
        correlationId: meta.requestId,
      });
      return updated;
    });
  }

  async postJournal(
    tenantId: string,
    journalId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId },
      async (tx) => {
        const entry = await tx.journalEntry.findFirst({ where: { id: journalId, tenantId } });
        if (!entry) throw new NotFoundException('Journal entry was not found');
        assertRecordScopeAccess(
          this.rbacService,
          scope,
          PERMISSION_KEYS.ACCOUNTING_JOURNAL_POST,
          { companyId: entry.companyId, branchId: entry.branchId },
        );

        const posted = await this.ledgerService.postJournalEntryInTx(tx, {
          tenantId,
          journalEntryId: journalId,
          actorUserId: actor.userId,
          correlationId: meta.requestId,
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: entry.companyId,
            branchId: entry.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'ACCOUNTING_JOURNAL_POSTED',
            resourceType: 'journal_entry',
            resourceId: entry.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        return posted;
      },
    );

    await this.ledgerService.dispatchEvents(result.committedEvents);
    return result.entry;
  }

  async reverseJournal(
    tenantId: string,
    journalId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: ReverseJournalDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId },
      async (tx) => {
        const entry = await tx.journalEntry.findFirst({ where: { id: journalId, tenantId } });
        if (!entry) throw new NotFoundException('Journal entry was not found');
        assertRecordScopeAccess(
          this.rbacService,
          scope,
          PERMISSION_KEYS.ACCOUNTING_JOURNAL_REVERSE,
          { companyId: entry.companyId, branchId: entry.branchId },
        );

        return this.ledgerService.reverseJournalEntryInTx(tx, {
          tenantId,
          journalEntryId: journalId,
          actorUserId: actor.userId,
          reversalDate: dto.reversalDate ? new Date(dto.reversalDate) : undefined,
          reason: dto.reason,
          correlationId: meta.requestId,
        });
      },
    );

    await this.ledgerService.dispatchEvents(result.committedEvents);
    return result.reversalEntry;
  }
}
