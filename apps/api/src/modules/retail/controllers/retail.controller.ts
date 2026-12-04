import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { BUSINESS_MODULE_KEYS, PERMISSION_KEYS } from '@salesflow/shared';
import { AllowScopedCollection, CurrentAuthScope } from '../../../common/decorators/auth-scope.decorator';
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
  AdjustLoyaltyPointsDto,
  BarcodeScanQueryDto,
  CloseCashierSessionDto,
  CreateOnlineOrderDto,
  CreatePosSaleDto,
  CreatePosTerminalDto,
  CreateRetailPromotionDto,
  CreateRetailReturnDto,
  FulfillOnlineOrderDto,
  OpenCashierSessionDto,
  RetailScopeQueryDto,
  UpsertLoyaltyProgramDto,
} from '../dto/retail.dto';
import { RetailOrdersService } from '../services/retail-orders.service';
import { RetailPosService } from '../services/retail-pos.service';

@ApiTags('retail-extension')
@ApiBearerAuth()
@UseGuards(ModuleEntitlementGuard)
@RequireModule(BUSINESS_MODULE_KEYS.RETAIL_POS)
@AllowScopedCollection()
@Controller('tenants/:tenantId/retail')
export class RetailController {
  constructor(
    private readonly retailPosService: RetailPosService,
    private readonly retailOrdersService: RetailOrdersService,
  ) {}

  // ==================== POS TERMINALS & CASHIER SESSIONS ====================

  @Get('terminals')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_POS_READ)
  listTerminals(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: RetailScopeQueryDto,
  ) {
    return this.retailPosService.listTerminals(tenantId, user, scope, query);
  }

  @Post('terminals')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_POS_OPERATE)
  createTerminal(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreatePosTerminalDto,
    @Req() req: RequestWithContext,
  ) {
    return this.retailPosService.createTerminal(tenantId, user, scope, dto, extractRequestClientMeta(req));
  }

  @Get('sessions')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_POS_READ)
  listSessions(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: RetailScopeQueryDto,
  ) {
    return this.retailPosService.listSessions(tenantId, user, scope, query);
  }

  @Post('sessions/open')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_POS_OPERATE)
  openSession(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: OpenCashierSessionDto,
    @Req() req: RequestWithContext,
  ) {
    return this.retailPosService.openSession(tenantId, user, scope, dto, extractRequestClientMeta(req));
  }

  @Post('sessions/:sessionId/close')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_POS_OPERATE)
  closeSession(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('sessionId', new ParseUUIDPipe()) sessionId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CloseCashierSessionDto,
    @Req() req: RequestWithContext,
  ) {
    return this.retailPosService.closeSession(
      tenantId,
      sessionId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  // ==================== BARCODE SCAN & POS CHECKOUT ====================

  @Get('barcode/scan')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_POS_READ)
  scanBarcode(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: BarcodeScanQueryDto,
  ) {
    return this.retailPosService.scanBarcode(tenantId, user, scope, query);
  }

  @Get('pos-sales')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_POS_READ)
  listPosSales(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: RetailScopeQueryDto,
  ) {
    return this.retailPosService.listSales(tenantId, user, scope, query);
  }

  @Post('pos-sales/checkout')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_POS_OPERATE)
  checkout(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreatePosSaleDto,
    @Req() req: RequestWithContext,
  ) {
    return this.retailPosService.checkout(tenantId, user, scope, dto, extractRequestClientMeta(req));
  }

  // ==================== ONLINE ORDERS, FULFILLMENT & DELIVERY ====================

  @Get('online-orders')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_ONLINE_ORDER_READ)
  listOnlineOrders(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: RetailScopeQueryDto,
  ) {
    return this.retailOrdersService.listOnlineOrders(tenantId, user, scope, query);
  }

  @Post('online-orders')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_ONLINE_ORDER_MANAGE)
  placeOnlineOrder(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateOnlineOrderDto,
    @Req() req: RequestWithContext,
  ) {
    return this.retailOrdersService.placeOnlineOrder(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('online-orders/:orderId/fulfill')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_ONLINE_ORDER_MANAGE)
  fulfillOnlineOrder(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: FulfillOnlineOrderDto,
    @Req() req: RequestWithContext,
  ) {
    return this.retailOrdersService.fulfillOnlineOrder(
      tenantId,
      orderId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  // ==================== RETURNS, PROMOTIONS, LOYALTY & REPORTS ====================

  @Get('returns')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_RETURN_MANAGE)
  listReturns(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: RetailScopeQueryDto,
  ) {
    return this.retailOrdersService.listReturns(tenantId, user, scope, query);
  }

  @Post('returns')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_RETURN_MANAGE)
  processReturn(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateRetailReturnDto,
    @Req() req: RequestWithContext,
  ) {
    return this.retailOrdersService.processReturn(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('promotions')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_POS_READ)
  listPromotions(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: RetailScopeQueryDto,
  ) {
    return this.retailOrdersService.listPromotions(tenantId, user, scope, query);
  }

  @Post('promotions')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_PROMOTION_MANAGE)
  createPromotion(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateRetailPromotionDto,
    @Req() req: RequestWithContext,
  ) {
    return this.retailOrdersService.createPromotion(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('loyalty')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_POS_READ)
  listLoyaltySummary(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: RetailScopeQueryDto,
  ) {
    return this.retailOrdersService.listLoyaltySummary(tenantId, user, scope, query);
  }

  @Put('loyalty/program')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_LOYALTY_MANAGE)
  upsertLoyaltyProgram(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpsertLoyaltyProgramDto,
    @Req() req: RequestWithContext,
  ) {
    return this.retailOrdersService.upsertLoyaltyProgram(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('loyalty/adjust')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_LOYALTY_MANAGE)
  adjustLoyaltyPoints(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: AdjustLoyaltyPointsDto,
    @Req() req: RequestWithContext,
  ) {
    return this.retailOrdersService.adjustLoyaltyPoints(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('reports/summary')
  @RequirePermissions(PERMISSION_KEYS.RETAIL_REPORTS_READ)
  getRetailReports(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: RetailScopeQueryDto,
  ) {
    return this.retailOrdersService.getRetailReports(tenantId, user, scope, query);
  }
}
