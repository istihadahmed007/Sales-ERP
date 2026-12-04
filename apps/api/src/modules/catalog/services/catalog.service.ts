import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditOutcome, Prisma, ProductItemType } from '@prisma/client';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import {
  assertCompanyAndBranchBelongToTenant,
  assertRecordScopeAccess,
  buildScopedCompanyFilter,
} from '../../../common/utils/scope-helper';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  CompanyScopedQueryDto,
  CreateBrandDto,
  CreateCategoryDto,
  CreatePriceListDto,
  CreateProductDto,
  CreateProductVariantDto,
  CreateTaxRateDto,
  ProductQueryDto,
  ResolvePriceQueryDto,
  UpdateProductDto,
  UpsertPriceListItemsDto,
} from '../dto/catalog.dto';

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
  ) {}

  async listCategories(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: CompanyScopedQueryDto,
  ) {
    const companyFilter = buildScopedCompanyFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.CATALOG_READ,
      query.companyId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.productCategory.findMany({
          where: { tenantId, isActive: true, ...companyFilter },
          include: { parent: { select: { id: true, code: true, name: true } } },
          orderBy: { name: 'asc' },
        }),
    );
  }

  async createCategory(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateCategoryDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CATALOG_MANAGE, {
      companyId: dto.companyId,
    });

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId);

        const existing = await tx.productCategory.findUnique({
          where: { companyId_code: { companyId: dto.companyId, code: dto.code } },
        });
        if (existing) {
          throw new ConflictException(`Category code '${dto.code}' already exists in this company`);
        }

        if (dto.parentId) {
          const parent = await tx.productCategory.findFirst({
            where: { id: dto.parentId, companyId: dto.companyId, tenantId },
            select: { id: true },
          });
          if (!parent) {
            throw new BadRequestException('Parent category was not found in this company');
          }
        }

        const category = await tx.productCategory.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            parentId: dto.parentId ?? null,
            code: dto.code,
            name: dto.name.trim(),
            description: dto.description?.trim() ?? null,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'CATALOG_CATEGORY_CREATED',
            resourceType: 'product_category',
            resourceId: category.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        return category;
      },
    );
  }

  async listBrands(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: CompanyScopedQueryDto,
  ) {
    const companyFilter = buildScopedCompanyFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.CATALOG_READ,
      query.companyId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.productBrand.findMany({
          where: { tenantId, isActive: true, ...companyFilter },
          orderBy: { name: 'asc' },
        }),
    );
  }

  async createBrand(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateBrandDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CATALOG_MANAGE, {
      companyId: dto.companyId,
    });

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId);

        const existing = await tx.productBrand.findUnique({
          where: { companyId_code: { companyId: dto.companyId, code: dto.code } },
        });
        if (existing) {
          throw new ConflictException(`Brand code '${dto.code}' already exists in this company`);
        }

        const brand = await tx.productBrand.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            code: dto.code,
            name: dto.name.trim(),
            description: dto.description?.trim() ?? null,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'CATALOG_BRAND_CREATED',
            resourceType: 'product_brand',
            resourceId: brand.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        return brand;
      },
    );
  }

  async listTaxRates(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: CompanyScopedQueryDto,
  ) {
    const companyFilter = buildScopedCompanyFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.CATALOG_READ,
      query.companyId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.taxRate.findMany({
          where: { tenantId, isActive: true, ...companyFilter },
          orderBy: { ratePercent: 'asc' },
        }),
    );
  }

  async createTaxRate(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateTaxRateDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CATALOG_MANAGE, {
      companyId: dto.companyId,
    });

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId);

        const existing = await tx.taxRate.findUnique({
          where: { companyId_code: { companyId: dto.companyId, code: dto.code } },
        });
        if (existing) {
          throw new ConflictException(`Tax code '${dto.code}' already exists in this company`);
        }

        const taxRate = await tx.taxRate.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            code: dto.code,
            name: dto.name.trim(),
            ratePercent: dto.ratePercent,
            isCompound: dto.isCompound ?? false,
            isInclusive: dto.isInclusive ?? false,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'CATALOG_TAX_RATE_CREATED',
            resourceType: 'tax_rate',
            resourceId: taxRate.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        return taxRate;
      },
    );
  }

  async listProducts(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: ProductQueryDto,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const companyFilter = buildScopedCompanyFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.CATALOG_READ,
      query.companyId,
    );

    const where: Prisma.ProductWhereInput = {
      tenantId,
      deletedAt: null,
      ...companyFilter,
      ...(query.itemType ? { itemType: query.itemType } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.brandId ? { brandId: query.brandId } : {}),
      ...(query.activeOnly ? { isActive: true } : {}),
      ...(query.search
        ? {
            OR: [
              { sku: { contains: query.search, mode: 'insensitive' } },
              { barcode: { contains: query.search, mode: 'insensitive' } },
              { name: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.product.findMany({
            where,
            skip,
            take: limit,
            orderBy: { createdAt: 'desc' },
            include: {
              category: { select: { id: true, code: true, name: true } },
              brand: { select: { id: true, code: true, name: true } },
              taxRate: { select: { id: true, code: true, name: true, ratePercent: true, isInclusive: true } },
              variants: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } },
            },
          }),
          tx.product.count({ where }),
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

  async findProduct(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    productId: string,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, tenantId, deletedAt: null },
        include: {
          category: true,
          brand: true,
          taxRate: true,
          variants: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } },
          priceListItems: { include: { priceList: { select: { id: true, code: true, name: true } } } },
        },
      });
      if (!product) {
        throw new NotFoundException('Product was not found');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CATALOG_READ, {
        companyId: product.companyId,
      });

      return product;
    });
  }

  async createProduct(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateProductDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CATALOG_MANAGE, {
      companyId: dto.companyId,
    });

    const itemType = dto.itemType ?? ProductItemType.STOCKED_GOOD;
    const isService = itemType === ProductItemType.SERVICE;

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId);

        const existingSku = await tx.product.findUnique({
          where: { companyId_sku: { companyId: dto.companyId, sku: dto.sku } },
        });
        if (existingSku) {
          throw new ConflictException(`SKU '${dto.sku}' already exists in this company`);
        }

        if (dto.barcode?.trim()) {
          const existingBarcode = await tx.product.findFirst({
            where: {
              companyId: dto.companyId,
              barcode: dto.barcode.trim(),
              deletedAt: null,
            },
          });
          if (existingBarcode) {
            throw new ConflictException(`Barcode '${dto.barcode}' is already assigned`);
          }
        }

        if (dto.categoryId) {
          const cat = await tx.productCategory.findFirst({
            where: { id: dto.categoryId, companyId: dto.companyId },
          });
          if (!cat) throw new BadRequestException('Category does not belong to company');
        }
        if (dto.brandId) {
          const brand = await tx.productBrand.findFirst({
            where: { id: dto.brandId, companyId: dto.companyId },
          });
          if (!brand) throw new BadRequestException('Brand does not belong to company');
        }
        if (dto.taxRateId) {
          const tax = await tx.taxRate.findFirst({
            where: { id: dto.taxRateId, companyId: dto.companyId },
          });
          if (!tax) throw new BadRequestException('Tax rate does not belong to company');
        }

        const product = await tx.product.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            categoryId: dto.categoryId ?? null,
            brandId: dto.brandId ?? null,
            taxRateId: dto.taxRateId ?? null,
            itemType,
            name: dto.name.trim(),
            sku: dto.sku,
            barcode: dto.barcode?.trim() ?? null,
            description: dto.description?.trim() ?? null,
            unitOfMeasure: dto.unitOfMeasure ?? 'EA',
            hasVariants: isService ? false : (dto.hasVariants ?? false),
            trackInventory: isService ? false : (dto.trackInventory ?? true),
            trackLots: isService ? false : (dto.trackLots ?? false),
            trackSerials: isService ? false : (dto.trackSerials ?? false),
            allowNegativeStock: isService ? false : (dto.allowNegativeStock ?? false),
            reorderLevel: dto.reorderLevel ?? 0,
            reorderQuantity: dto.reorderQuantity ?? 0,
            costPrice: dto.costPrice ?? 0,
            sellingPrice: dto.sellingPrice ?? 0,
            currency: dto.currency ?? 'USD',
          },
          include: {
            category: { select: { id: true, code: true, name: true } },
            brand: { select: { id: true, code: true, name: true } },
            taxRate: { select: { id: true, code: true, name: true, ratePercent: true } },
            variants: true,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'CATALOG_PRODUCT_CREATED',
            resourceType: 'product',
            resourceId: product.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { sku: product.sku, itemType: product.itemType },
          },
          tx,
        );

        return product;
      },
    );
  }

  async updateProduct(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    productId: string,
    dto: UpdateProductDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const existing = await tx.product.findFirst({
        where: { id: productId, tenantId, deletedAt: null },
      });
      if (!existing) {
        throw new NotFoundException('Product was not found');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CATALOG_MANAGE, {
        companyId: existing.companyId,
      });

      const updated = await tx.product.update({
        where: { id: productId },
        data: {
          ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
          ...(dto.brandId !== undefined ? { brandId: dto.brandId } : {}),
          ...(dto.taxRateId !== undefined ? { taxRateId: dto.taxRateId } : {}),
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.barcode !== undefined ? { barcode: dto.barcode?.trim() ?? null } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() ?? null } : {}),
          ...(dto.unitOfMeasure !== undefined ? { unitOfMeasure: dto.unitOfMeasure } : {}),
          ...(dto.reorderLevel !== undefined ? { reorderLevel: dto.reorderLevel } : {}),
          ...(dto.reorderQuantity !== undefined ? { reorderQuantity: dto.reorderQuantity } : {}),
          ...(dto.costPrice !== undefined ? { costPrice: dto.costPrice } : {}),
          ...(dto.sellingPrice !== undefined ? { sellingPrice: dto.sellingPrice } : {}),
          ...(dto.allowNegativeStock !== undefined
            ? { allowNegativeStock: dto.allowNegativeStock }
            : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
        include: {
          category: { select: { id: true, code: true, name: true } },
          brand: { select: { id: true, code: true, name: true } },
          taxRate: { select: { id: true, code: true, name: true, ratePercent: true } },
          variants: { where: { deletedAt: null } },
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: existing.companyId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CATALOG_PRODUCT_UPDATED',
          resourceType: 'product',
          resourceId: updated.id,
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

  async addProductVariant(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    productId: string,
    dto: CreateProductVariantDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, tenantId, deletedAt: null },
      });
      if (!product) {
        throw new NotFoundException('Parent product was not found');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CATALOG_MANAGE, {
        companyId: product.companyId,
      });

      if (product.itemType === ProductItemType.SERVICE) {
        throw new BadRequestException('Variants are only supported on stocked/consumable products');
      }

      const [dupProductSku, dupVariantSku] = await Promise.all([
        tx.product.findUnique({ where: { companyId_sku: { companyId: product.companyId, sku: dto.sku } } }),
        tx.productVariant.findUnique({
          where: { companyId_sku: { companyId: product.companyId, sku: dto.sku } },
        }),
      ]);
      if (dupProductSku || dupVariantSku) {
        throw new ConflictException(`SKU '${dto.sku}' already exists in this company`);
      }

      const variant = await tx.productVariant.create({
        data: {
          tenantId,
          companyId: product.companyId,
          productId: product.id,
          sku: dto.sku,
          barcode: dto.barcode?.trim() ?? null,
          name: dto.name.trim(),
          attributes: (dto.attributes ?? {}) as Prisma.InputJsonValue,
          costPrice: dto.costPrice ?? Number(product.costPrice),
          sellingPrice: dto.sellingPrice ?? Number(product.sellingPrice),
          reorderLevel: dto.reorderLevel ?? Number(product.reorderLevel),
        },
      });

      if (!product.hasVariants) {
        await tx.product.update({
          where: { id: product.id },
          data: { hasVariants: true },
        });
      }

      await this.auditService.record(
        {
          tenantId,
          companyId: product.companyId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CATALOG_VARIANT_CREATED',
          resourceType: 'product_variant',
          resourceId: variant.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { productId: product.id, sku: variant.sku },
        },
        tx,
      );

      return variant;
    });
  }

  async listPriceLists(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: CompanyScopedQueryDto,
  ) {
    const companyFilter = buildScopedCompanyFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.CATALOG_READ,
      query.companyId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.priceList.findMany({
          where: { tenantId, isActive: true, ...companyFilter },
          include: {
            items: {
              include: {
                product: { select: { id: true, sku: true, name: true } },
                variant: { select: { id: true, sku: true, name: true } },
              },
            },
          },
          orderBy: [{ isDefault: 'desc' }, { priority: 'desc' }],
        }),
    );
  }

  async createPriceList(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreatePriceListDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CATALOG_MANAGE, {
      companyId: dto.companyId,
    });

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId);

        const existing = await tx.priceList.findUnique({
          where: { companyId_code: { companyId: dto.companyId, code: dto.code } },
        });
        if (existing) {
          throw new ConflictException(`Price list '${dto.code}' already exists in this company`);
        }

        if (dto.isDefault) {
          await tx.priceList.updateMany({
            where: { companyId: dto.companyId, isDefault: true },
            data: { isDefault: false },
          });
        }

        const priceList = await tx.priceList.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            code: dto.code,
            name: dto.name.trim(),
            currency: dto.currency ?? 'USD',
            isDefault: dto.isDefault ?? false,
            priority: dto.priority ?? 0,
            validFrom: dto.validFrom ? new Date(dto.validFrom) : null,
            validTo: dto.validTo ? new Date(dto.validTo) : null,
          },
        });

        if (dto.items && dto.items.length > 0) {
          await this.applyPriceListItems(tx, tenantId, dto.companyId, priceList.id, dto.items);
        }

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'CATALOG_PRICE_LIST_CREATED',
            resourceType: 'price_list',
            resourceId: priceList.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        return tx.priceList.findUnique({
          where: { id: priceList.id },
          include: { items: true },
        });
      },
    );
  }

  async upsertPriceListItems(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    priceListId: string,
    dto: UpsertPriceListItemsDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const priceList = await tx.priceList.findFirst({
        where: { id: priceListId, tenantId },
      });
      if (!priceList) {
        throw new NotFoundException('Price list was not found');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CATALOG_MANAGE, {
        companyId: priceList.companyId,
      });

      await this.applyPriceListItems(tx, tenantId, priceList.companyId, priceList.id, dto.items);

      await this.auditService.record(
        {
          tenantId,
          companyId: priceList.companyId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CATALOG_PRICE_LIST_UPDATED',
          resourceType: 'price_list',
          resourceId: priceList.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return tx.priceList.findUnique({
        where: { id: priceList.id },
        include: { items: true },
      });
    });
  }

  private async applyPriceListItems(
    tx: Prisma.TransactionClient,
    tenantId: string,
    companyId: string,
    priceListId: string,
    items: UpsertPriceListItemsDto['items'],
  ) {
    for (const item of items) {
      const product = await tx.product.findFirst({
        where: { id: item.productId, companyId, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!product) {
        throw new BadRequestException(`Product ${item.productId} does not belong to company`);
      }

      if (item.variantId) {
        const variant = await tx.productVariant.findFirst({
          where: { id: item.variantId, productId: item.productId, companyId, deletedAt: null },
          select: { id: true },
        });
        if (!variant) {
          throw new BadRequestException('Variant does not belong to product in this company');
        }
      }

      const variantKey = item.variantId ?? 'DEFAULT';
      const minQty = item.minQuantity ?? 1;

      await tx.priceListItem.upsert({
        where: {
          priceListId_productId_variantKey_minQuantity: {
            priceListId,
            productId: item.productId,
            variantKey,
            minQuantity: minQty,
          },
        },
        update: {
          unitPrice: item.unitPrice,
          discountPercent: item.discountPercent ?? 0,
        },
        create: {
          tenantId,
          companyId,
          priceListId,
          productId: item.productId,
          variantId: item.variantId ?? null,
          variantKey,
          unitPrice: item.unitPrice,
          minQuantity: minQty,
          discountPercent: item.discountPercent ?? 0,
        },
      });
    }
  }

  async resolveEffectivePrice(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: ResolvePriceQueryDto,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CATALOG_READ, {
      companyId: query.companyId,
    });

    const qty = query.quantity ?? 1;

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId },
      async (tx) => {
        const product = await tx.product.findFirst({
          where: { id: query.productId, companyId: query.companyId, tenantId, deletedAt: null },
          include: {
            taxRate: true,
            variants: query.variantId ? { where: { id: query.variantId, deletedAt: null } } : false,
          },
        });
        if (!product) {
          throw new NotFoundException('Product was not found');
        }

        const variant =
          query.variantId && Array.isArray(product.variants) ? product.variants[0] : undefined;
        if (query.variantId && !variant) {
          throw new NotFoundException('Variant was not found');
        }

        const basePrice = variant ? Number(variant.sellingPrice) : Number(product.sellingPrice);
        const variantKey = query.variantId ?? 'DEFAULT';
        const now = new Date();

        const candidateLists = await tx.priceList.findMany({
          where: {
            companyId: query.companyId,
            tenantId,
            isActive: true,
            ...(query.priceListId ? { id: query.priceListId } : {}),
          },
          include: {
            items: {
              where: {
                productId: product.id,
                OR: [{ variantKey }, { variantKey: 'DEFAULT' }],
              },
            },
          },
          orderBy: [{ priority: 'desc' }, { isDefault: 'desc' }],
        });

        let selectedUnitPrice = basePrice;
        let appliedPriceList: { id: string; code: string; name: string } | null = null;
        let discountPercent = 0;

        for (const list of candidateLists) {
          if (list.validFrom && new Date(list.validFrom) > now) continue;
          if (list.validTo && new Date(list.validTo) < now) continue;

          const matchingTiers = list.items
            .filter((i) => Number(i.minQuantity) <= qty)
            .sort((a, b) => Number(b.minQuantity) - Number(a.minQuantity));

          if (matchingTiers.length > 0) {
            const tier = matchingTiers[0]!;
            discountPercent = Number(tier.discountPercent ?? 0);
            selectedUnitPrice = Number(
              (Number(tier.unitPrice) * (1 - discountPercent / 100)).toFixed(4),
            );
            appliedPriceList = { id: list.id, code: list.code, name: list.name };
            break;
          }
        }

        const taxRatePercent = product.taxRate ? Number(product.taxRate.ratePercent) : 0;
        const taxAmountPerUnit = product.taxRate?.isInclusive
          ? Number(
              (selectedUnitPrice - selectedUnitPrice / (1 + taxRatePercent / 100)).toFixed(4),
            )
          : Number(((selectedUnitPrice * taxRatePercent) / 100).toFixed(4));
        const finalUnitPrice = product.taxRate?.isInclusive
          ? selectedUnitPrice
          : Number((selectedUnitPrice + taxAmountPerUnit).toFixed(4));

        return {
          productId: product.id,
          variantId: variant?.id ?? null,
          currency: product.currency,
          quantity: qty,
          baseSellingPrice: basePrice,
          effectiveUnitPrice: selectedUnitPrice,
          discountPercent,
          taxRatePercent,
          taxInclusive: product.taxRate?.isInclusive ?? false,
          taxAmountPerUnit,
          finalUnitPrice,
          lineTotal: Number((finalUnitPrice * qty).toFixed(2)),
          appliedPriceList,
        };
      },
    );
  }
}
