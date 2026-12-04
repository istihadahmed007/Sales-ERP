import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { BUSINESS_MODULE_KEYS, PERMISSION_KEYS } from '@salesflow/shared';
import {
  AllowScopedCollection,
  CurrentAuthScope,
} from '../../../common/decorators/auth-scope.decorator';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequireModule } from '../../../common/decorators/require-module.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import {
  RequestWithContext,
  ResolvedAuthorizationScope,
} from '../../../common/decorators/tenant-context.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { extractRequestClientMeta } from '../../../common/utils/request-meta';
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
import { CatalogService } from '../services/catalog.service';

@ApiTags('Catalog — Products, Services, Prices & Taxes')
@ApiBearerAuth()
@UseGuards(ModuleEntitlementGuard)
@RequireModule(BUSINESS_MODULE_KEYS.INVENTORY)
@Controller({ path: 'tenants/:tenantId/catalog', version: '1' })
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get('categories')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CATALOG_READ)
  @ApiOperation({ summary: 'List product categories' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listCategories(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: CompanyScopedQueryDto,
  ) {
    return this.catalogService.listCategories(tenantId, user, scope, query);
  }

  @Post('categories')
  @RequirePermissions(PERMISSION_KEYS.CATALOG_MANAGE)
  @ApiOperation({ summary: 'Create a product/service category' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createCategory(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateCategoryDto,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.createCategory(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('brands')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CATALOG_READ)
  @ApiOperation({ summary: 'List product brands' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listBrands(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: CompanyScopedQueryDto,
  ) {
    return this.catalogService.listBrands(tenantId, user, scope, query);
  }

  @Post('brands')
  @RequirePermissions(PERMISSION_KEYS.CATALOG_MANAGE)
  @ApiOperation({ summary: 'Create a product brand' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createBrand(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateBrandDto,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.createBrand(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('tax-rates')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CATALOG_READ)
  @ApiOperation({ summary: 'List tax rate configurations' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listTaxRates(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: CompanyScopedQueryDto,
  ) {
    return this.catalogService.listTaxRates(tenantId, user, scope, query);
  }

  @Post('tax-rates')
  @RequirePermissions(PERMISSION_KEYS.CATALOG_MANAGE)
  @ApiOperation({ summary: 'Create a tax rate rule' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createTaxRate(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateTaxRateDto,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.createTaxRate(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('products')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CATALOG_READ)
  @ApiOperation({ summary: 'List products and services with variants, SKUs, barcodes, and taxes' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listProducts(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: ProductQueryDto,
  ) {
    return this.catalogService.listProducts(tenantId, user, scope, query);
  }

  @Post('products')
  @RequirePermissions(PERMISSION_KEYS.CATALOG_MANAGE)
  @ApiOperation({ summary: 'Create a stocked product, consumable, or service item' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createProduct(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateProductDto,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.createProduct(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('products/:productId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CATALOG_READ)
  @ApiOperation({ summary: 'Get product or service details including variants and prices' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'productId', format: 'uuid' })
  findProduct(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return this.catalogService.findProduct(tenantId, user, scope, productId);
  }

  @Patch('products/:productId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CATALOG_MANAGE)
  @ApiOperation({ summary: 'Update product/service attributes, pricing, or tax configuration' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'productId', format: 'uuid' })
  updateProduct(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpdateProductDto,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.updateProduct(
      tenantId,
      user,
      scope,
      productId,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('products/:productId/variants')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CATALOG_MANAGE)
  @ApiOperation({ summary: 'Add a SKU/barcode variant to a product' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'productId', format: 'uuid' })
  addVariant(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateProductVariantDto,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.addProductVariant(
      tenantId,
      user,
      scope,
      productId,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('price-lists')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CATALOG_READ)
  @ApiOperation({ summary: 'List price lists and quantity-tier price rules' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listPriceLists(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: CompanyScopedQueryDto,
  ) {
    return this.catalogService.listPriceLists(tenantId, user, scope, query);
  }

  @Post('price-lists')
  @RequirePermissions(PERMISSION_KEYS.CATALOG_MANAGE)
  @ApiOperation({ summary: 'Create a price list with optional tiered product prices' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createPriceList(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreatePriceListDto,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.createPriceList(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Put('price-lists/:priceListId/items')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CATALOG_MANAGE)
  @ApiOperation({ summary: 'Add or update product/variant tiers in a price list' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'priceListId', format: 'uuid' })
  upsertPriceListItems(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('priceListId', ParseUUIDPipe) priceListId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpsertPriceListItemsDto,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.upsertPriceListItems(
      tenantId,
      user,
      scope,
      priceListId,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('resolve-price')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.CATALOG_READ)
  @ApiOperation({ summary: 'Resolve effective unit price, tier discount, and tax for a SKU/quantity' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  resolvePrice(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: ResolvePriceQueryDto,
  ) {
    return this.catalogService.resolveEffectivePrice(tenantId, user, scope, query);
  }
}
