import { ForbiddenException, Injectable } from '@nestjs/common';
import { AuditOutcome, Prisma } from '@prisma/client';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../infrastructure/database/prisma.service';

export interface RecordAuditInput {
  tenantId?: string | null;
  companyId?: string | null;
  branchId?: string | null;
  actorUserId?: string | null;
  actorSessionId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  outcome?: AuditOutcome;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface AuditQueryFilter extends PaginationQueryDto {
  action?: string;
  outcome?: AuditOutcome;
  companyId?: string;
  branchId?: string;
  actorUserId?: string;
}

@Injectable()
export class AuditService {
  constructor(
    @InjectPinoLogger(AuditService.name)
    private readonly logger: PinoLogger,
    private readonly prisma: PrismaService,
  ) {}

  async record(input: RecordAuditInput, tx?: Prisma.TransactionClient): Promise<void> {
    const data: Prisma.AuditLogCreateInput = {
      ...(input.tenantId ? { tenant: { connect: { id: input.tenantId } } } : {}),
      ...(input.actorUserId ? { actor: { connect: { id: input.actorUserId } } } : {}),
      companyId: input.companyId ?? null,
      branchId: input.branchId ?? null,
      actorSessionId: input.actorSessionId ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      outcome: input.outcome ?? AuditOutcome.SUCCESS,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent?.slice(0, 512) ?? null,
      requestId: input.requestId ?? null,
      metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
    };

    try {
      if (tx) {
        await tx.auditLog.create({ data });
        return;
      }

      await this.prisma.withSystemContext(async (sysTx) => {
        await sysTx.auditLog.create({ data });
      });
    } catch (error) {
      // Audit failures must be logged visibly, without masking primary security errors.
      this.logger.error(
        { err: error, action: input.action, tenantId: input.tenantId },
        'Failed to persist audit log entry',
      );
    }
  }

  async listForTenant(
    tenantId: string,
    actorUserId: string,
    query: AuditQueryFilter,
    allowedCompanyIds: string[] | null,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    if (allowedCompanyIds !== null && query.companyId && !allowedCompanyIds.includes(query.companyId)) {
      throw new ForbiddenException('Insufficient permissions for requested company audit logs');
    }

    const where: Prisma.AuditLogWhereInput = {
      tenantId,
      ...(query.action ? { action: query.action } : {}),
      ...(query.outcome ? { outcome: query.outcome } : {}),
      ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
      ...(query.branchId ? { branchId: query.branchId } : {}),
      ...(allowedCompanyIds !== null
        ? {
            companyId: query.companyId
              ? query.companyId
              : {
                  in:
                    allowedCompanyIds.length > 0
                      ? allowedCompanyIds
                      : ['00000000-0000-0000-0000-000000000000'],
                },
          }
        : query.companyId
          ? { companyId: query.companyId }
          : {}),
    };

    return this.prisma.withRlsContext(
      {
        userId: actorUserId,
        tenantId,
        companyId: query.companyId ?? null,
      },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.auditLog.findMany({
            where,
            skip,
            take: limit,
            orderBy: { createdAt: 'desc' },
            include: {
              actor: {
                select: {
                  id: true,
                  email: true,
                  displayName: true,
                },
              },
            },
          }),
          tx.auditLog.count({ where }),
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
}
