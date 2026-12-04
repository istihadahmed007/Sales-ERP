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
import { ApiBearerAuth, ApiOperation, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { BUSINESS_MODULE_KEYS, PERMISSION_KEYS } from '@salesflow/shared';
import { StockTransferStatus } from '@prisma/client';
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
  CreateCustomerReturnDto,
  CreateStockAdjustmentDto,
  CreateStockCountDto,
  CreateStockReservationDto,
  CreateStockTransferDto,
  CreateWarehouseDto,
  DomainEventQueryDto,
  FulfillReservationDto,
  LowStockAlertQueryDto,
  StockBalanceQueryDto,
  StockMovementQueryDto,
  StockReservationQueryDto,
  TransferActionDto,
  UpdateStockCountLinesDto,
  UpdateWarehouseDto,
  WarehouseQueryDto,
} from '../dto/inventory.dto';
import { InventoryService } from '../services/inventory.service';

@ApiTags('Inventory — Warehouses, Stock, Transfers, Counts & Reports')
@ApiBearerAuth()
@UseGuards(ModuleEntitlementGuard)
@RequireModule(BUSINESS_MODULE_KEYS.INVENTORY)
@Controller({ path: 'tenants/:tenantId/inventory', version: '1' })
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('warehouses')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_WAREHOUSE_READ)
  @ApiOperation({ summary: 'List company and branch warehouses' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listWarehouses(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: WarehouseQueryDto,
  ) {
    return this.inventoryService.listWarehouses(tenantId, user, scope, query);
  }

  @Post('warehouses')
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_WAREHOUSE_MANAGE)
  @ApiOperation({ summary: 'Create a warehouse optionally assigned to a branch' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createWarehouse(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateWarehouseDto,
    @Req() req: RequestWithContext,
  ) {
    return this.inventoryService.createWarehouse(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Patch('warehouses/:warehouseId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_WAREHOUSE_MANAGE)
  @ApiOperation({ summary: 'Update warehouse properties or active status' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'warehouseId', format: 'uuid' })
  updateWarehouse(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('warehouseId', ParseUUIDPipe) warehouseId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpdateWarehouseDto,
    @Req() req: RequestWithContext,
  ) {
    return this.inventoryService.updateWarehouse(
      tenantId,
      user,
      scope,
      warehouseId,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('stock')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_STOCK_READ)
  @ApiOperation({ summary: 'Query live warehouse & branch stock balances with available qty and valuation' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listStockBalances(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: StockBalanceQueryDto,
  ) {
    return this.inventoryService.listStockBalances(tenantId, user, scope, query);
  }

  @Get('lots')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_STOCK_READ)
  @ApiOperation({ summary: 'List tracked inventory lots and expiry dates' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiQuery({ name: 'companyId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'warehouseId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'productId', required: false, format: 'uuid' })
  listLots(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query('companyId', new ParseUUIDPipe({ optional: true })) companyId?: string,
    @Query('warehouseId', new ParseUUIDPipe({ optional: true })) warehouseId?: string,
    @Query('productId', new ParseUUIDPipe({ optional: true })) productId?: string,
  ) {
    return this.inventoryService.listLots(tenantId, user, scope, {
      companyId,
      warehouseId,
      productId,
    });
  }

  @Get('serials')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_STOCK_READ)
  @ApiOperation({ summary: 'List tracked inventory serial numbers' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiQuery({ name: 'companyId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'warehouseId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'productId', required: false, format: 'uuid' })
  listSerials(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query('companyId', new ParseUUIDPipe({ optional: true })) companyId?: string,
    @Query('warehouseId', new ParseUUIDPipe({ optional: true })) warehouseId?: string,
    @Query('productId', new ParseUUIDPipe({ optional: true })) productId?: string,
  ) {
    return this.inventoryService.listSerials(tenantId, user, scope, {
      companyId,
      warehouseId,
      productId,
    });
  }

  @Get('movements')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_STOCK_READ)
  @ApiOperation({ summary: 'Query immutable inventory movement ledger history' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listMovements(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: StockMovementQueryDto,
  ) {
    return this.inventoryService.listMovements(tenantId, user, scope, query);
  }

  @Get('reservations')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_STOCK_READ)
  @ApiOperation({ summary: 'List stock reservations' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listReservations(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: StockReservationQueryDto,
  ) {
    return this.inventoryService.listReservations(tenantId, user, scope, query);
  }

  @Post('reservations')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_STOCK_RESERVE)
  @ApiOperation({ summary: 'Reserve warehouse stock atomically (prevents overselling)' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createReservation(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateStockReservationDto,
    @Req() req: RequestWithContext,
  ) {
    return this.inventoryService.createReservation(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('reservations/:reservationId/release')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_STOCK_RESERVE)
  @ApiOperation({ summary: 'Release an active stock reservation back into available balance' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'reservationId', format: 'uuid' })
  releaseReservation(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('reservationId', ParseUUIDPipe) reservationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.inventoryService.releaseReservation(
      tenantId,
      user,
      scope,
      reservationId,
      extractRequestClientMeta(req),
    );
  }

  @Post('reservations/:reservationId/fulfill')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_STOCK_RESERVE)
  @ApiOperation({ summary: 'Fulfill an active reservation and issue stock out of warehouse' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'reservationId', format: 'uuid' })
  fulfillReservation(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('reservationId', ParseUUIDPipe) reservationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: FulfillReservationDto,
    @Req() req: RequestWithContext,
  ) {
    return this.inventoryService.fulfillReservation(
      tenantId,
      user,
      scope,
      reservationId,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('transfers')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_STOCK_READ)
  @ApiOperation({ summary: 'List inter-warehouse stock transfers' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiQuery({ name: 'companyId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'status', required: false, enum: StockTransferStatus })
  listTransfers(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query('companyId', new ParseUUIDPipe({ optional: true })) companyId?: string,
    @Query('status') status?: StockTransferStatus,
  ) {
    return this.inventoryService.listTransfers(tenantId, user, scope, { companyId, status });
  }

  @Post('transfers')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_TRANSFER_MANAGE)
  @ApiOperation({ summary: 'Create a draft inter-warehouse stock transfer' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createTransfer(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateStockTransferDto,
    @Req() req: RequestWithContext,
  ) {
    return this.inventoryService.createTransfer(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('transfers/:transferId/dispatch')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_TRANSFER_MANAGE)
  @ApiOperation({ summary: 'Dispatch transfer from source warehouse (atomically deducts stock)' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'transferId', format: 'uuid' })
  dispatchTransfer(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('transferId', ParseUUIDPipe) transferId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: TransferActionDto,
    @Req() req: RequestWithContext,
  ) {
    return this.inventoryService.dispatchTransfer(
      tenantId,
      user,
      scope,
      transferId,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('transfers/:transferId/receive')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_TRANSFER_MANAGE)
  @ApiOperation({ summary: 'Receive dispatched transfer at destination warehouse' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'transferId', format: 'uuid' })
  receiveTransfer(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('transferId', ParseUUIDPipe) transferId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: TransferActionDto,
    @Req() req: RequestWithContext,
  ) {
    return this.inventoryService.receiveTransfer(
      tenantId,
      user,
      scope,
      transferId,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('adjustments')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_STOCK_READ)
  @ApiOperation({ summary: 'List stock adjustments' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiQuery({ name: 'companyId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'branchId', required: false, format: 'uuid' })
  listAdjustments(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query('companyId', new ParseUUIDPipe({ optional: true })) companyId?: string,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string,
  ) {
    return this.inventoryService.listAdjustments(tenantId, user, scope, { companyId, branchId });
  }

  @Post('adjustments')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_STOCK_ADJUST)
  @ApiOperation({ summary: 'Create an idempotent stock adjustment or opening stock entry' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createAdjustment(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateStockAdjustmentDto,
    @Req() req: RequestWithContext,
  ) {
    return this.inventoryService.createAdjustment(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('counts')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_STOCK_READ)
  @ApiOperation({ summary: 'List physical inventory cycle counts' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiQuery({ name: 'companyId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'branchId', required: false, format: 'uuid' })
  listCounts(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query('companyId', new ParseUUIDPipe({ optional: true })) companyId?: string,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string,
  ) {
    return this.inventoryService.listCounts(tenantId, user, scope, { companyId, branchId });
  }

  @Post('counts')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_COUNT_MANAGE)
  @ApiOperation({ summary: 'Start a physical stock count sheet for a warehouse' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createCount(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateStockCountDto,
    @Req() req: RequestWithContext,
  ) {
    return this.inventoryService.createCount(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Put('counts/:countId/lines')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_COUNT_MANAGE)
  @ApiOperation({ summary: 'Record physical counted quantities on stock count sheet lines' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'countId', format: 'uuid' })
  updateCountLines(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('countId', ParseUUIDPipe) countId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpdateStockCountLinesDto,
  ) {
    return this.inventoryService.updateCountLines(tenantId, user, scope, countId, dto);
  }

  @Post('counts/:countId/post')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_COUNT_MANAGE)
  @ApiOperation({ summary: 'Post stock count variances into inventory balances and ledger' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'countId', format: 'uuid' })
  postCount(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('countId', ParseUUIDPipe) countId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: TransferActionDto,
    @Req() req: RequestWithContext,
  ) {
    return this.inventoryService.postCount(
      tenantId,
      user,
      scope,
      countId,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('returns')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_STOCK_ADJUST)
  @ApiOperation({ summary: 'Restock returned customer items into a warehouse' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createCustomerReturn(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateCustomerReturnDto,
    @Req() req: RequestWithContext,
  ) {
    return this.inventoryService.createCustomerReturn(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('alerts')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_STOCK_READ)
  @ApiOperation({ summary: 'List live low-stock alerts' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listAlerts(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: LowStockAlertQueryDto,
  ) {
    return this.inventoryService.listLowStockAlerts(tenantId, user, scope, query);
  }

  @Post('alerts/:alertId/acknowledge')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_STOCK_ADJUST)
  @ApiOperation({ summary: 'Acknowledge an active low-stock alert' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'alertId', format: 'uuid' })
  acknowledgeAlert(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('alertId', ParseUUIDPipe) alertId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.inventoryService.acknowledgeAlert(
      tenantId,
      user,
      scope,
      alertId,
      extractRequestClientMeta(req),
    );
  }

  @Get('reports/summary')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_REPORTS_READ)
  @ApiOperation({ summary: 'Live inventory valuation, branch/warehouse breakdown, and movement summary report' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiQuery({ name: 'companyId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'branchId', required: false, format: 'uuid' })
  getSummaryReport(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query('companyId', new ParseUUIDPipe({ optional: true })) companyId?: string,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string,
  ) {
    return this.inventoryService.getInventorySummaryReport(tenantId, user, scope, {
      companyId,
      branchId,
    });
  }

  @Get('domain-events')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.INVENTORY_REPORTS_READ)
  @ApiOperation({ summary: 'Inspect documented transactional domain events for Accounting & Sales consumers' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listDomainEvents(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: DomainEventQueryDto,
  ) {
    return this.inventoryService.listDomainEvents(tenantId, user, scope, query);
  }
}
