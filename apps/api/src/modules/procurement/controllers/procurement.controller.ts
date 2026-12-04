import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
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
  CreateGoodsReceiptDto,
  CreatePurchaseOrderDto,
  CreatePurchaseRequestDto,
  CreatePurchaseReturnDto,
  CreateSupplierDto,
  ProcurementQueryDto,
  RejectPurchaseRequestDto,
} from '../dto/procurement.dto';
import { ProcurementService } from '../services/procurement.service';

@ApiTags('Procurement — Suppliers, PR Approvals, POs, GRNs & Returns')
@ApiBearerAuth()
@UseGuards(ModuleEntitlementGuard)
@RequireModule(BUSINESS_MODULE_KEYS.INVENTORY)
@Controller({ path: 'tenants/:tenantId/procurement', version: '1' })
export class ProcurementController {
  constructor(private readonly procurementService: ProcurementService) {}

  @Get('suppliers')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.PROCUREMENT_SUPPLIER_READ)
  @ApiOperation({ summary: 'List suppliers for procurement operations' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listSuppliers(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: ProcurementQueryDto,
  ) {
    return this.procurementService.listSuppliers(tenantId, user, scope, query);
  }

  @Post('suppliers')
  @RequirePermissions(PERMISSION_KEYS.PROCUREMENT_SUPPLIER_MANAGE)
  @ApiOperation({ summary: 'Create a supplier master record' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createSupplier(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateSupplierDto,
    @Req() req: RequestWithContext,
  ) {
    return this.procurementService.createSupplier(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('purchase-requests')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.PROCUREMENT_PR_READ)
  @ApiOperation({ summary: 'List purchase requests and approval statuses' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listPurchaseRequests(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: ProcurementQueryDto,
  ) {
    return this.procurementService.listPurchaseRequests(tenantId, user, scope, query);
  }

  @Post('purchase-requests')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.PROCUREMENT_PR_CREATE)
  @ApiOperation({ summary: 'Create a purchase request for replenishment' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createPurchaseRequest(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreatePurchaseRequestDto,
    @Req() req: RequestWithContext,
  ) {
    return this.procurementService.createPurchaseRequest(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('purchase-requests/:requestId/submit')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.PROCUREMENT_PR_CREATE)
  @ApiOperation({ summary: 'Submit a draft purchase request for approval' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'requestId', format: 'uuid' })
  submitPurchaseRequest(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.procurementService.submitPurchaseRequest(
      tenantId,
      user,
      scope,
      requestId,
      extractRequestClientMeta(req),
    );
  }

  @Post('purchase-requests/:requestId/approve')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.PROCUREMENT_PR_APPROVE)
  @ApiOperation({ summary: 'Approve a submitted purchase request' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'requestId', format: 'uuid' })
  approvePurchaseRequest(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.procurementService.approvePurchaseRequest(
      tenantId,
      user,
      scope,
      requestId,
      extractRequestClientMeta(req),
    );
  }

  @Post('purchase-requests/:requestId/reject')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.PROCUREMENT_PR_APPROVE)
  @ApiOperation({ summary: 'Reject a purchase request with reason' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'requestId', format: 'uuid' })
  rejectPurchaseRequest(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: RejectPurchaseRequestDto,
    @Req() req: RequestWithContext,
  ) {
    return this.procurementService.rejectPurchaseRequest(
      tenantId,
      user,
      scope,
      requestId,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('purchase-orders')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.PROCUREMENT_PO_READ)
  @ApiOperation({ summary: 'List purchase orders and receiving progress' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listPurchaseOrders(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: ProcurementQueryDto,
  ) {
    return this.procurementService.listPurchaseOrders(tenantId, user, scope, query);
  }

  @Post('purchase-orders')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.PROCUREMENT_PO_MANAGE)
  @ApiOperation({ summary: 'Create a purchase order (optionally converting an approved purchase request)' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createPurchaseOrder(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreatePurchaseOrderDto,
    @Req() req: RequestWithContext,
  ) {
    return this.procurementService.createPurchaseOrder(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('purchase-orders/:poId/issue')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.PROCUREMENT_PO_MANAGE)
  @ApiOperation({ summary: 'Approve and issue a purchase order to supplier (increments incoming stock)' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  @ApiParam({ name: 'poId', format: 'uuid' })
  issuePurchaseOrder(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('poId', ParseUUIDPipe) poId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.procurementService.issuePurchaseOrder(
      tenantId,
      user,
      scope,
      poId,
      extractRequestClientMeta(req),
    );
  }

  @Get('goods-receipts')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.PROCUREMENT_PO_READ)
  @ApiOperation({ summary: 'List goods receipt notes (GRNs)' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listGoodsReceipts(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: ProcurementQueryDto,
  ) {
    return this.procurementService.listGoodsReceipts(tenantId, user, scope, query);
  }

  @Post('goods-receipts')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.PROCUREMENT_GRN_POST)
  @ApiOperation({ summary: 'Post partial or full Goods Receipt Note against an issued PO' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createGoodsReceipt(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateGoodsReceiptDto,
    @Req() req: RequestWithContext,
  ) {
    return this.procurementService.createGoodsReceipt(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('returns')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.PROCUREMENT_PO_READ)
  @ApiOperation({ summary: 'List supplier purchase returns' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  listPurchaseReturns(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: ProcurementQueryDto,
  ) {
    return this.procurementService.listPurchaseReturns(tenantId, user, scope, query);
  }

  @Post('returns')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.PROCUREMENT_RETURN_POST)
  @ApiOperation({ summary: 'Post a supplier return deducting warehouse stock and updating PO balances' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  createPurchaseReturn(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreatePurchaseReturnDto,
    @Req() req: RequestWithContext,
  ) {
    return this.procurementService.createPurchaseReturn(
      tenantId,
      user,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }
}
