import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditOutcome,
  CrmPartyKind,
  CrmPartyStatus,
  CrmPartyType,
  Prisma,
  ProductItemType,
  PurchaseOrderStatus,
  PurchaseRequestStatus,
  StockMovementType,
} from '@prisma/client';
import { DOMAIN_EVENT_NAMES, PERMISSION_KEYS } from '@salesflow/shared';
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
import {
  generateRecordCode,
  normalizeEmail,
  normalizePhone,
} from '../../crm/utils/normalization';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { StockLedgerService } from '../../inventory/services/stock-ledger.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  CreateGoodsReceiptDto,
  CreatePurchaseOrderDto,
  CreatePurchaseRequestDto,
  CreatePurchaseReturnDto,
  CreateSupplierDto,
  ProcurementQueryDto,
  RejectPurchaseRequestDto,
} from '../dto/procurement.dto';

@Injectable()
export class ProcurementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly stockLedgerService: StockLedgerService,
    private readonly domainEventsService: DomainEventsService,
    private readonly auditService: AuditService,
  ) {}

  private async dispatchAll(
    events: Array<{
      id: string;
      tenantId: string;
      companyId: string;
      eventName: string;
      aggregateType: string;
      aggregateId: string;
    }>,
  ) {
    for (const evt of events) {
      await this.domainEventsService.dispatchCommittedEvent(evt);
    }
  }

  // ==================== SUPPLIER MANAGEMENT ====================

  async listSuppliers(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: ProcurementQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.PROCUREMENT_SUPPLIER_READ,
      query.companyId,
      query.branchId,
    );

    const where: Prisma.CrmPartyWhereInput = {
      tenantId,
      deletedAt: null,
      partyType: { in: [CrmPartyType.SUPPLIER, CrmPartyType.BOTH] },
      ...locationFilter,
      ...(query.search
        ? {
            OR: [
              { code: { contains: query.search, mode: 'insensitive' } },
              { name: { contains: query.search, mode: 'insensitive' } },
              { email: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.crmParty.findMany({
          where,
          orderBy: { name: 'asc' },
          include: {
            _count: { select: { purchaseOrders: true, goodsReceipts: true } },
          },
        }),
    );
  }

  async createSupplier(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateSupplierDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.PROCUREMENT_SUPPLIER_MANAGE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    const normEmail = normalizeEmail(dto.email);
    const normPhone = normalizePhone(dto.phone);

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);

        if (normEmail || normPhone) {
          const dup = await tx.crmParty.findFirst({
            where: {
              tenantId,
              companyId: dto.companyId,
              deletedAt: null,
              OR: [
                ...(normEmail ? [{ normalizedEmail: normEmail }] : []),
                ...(normPhone ? [{ normalizedPhone: normPhone }] : []),
              ],
            },
          });
          if (dup) {
            throw new ConflictException(`Supplier already exists (${dup.code}: ${dup.name})`);
          }
        }

        const supplier = await tx.crmParty.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            code: generateRecordCode('SUP'),
            partyType: CrmPartyType.SUPPLIER,
            kind: dto.kind ?? CrmPartyKind.ORGANIZATION,
            name: dto.name.trim(),
            email: dto.email?.trim() ?? null,
            normalizedEmail: normEmail,
            phone: dto.phone?.trim() ?? null,
            normalizedPhone: normPhone,
            taxId: dto.taxId?.trim() ?? null,
            paymentTermsDays: dto.paymentTermsDays ?? 30,
            currency: dto.currency ?? 'USD',
            ownerUserId: actor.userId,
            status: CrmPartyStatus.ACTIVE,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'PROCUREMENT_SUPPLIER_CREATED',
            resourceType: 'crm_party',
            resourceId: supplier.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        return supplier;
      },
    );
  }

  // ==================== PURCHASE REQUESTS & APPROVAL ====================

  async listPurchaseRequests(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: ProcurementQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.PROCUREMENT_PR_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      (tx) =>
        tx.purchaseRequest.findMany({
          where: {
            tenantId,
            ...locationFilter,
            ...(query.status ? { status: query.status as PurchaseRequestStatus } : {}),
          },
          include: {
            warehouse: { select: { id: true, code: true, name: true } },
            preferredSupplier: { select: { id: true, code: true, name: true } },
            requestedBy: { select: { id: true, displayName: true, email: true } },
            approvedBy: { select: { id: true, displayName: true } },
            items: {
              include: {
                product: { select: { id: true, sku: true, name: true } },
                variant: { select: { id: true, sku: true, name: true } },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
    );
  }

  async createPurchaseRequest(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreatePurchaseRequestDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) =>
        this.createPurchaseRequestInTx(tx, tenantId, actor, dto, meta, (warehouseBranchId) => {
          assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.PROCUREMENT_PR_CREATE, {
            companyId: dto.companyId,
            branchId: warehouseBranchId,
          });
        }),
    );
  }

  async createPurchaseRequestInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actor: AuthenticatedUser,
    dto: CreatePurchaseRequestDto,
    meta: RequestClientMeta,
    authorizeFn?: (warehouseBranchId: string | null) => void,
  ) {
    const warehouse = await tx.warehouse.findFirst({
      where: { id: dto.warehouseId, companyId: dto.companyId, tenantId, deletedAt: null },
    });
    if (!warehouse) throw new NotFoundException('Destination warehouse was not found');

    authorizeFn?.(warehouse.branchId);

    if (dto.preferredSupplierId) {
      const sup = await tx.crmParty.findFirst({
        where: {
          id: dto.preferredSupplierId,
          companyId: dto.companyId,
          partyType: { in: [CrmPartyType.SUPPLIER, CrmPartyType.BOTH] },
          deletedAt: null,
        },
      });
      if (!sup) throw new BadRequestException('Preferred supplier was not found in company');
    }

    const pr = await tx.purchaseRequest.create({
      data: {
        tenantId,
        companyId: dto.companyId,
        branchId: warehouse.branchId,
        warehouseId: warehouse.id,
        preferredSupplierId: dto.preferredSupplierId ?? null,
        requestNumber: generateRecordCode('PR'),
        status: dto.submitImmediately
          ? PurchaseRequestStatus.SUBMITTED
          : PurchaseRequestStatus.DRAFT,
        neededByDate: dto.neededByDate ? new Date(dto.neededByDate) : null,
        notes: dto.notes?.trim() ?? null,
        requestedByUserId: actor.userId,
      },
    });

    for (const item of dto.items) {
      const product = await tx.product.findFirst({
        where: { id: item.productId, companyId: dto.companyId, deletedAt: null },
      });
      if (!product) throw new BadRequestException(`Product ${item.productId} not found`);

      await tx.purchaseRequestItem.create({
        data: {
          companyId: dto.companyId,
          purchaseRequestId: pr.id,
          productId: item.productId,
          variantId: item.variantId ?? null,
          requestedQuantity: item.requestedQuantity,
          estimatedUnitCost: item.estimatedUnitCost ?? Number(product.costPrice),
          notes: item.notes?.trim() ?? null,
        },
      });
    }

    await this.auditService.record(
      {
        tenantId,
        companyId: dto.companyId,
        branchId: warehouse.branchId,
        actorUserId: actor.userId,
        actorSessionId: actor.sessionId,
        action: 'PROCUREMENT_PR_CREATED',
        resourceType: 'purchase_request',
        resourceId: pr.id,
        outcome: AuditOutcome.SUCCESS,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
      tx,
    );

    return tx.purchaseRequest.findUnique({
      where: { id: pr.id },
      include: { warehouse: true, preferredSupplier: true, items: true },
    });
  }

  async submitPurchaseRequest(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    requestId: string,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const pr = await tx.purchaseRequest.findFirst({ where: { id: requestId, tenantId } });
      if (!pr) throw new NotFoundException('Purchase request was not found');

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.PROCUREMENT_PR_CREATE, {
        companyId: pr.companyId,
        branchId: pr.branchId,
      });

      if (pr.status !== PurchaseRequestStatus.DRAFT) {
        throw new BadRequestException(`Purchase request is already ${pr.status}`);
      }

      const updated = await tx.purchaseRequest.update({
        where: { id: pr.id },
        data: { status: PurchaseRequestStatus.SUBMITTED },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: pr.companyId,
          branchId: pr.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'PROCUREMENT_PR_SUBMITTED',
          resourceType: 'purchase_request',
          resourceId: pr.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return updated;
    });
  }

  async approvePurchaseRequest(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    requestId: string,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const pr = await tx.purchaseRequest.findFirst({
        where: { id: requestId, tenantId },
        include: { items: true },
      });
      if (!pr) throw new NotFoundException('Purchase request was not found');

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.PROCUREMENT_PR_APPROVE, {
        companyId: pr.companyId,
        branchId: pr.branchId,
      });

      if (
        pr.status !== PurchaseRequestStatus.SUBMITTED &&
        pr.status !== PurchaseRequestStatus.DRAFT
      ) {
        throw new BadRequestException(`Cannot approve purchase request in status ${pr.status}`);
      }

      const updated = await tx.purchaseRequest.update({
        where: { id: pr.id },
        data: {
          status: PurchaseRequestStatus.APPROVED,
          approvedByUserId: actor.userId,
          approvedAt: new Date(),
        },
      });

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId,
        companyId: pr.companyId,
        branchId: pr.branchId,
        aggregateType: 'PURCHASE_REQUEST',
        aggregateId: pr.id,
        eventName: DOMAIN_EVENT_NAMES.PROCUREMENT_PR_APPROVED,
        correlationId: meta.requestId,
        idempotencyKey: `EVT:PR_APP:${pr.id}`,
        payload: {
          purchaseRequestId: pr.id,
          requestNumber: pr.requestNumber,
          warehouseId: pr.warehouseId,
          approvedByUserId: actor.userId,
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: pr.companyId,
          branchId: pr.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'PROCUREMENT_PR_APPROVED',
          resourceType: 'purchase_request',
          resourceId: pr.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return { updated, events: [evt] };
    });

    await this.dispatchAll(result.events);
    return result.updated;
  }

  async rejectPurchaseRequest(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    requestId: string,
    dto: RejectPurchaseRequestDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const pr = await tx.purchaseRequest.findFirst({ where: { id: requestId, tenantId } });
      if (!pr) throw new NotFoundException('Purchase request was not found');

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.PROCUREMENT_PR_APPROVE, {
        companyId: pr.companyId,
        branchId: pr.branchId,
      });

      if (
        pr.status !== PurchaseRequestStatus.SUBMITTED &&
        pr.status !== PurchaseRequestStatus.DRAFT
      ) {
        throw new BadRequestException(`Cannot reject purchase request in status ${pr.status}`);
      }

      const updated = await tx.purchaseRequest.update({
        where: { id: pr.id },
        data: {
          status: PurchaseRequestStatus.REJECTED,
          rejectedByUserId: actor.userId,
          rejectedAt: new Date(),
          rejectionReason: dto.rejectionReason.trim(),
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: pr.companyId,
          branchId: pr.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'PROCUREMENT_PR_REJECTED',
          resourceType: 'purchase_request',
          resourceId: pr.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { rejectionReason: dto.rejectionReason },
        },
        tx,
      );

      return updated;
    });
  }

  // ==================== PURCHASE ORDERS ====================

  async listPurchaseOrders(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: ProcurementQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.PROCUREMENT_PO_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      (tx) =>
        tx.purchaseOrder.findMany({
          where: {
            tenantId,
            ...locationFilter,
            ...(query.supplierId ? { supplierId: query.supplierId } : {}),
            ...(query.status ? { status: query.status as PurchaseOrderStatus } : {}),
          },
          include: {
            warehouse: { select: { id: true, code: true, name: true } },
            supplier: { select: { id: true, code: true, name: true } },
            purchaseRequest: { select: { id: true, requestNumber: true } },
            items: {
              include: {
                product: { select: { id: true, sku: true, name: true, trackLots: true, trackSerials: true } },
                variant: { select: { id: true, sku: true, name: true } },
              },
            },
            goodsReceipts: {
              select: { id: true, grnNumber: true, receivedAt: true, supplierInvoiceNo: true },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
    );
  }

  async createPurchaseOrder(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreatePurchaseOrderDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        const [warehouse, supplier] = await Promise.all([
          tx.warehouse.findFirst({
            where: { id: dto.warehouseId, companyId: dto.companyId, tenantId, deletedAt: null },
          }),
          tx.crmParty.findFirst({
            where: {
              id: dto.supplierId,
              companyId: dto.companyId,
              partyType: { in: [CrmPartyType.SUPPLIER, CrmPartyType.BOTH] },
              deletedAt: null,
            },
          }),
        ]);
        if (!warehouse) throw new NotFoundException('Destination warehouse was not found');
        if (!supplier) throw new NotFoundException('Supplier record was not found in company');

        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.PROCUREMENT_PO_MANAGE, {
          companyId: dto.companyId,
          branchId: warehouse.branchId,
        });

        let lineInputs = dto.items ?? [];
        if (dto.purchaseRequestId) {
          const pr = await tx.purchaseRequest.findFirst({
            where: { id: dto.purchaseRequestId, companyId: dto.companyId, tenantId },
            include: { items: true },
          });
          if (!pr) throw new NotFoundException('Referenced purchase request was not found');
          if (pr.status !== PurchaseRequestStatus.APPROVED) {
            throw new BadRequestException('Purchase request must be APPROVED before conversion to PO');
          }
          if (lineInputs.length === 0) {
            lineInputs = pr.items.map((pi) => ({
              productId: pi.productId,
              variantId: pi.variantId ?? undefined,
              quantityOrdered: Number(pi.requestedQuantity),
              unitCost: Number(pi.estimatedUnitCost),
              taxRatePercent: 0,
            }));
          }
          await tx.purchaseRequest.update({
            where: { id: pr.id },
            data: { status: PurchaseRequestStatus.CONVERTED },
          });
        }

        if (lineInputs.length === 0) {
          throw new BadRequestException('At least one purchase order line item is required');
        }

        let subtotal = 0;
        let taxTotal = 0;

        const computedLines: Array<{
          productId: string;
          variantId: string | null;
          quantityOrdered: number;
          unitCost: number;
          taxRatePercent: number;
          lineTotal: number;
        }> = [];

        for (const item of lineInputs) {
          const prod = await tx.product.findFirst({
            where: { id: item.productId, companyId: dto.companyId, deletedAt: null },
            include: { taxRate: true },
          });
          if (!prod) throw new BadRequestException(`Product ${item.productId} not found`);

          const taxPct =
            item.taxRatePercent ?? (prod.taxRate ? Number(prod.taxRate.ratePercent) : 0);
          const lineNet = Number((item.quantityOrdered * item.unitCost).toFixed(2));
          const lineTax = Number(((lineNet * taxPct) / 100).toFixed(2));
          subtotal = Number((subtotal + lineNet).toFixed(2));
          taxTotal = Number((taxTotal + lineTax).toFixed(2));

          computedLines.push({
            productId: item.productId,
            variantId: item.variantId ?? null,
            quantityOrdered: item.quantityOrdered,
            unitCost: item.unitCost,
            taxRatePercent: taxPct,
            lineTotal: Number((lineNet + lineTax).toFixed(2)),
          });
        }

        const grandTotal = Number((subtotal + taxTotal).toFixed(2));

        const po = await tx.purchaseOrder.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: warehouse.branchId,
            warehouseId: warehouse.id,
            supplierId: supplier.id,
            purchaseRequestId: dto.purchaseRequestId ?? null,
            poNumber: generateRecordCode('PO'),
            status: PurchaseOrderStatus.DRAFT,
            currency: dto.currency ?? 'USD',
            expectedDeliveryDate: dto.expectedDeliveryDate
              ? new Date(dto.expectedDeliveryDate)
              : null,
            subtotal,
            taxTotal,
            grandTotal,
            notes: dto.notes?.trim() ?? null,
            createdByUserId: actor.userId,
          },
        });

        for (const line of computedLines) {
          await tx.purchaseOrderItem.create({
            data: {
              companyId: dto.companyId,
              purchaseOrderId: po.id,
              ...line,
            },
          });
        }

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: warehouse.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'PROCUREMENT_PO_CREATED',
            resourceType: 'purchase_order',
            resourceId: po.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { poNumber: po.poNumber, grandTotal },
          },
          tx,
        );

        return tx.purchaseOrder.findUnique({
          where: { id: po.id },
          include: { warehouse: true, supplier: true, items: true },
        });
      },
    );
  }

  async issuePurchaseOrder(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    poId: string,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const po = await tx.purchaseOrder.findFirst({
        where: { id: poId, tenantId },
        include: {
          items: { include: { product: { select: { id: true, itemType: true, trackInventory: true } } } },
        },
      });
      if (!po) throw new NotFoundException('Purchase order was not found');

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.PROCUREMENT_PO_MANAGE, {
        companyId: po.companyId,
        branchId: po.branchId,
      });

      if (po.status !== PurchaseOrderStatus.DRAFT && po.status !== PurchaseOrderStatus.APPROVED) {
        throw new BadRequestException(`Cannot issue purchase order in status ${po.status}`);
      }

      for (const item of po.items) {
        if (item.product.itemType === ProductItemType.SERVICE || !item.product.trackInventory) {
          continue;
        }
        const variantKey = item.variantId ?? 'DEFAULT';
        const bal = await tx.stockBalance.findUnique({
          where: {
            warehouseId_productId_variantKey: {
              warehouseId: po.warehouseId,
              productId: item.productId,
              variantKey,
            },
          },
        });

        if (bal) {
          await tx.stockBalance.update({
            where: { id: bal.id },
            data: {
              quantityIncoming: Number(
                (Number(bal.quantityIncoming) + Number(item.quantityOrdered)).toFixed(3),
              ),
            },
          });
        } else {
          await tx.stockBalance.create({
            data: {
              tenantId,
              companyId: po.companyId,
              warehouseId: po.warehouseId,
              productId: item.productId,
              variantId: item.variantId,
              variantKey,
              quantityOnHand: 0,
              quantityReserved: 0,
              quantityIncoming: Number(item.quantityOrdered),
              averageCost: Number(item.unitCost),
            },
          });
        }
      }

      const issued = await tx.purchaseOrder.update({
        where: { id: po.id },
        data: {
          status: PurchaseOrderStatus.ISSUED,
          approvedByUserId: po.approvedByUserId ?? actor.userId,
          approvedAt: po.approvedAt ?? new Date(),
          issuedAt: new Date(),
        },
        include: { warehouse: true, supplier: true, items: true },
      });

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId,
        companyId: po.companyId,
        branchId: po.branchId,
        aggregateType: 'PURCHASE_ORDER',
        aggregateId: po.id,
        eventName: DOMAIN_EVENT_NAMES.PROCUREMENT_PO_ISSUED,
        correlationId: meta.requestId,
        idempotencyKey: `EVT:PO_ISSUED:${po.id}`,
        payload: {
          purchaseOrderId: po.id,
          poNumber: po.poNumber,
          supplierId: po.supplierId,
          warehouseId: po.warehouseId,
          subtotal: Number(po.subtotal),
          taxTotal: Number(po.taxTotal),
          grandTotal: Number(po.grandTotal),
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: po.companyId,
          branchId: po.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'PROCUREMENT_PO_ISSUED',
          resourceType: 'purchase_order',
          resourceId: po.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return { issued, events: [evt] };
    });

    await this.dispatchAll(result.events);
    return result.issued;
  }

  // ==================== GOODS RECEIPT NOTES & PARTIAL RECEIVING ====================

  async listGoodsReceipts(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: ProcurementQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.PROCUREMENT_PO_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      (tx) =>
        tx.goodsReceipt.findMany({
          where: {
            tenantId,
            ...locationFilter,
            ...(query.supplierId ? { supplierId: query.supplierId } : {}),
          },
          include: {
            warehouse: { select: { id: true, code: true, name: true } },
            supplier: { select: { id: true, code: true, name: true } },
            purchaseOrder: { select: { id: true, poNumber: true, status: true } },
            receivedBy: { select: { id: true, displayName: true } },
            items: {
              include: {
                product: { select: { id: true, sku: true, name: true } },
                lot: { select: { id: true, lotNumber: true, expiryDate: true } },
              },
            },
          },
          orderBy: { receivedAt: 'desc' },
        }),
    );
  }

  async createGoodsReceipt(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateGoodsReceiptDto,
    meta: RequestClientMeta,
  ) {
    const idemKey = dto.idempotencyKey?.trim() || `GRN:${dto.purchaseOrderId}:${crypto.randomUUID()}`;

    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        const dup = await tx.goodsReceipt.findUnique({
          where: { companyId_idempotencyKey: { companyId: dto.companyId, idempotencyKey: idemKey } },
        });
        if (dup) {
          throw new ConflictException(`Duplicate goods receipt blocked for '${idemKey}'`);
        }

        const po = await tx.purchaseOrder.findFirst({
          where: { id: dto.purchaseOrderId, companyId: dto.companyId, tenantId },
          include: {
            items: {
              include: {
                product: { select: { id: true, sku: true, itemType: true, trackInventory: true } },
              },
            },
          },
        });
        if (!po) throw new NotFoundException('Purchase order was not found');

        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.PROCUREMENT_GRN_POST, {
          companyId: po.companyId,
          branchId: po.branchId,
        });

        if (
          po.status !== PurchaseOrderStatus.ISSUED &&
          po.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED
        ) {
          throw new BadRequestException(
            `Purchase order must be ISSUED or PARTIALLY_RECEIVED to receive goods (current: ${po.status})`,
          );
        }

        const grnNumber = generateRecordCode('GRN');
        const grn = await tx.goodsReceipt.create({
          data: {
            tenantId,
            companyId: po.companyId,
            branchId: po.branchId,
            warehouseId: po.warehouseId,
            purchaseOrderId: po.id,
            supplierId: po.supplierId,
            grnNumber,
            supplierInvoiceNo: dto.supplierInvoiceNo?.trim() ?? null,
            notes: dto.notes?.trim() ?? null,
            idempotencyKey: idemKey,
            receivedByUserId: actor.userId,
          },
        });

        let totalReceivedValue = 0;
        let totalTaxEstimated = 0;
        const events: Array<{
          id: string;
          tenantId: string;
          companyId: string;
          eventName: string;
          aggregateType: string;
          aggregateId: string;
        }> = [];

        for (let idx = 0; idx < dto.items.length; idx++) {
          const lineInput = dto.items[idx]!;
          const poItem = po.items.find((i) => i.id === lineInput.purchaseOrderItemId);
          if (!poItem) {
            throw new BadRequestException(
              `Purchase order item ${lineInput.purchaseOrderItemId} does not belong to this PO`,
            );
          }

          const remaining = Number(
            (Number(poItem.quantityOrdered) - Number(poItem.quantityReceived)).toFixed(3),
          );
          if (lineInput.receivedQuantity > remaining) {
            throw new BadRequestException(
              `Cannot over-receive '${poItem.product.sku}': remaining ${remaining}, requested ${lineInput.receivedQuantity}`,
            );
          }

          const effectiveCost = lineInput.unitCost ?? Number(poItem.unitCost);
          let resolvedLotId: string | null = null;

          if (poItem.product.itemType !== ProductItemType.SERVICE && poItem.product.trackInventory) {
            const ledgerRes = await this.stockLedgerService.applyStockMovement(tx, {
              tenantId,
              companyId: po.companyId,
              warehouseId: po.warehouseId,
              productId: poItem.productId,
              variantId: poItem.variantId,
              lotNumber: lineInput.lotNumber ?? null,
              expiryDate: lineInput.expiryDate ? new Date(lineInput.expiryDate) : null,
              movementType: StockMovementType.PURCHASE_RECEIPT,
              quantityDelta: lineInput.receivedQuantity,
              unitCost: effectiveCost,
              serialNumbers: lineInput.serialNumbers,
              referenceType: 'GOODS_RECEIPT',
              referenceId: grnNumber,
              idempotencyKey: `${idemKey}:LINE:${idx}`,
              performedByUserId: actor.userId,
              correlationId: meta.requestId,
            });
            resolvedLotId = ledgerRes.movement.lotId;
            events.push(...ledgerRes.committedEvents);

            // Decrement quantityIncoming cleanly
            const variantKey = poItem.variantId ?? 'DEFAULT';
            const bal = await tx.stockBalance.findUnique({
              where: {
                warehouseId_productId_variantKey: {
                  warehouseId: po.warehouseId,
                  productId: poItem.productId,
                  variantKey,
                },
              },
            });
            if (bal) {
              await tx.stockBalance.update({
                where: { id: bal.id },
                data: {
                  quantityIncoming: Math.max(
                    0,
                    Number((Number(bal.quantityIncoming) - lineInput.receivedQuantity).toFixed(3)),
                  ),
                },
              });
            }
          }

          await tx.goodsReceiptItem.create({
            data: {
              companyId: po.companyId,
              goodsReceiptId: grn.id,
              purchaseOrderItemId: poItem.id,
              productId: poItem.productId,
              variantId: poItem.variantId,
              lotId: resolvedLotId,
              receivedQuantity: lineInput.receivedQuantity,
              unitCost: effectiveCost,
              serialNumbers: lineInput.serialNumbers ?? [],
            },
          });

          const nextRecQty = Number(
            (Number(poItem.quantityReceived) + lineInput.receivedQuantity).toFixed(3),
          );
          await tx.purchaseOrderItem.update({
            where: { id: poItem.id },
            data: { quantityReceived: nextRecQty },
          });
          poItem.quantityReceived = nextRecQty as unknown as typeof poItem.quantityReceived;

          const lineVal = Number((lineInput.receivedQuantity * effectiveCost).toFixed(2));
          const lineTax = Number(((lineVal * Number(poItem.taxRatePercent)) / 100).toFixed(2));
          totalReceivedValue = Number((totalReceivedValue + lineVal).toFixed(2));
          totalTaxEstimated = Number((totalTaxEstimated + lineTax).toFixed(2));
        }

        const allReceived = po.items.every(
          (i) => Number(i.quantityReceived) >= Number(i.quantityOrdered),
        );
        const nextPoStatus = allReceived
          ? PurchaseOrderStatus.RECEIVED
          : PurchaseOrderStatus.PARTIALLY_RECEIVED;

        await tx.purchaseOrder.update({
          where: { id: po.id },
          data: { status: nextPoStatus },
        });

        const grnEvt = await this.domainEventsService.recordInTransaction(tx, {
          tenantId,
          companyId: po.companyId,
          branchId: po.branchId,
          aggregateType: 'GOODS_RECEIPT',
          aggregateId: grn.id,
          eventName: DOMAIN_EVENT_NAMES.PROCUREMENT_GRN_POSTED,
          correlationId: meta.requestId,
          idempotencyKey: `EVT:GRN:${grn.id}`,
          payload: {
            goodsReceiptId: grn.id,
            grnNumber,
            purchaseOrderId: po.id,
            poNumber: po.poNumber,
            poStatus: nextPoStatus,
            supplierId: po.supplierId,
            warehouseId: po.warehouseId,
            totalReceivedValue,
            taxEstimated: totalTaxEstimated,
          },
        });
        events.push(grnEvt);

        await this.auditService.record(
          {
            tenantId,
            companyId: po.companyId,
            branchId: po.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'PROCUREMENT_GRN_POSTED',
            resourceType: 'goods_receipt',
            resourceId: grn.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { grnNumber, poNumber: po.poNumber, poStatus: nextPoStatus, totalReceivedValue },
          },
          tx,
        );

        const fullGrn = await tx.goodsReceipt.findUnique({
          where: { id: grn.id },
          include: {
            items: true,
            purchaseOrder: { select: { id: true, poNumber: true, status: true } },
            warehouse: true,
          },
        });

        return { grn: fullGrn, events };
      },
    );

    await this.dispatchAll(result.events);
    return result.grn;
  }

  // ==================== SUPPLIER RETURNS ====================

  async listPurchaseReturns(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: ProcurementQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.PROCUREMENT_PO_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      (tx) =>
        tx.purchaseReturn.findMany({
          where: {
            tenantId,
            ...locationFilter,
            ...(query.supplierId ? { supplierId: query.supplierId } : {}),
          },
          include: {
            purchaseOrder: { select: { id: true, poNumber: true } },
            supplier: { select: { id: true, code: true, name: true } },
            warehouse: { select: { id: true, code: true, name: true } },
            items: { include: { product: { select: { id: true, sku: true, name: true } } } },
          },
          orderBy: { returnedAt: 'desc' },
        }),
    );
  }

  async createPurchaseReturn(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreatePurchaseReturnDto,
    meta: RequestClientMeta,
  ) {
    const idemKey = dto.idempotencyKey?.trim() || `PRET:${dto.purchaseOrderId}:${crypto.randomUUID()}`;

    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        const dup = await tx.purchaseReturn.findUnique({
          where: { companyId_idempotencyKey: { companyId: dto.companyId, idempotencyKey: idemKey } },
        });
        if (dup) {
          throw new ConflictException(`Duplicate supplier return blocked for '${idemKey}'`);
        }

        const po = await tx.purchaseOrder.findFirst({
          where: { id: dto.purchaseOrderId, companyId: dto.companyId, tenantId },
          include: {
            items: { include: { product: { select: { id: true, sku: true, itemType: true, trackInventory: true } } } },
          },
        });
        if (!po) throw new NotFoundException('Purchase order was not found');

        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.PROCUREMENT_RETURN_POST, {
          companyId: po.companyId,
          branchId: po.branchId,
        });

        const returnNumber = generateRecordCode('PRET');
        const purchaseReturn = await tx.purchaseReturn.create({
          data: {
            tenantId,
            companyId: po.companyId,
            branchId: po.branchId,
            warehouseId: po.warehouseId,
            purchaseOrderId: po.id,
            goodsReceiptId: dto.goodsReceiptId ?? null,
            supplierId: po.supplierId,
            returnNumber,
            reason: dto.reason.trim(),
            notes: dto.notes?.trim() ?? null,
            idempotencyKey: idemKey,
            createdByUserId: actor.userId,
          },
        });

        let totalReturnValue = 0;
        const events: Array<{
          id: string;
          tenantId: string;
          companyId: string;
          eventName: string;
          aggregateType: string;
          aggregateId: string;
        }> = [];

        for (let idx = 0; idx < dto.items.length; idx++) {
          const lineInput = dto.items[idx]!;
          const poItem = po.items.find((i) => i.id === lineInput.purchaseOrderItemId);
          if (!poItem) {
            throw new BadRequestException(
              `PO item ${lineInput.purchaseOrderItemId} does not belong to purchase order`,
            );
          }

          const maxReturnable = Number(
            (Number(poItem.quantityReceived) - Number(poItem.quantityReturned)).toFixed(3),
          );
          if (lineInput.returnedQuantity > maxReturnable) {
            throw new BadRequestException(
              `Cannot return more than net received quantity for '${poItem.product.sku}' (max: ${maxReturnable})`,
            );
          }

          let resolvedLotId: string | null = lineInput.lotId ?? null;
          if (poItem.product.itemType !== ProductItemType.SERVICE && poItem.product.trackInventory) {
            const ledgerRes = await this.stockLedgerService.applyStockMovement(tx, {
              tenantId,
              companyId: po.companyId,
              warehouseId: po.warehouseId,
              productId: poItem.productId,
              variantId: poItem.variantId,
              lotId: lineInput.lotId ?? null,
              lotNumber: lineInput.lotNumber ?? null,
              movementType: StockMovementType.SUPPLIER_RETURN,
              quantityDelta: -lineInput.returnedQuantity,
              serialNumbers: lineInput.serialNumbers,
              referenceType: 'PURCHASE_RETURN',
              referenceId: returnNumber,
              idempotencyKey: `${idemKey}:LINE:${idx}`,
              notes: dto.reason,
              performedByUserId: actor.userId,
              correlationId: meta.requestId,
            });
            resolvedLotId = ledgerRes.movement.lotId;
            events.push(...ledgerRes.committedEvents);
          }

          const unitCost = Number(poItem.unitCost);
          await tx.purchaseReturnItem.create({
            data: {
              companyId: po.companyId,
              purchaseReturnId: purchaseReturn.id,
              purchaseOrderItemId: poItem.id,
              productId: poItem.productId,
              variantId: poItem.variantId,
              lotId: resolvedLotId,
              returnedQuantity: lineInput.returnedQuantity,
              unitCost,
              serialNumbers: lineInput.serialNumbers ?? [],
            },
          });

          await tx.purchaseOrderItem.update({
            where: { id: poItem.id },
            data: {
              quantityReturned: Number(
                (Number(poItem.quantityReturned) + lineInput.returnedQuantity).toFixed(3),
              ),
            },
          });

          totalReturnValue = Number(
            (totalReturnValue + lineInput.returnedQuantity * unitCost).toFixed(2),
          );
        }

        const retEvt = await this.domainEventsService.recordInTransaction(tx, {
          tenantId,
          companyId: po.companyId,
          branchId: po.branchId,
          aggregateType: 'PURCHASE_RETURN',
          aggregateId: purchaseReturn.id,
          eventName: DOMAIN_EVENT_NAMES.PROCUREMENT_RETURN_POSTED,
          correlationId: meta.requestId,
          idempotencyKey: `EVT:PRET:${purchaseReturn.id}`,
          payload: {
            purchaseReturnId: purchaseReturn.id,
            returnNumber,
            purchaseOrderId: po.id,
            poNumber: po.poNumber,
            supplierId: po.supplierId,
            reason: dto.reason,
            totalReturnValue,
          },
        });
        events.push(retEvt);

        await this.auditService.record(
          {
            tenantId,
            companyId: po.companyId,
            branchId: po.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'PROCUREMENT_RETURN_POSTED',
            resourceType: 'purchase_return',
            resourceId: purchaseReturn.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { returnNumber, poNumber: po.poNumber, totalReturnValue },
          },
          tx,
        );

        const fullReturn = await tx.purchaseReturn.findUnique({
          where: { id: purchaseReturn.id },
          include: { items: true, purchaseOrder: true, supplier: true, warehouse: true },
        });
        return { purchaseReturn: fullReturn, events };
      },
    );

    await this.dispatchAll(result.events);
    return result.purchaseReturn;
  }
}
