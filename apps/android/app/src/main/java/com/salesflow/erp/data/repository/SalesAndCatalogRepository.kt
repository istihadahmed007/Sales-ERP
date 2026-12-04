package com.salesflow.erp.data.repository

import com.salesflow.erp.core.database.*
import com.salesflow.erp.core.model.*
import com.salesflow.erp.core.network.NetworkClientFactory
import com.salesflow.erp.core.network.SalesFlowRetrofitApi
import com.salesflow.erp.core.sync.*
import kotlinx.coroutines.flow.Flow
import java.time.Instant
import java.util.UUID

class SalesAndCatalogRepository(
    private val api: SalesFlowRetrofitApi,
    private val salesDao: SalesAndInventoryDao,
    private val syncQueueDao: SyncQueueDao,
    private val syncEngine: SyncEngine,
    private val syncScheduler: SyncScheduler,
    private val connectivity: ConnectivityStateProvider
) {
    private val json = NetworkClientFactory.json

    fun observeOrders(tenantId: String, companyId: String?): Flow<List<SalesOrderEntity>> =
        salesDao.observeOrders(tenantId, companyId)

    fun observeInvoices(tenantId: String, companyId: String?): Flow<List<SalesInvoiceEntity>> =
        salesDao.observeInvoices(tenantId, companyId)

    fun observePayments(tenantId: String, companyId: String?): Flow<List<SalesPaymentEntity>> =
        salesDao.observePayments(tenantId, companyId)

    fun observeProducts(tenantId: String, companyId: String?): Flow<List<ProductEntity>> =
        salesDao.observeProducts(tenantId, companyId)

    fun observeStockBalances(tenantId: String, companyId: String?): Flow<List<StockBalanceEntity>> =
        salesDao.observeStockBalances(tenantId, companyId)

    suspend fun refreshOrdersAndBilling(tenantId: String, companyId: String?): Result<List<BankAccountDto>> =
        runCatching {
            val now = System.currentTimeMillis()
            val orders = api.listSalesOrders(tenantId, companyId).data
            val deliveries = runCatching { api.listSalesDeliveries(tenantId, companyId).data }
                .getOrDefault(emptyList())
            val deliveryByOrder = deliveries.associateBy { it.salesOrderId }

            salesDao.replaceOrders(
                tenantId,
                companyId,
                orders.map { ord ->
                    val del = deliveryByOrder[ord.id]
                    SalesOrderEntity(
                        id = ord.id,
                        tenantId = tenantId,
                        companyId = ord.companyId,
                        orderNumber = ord.orderNumber,
                        customerName = ord.customer?.name ?: "Customer",
                        status = ord.status,
                        fulfillmentStatus = ord.fulfillmentStatus,
                        trackingNumber = del?.trackingNumber,
                        carrierName = del?.carrierName,
                        currency = ord.currency,
                        totalAmount = ord.totalAmount,
                        orderDate = ord.orderDate,
                        syncedAtMillis = now
                    )
                }
            )

            val invoices = runCatching { api.listSalesInvoices(tenantId, companyId).data }
                .getOrDefault(emptyList())
            salesDao.replaceInvoices(
                tenantId,
                companyId,
                invoices.map { inv ->
                    SalesInvoiceEntity(
                        id = inv.id,
                        tenantId = tenantId,
                        companyId = inv.companyId,
                        customerId = inv.customerId,
                        customerName = inv.customer?.name ?: "Customer",
                        invoiceNumber = inv.invoiceNumber,
                        status = inv.status,
                        currency = inv.currency,
                        totalAmount = inv.totalAmount,
                        paidAmount = inv.paidAmount,
                        balanceAmount = inv.balanceAmount,
                        dueDate = inv.dueDate
                    )
                }
            )

            val payments = runCatching { api.listSalesPayments(tenantId, companyId).data }
                .getOrDefault(emptyList())
            salesDao.replaceConfirmedPayments(
                tenantId,
                companyId,
                payments.map { p ->
                    p.toEntity(
                        tenantId = tenantId,
                        branchId = null,
                        fallbackCustomerName = p.customer?.name ?: "Customer",
                        idempotencyKey = null,
                        syncStatus = SyncStatus.CONFIRMED
                    )
                }
            )

            runCatching { api.listBankAccounts(tenantId, companyId).data }.getOrDefault(emptyList())
        }.recoverCatching { throw NetworkClientFactory.parseException(it) }

    suspend fun refreshCatalogAndStock(
        tenantId: String,
        companyId: String?,
        searchQuery: String? = null
    ): Result<List<LowStockAlertDto>> = runCatching {
        val now = System.currentTimeMillis()
        val products = api.listProducts(tenantId, companyId, searchQuery).data
        if (searchQuery.isNullOrBlank()) {
            salesDao.replaceProducts(
                tenantId,
                companyId,
                products.map { p ->
                    ProductEntity(
                        id = p.id,
                        tenantId = tenantId,
                        companyId = p.companyId,
                        sku = p.sku,
                        barcode = p.barcode,
                        name = p.name,
                        itemType = p.itemType,
                        sellingPrice = p.sellingPrice,
                        costPrice = p.costPrice,
                        reorderLevel = p.reorderLevel,
                        categoryName = p.category?.name,
                        brandName = p.brand?.name,
                        syncedAtMillis = now
                    )
                }
            )
        } else {
            salesDao.upsertProducts(
                products.map { p ->
                    ProductEntity(
                        id = p.id,
                        tenantId = tenantId,
                        companyId = p.companyId,
                        sku = p.sku,
                        barcode = p.barcode,
                        name = p.name,
                        itemType = p.itemType,
                        sellingPrice = p.sellingPrice,
                        costPrice = p.costPrice,
                        reorderLevel = p.reorderLevel,
                        categoryName = p.category?.name,
                        brandName = p.brand?.name,
                        syncedAtMillis = now
                    )
                }
            )
        }

        val balances = runCatching { api.listStockBalances(tenantId, companyId).data }
            .getOrDefault(emptyList())
        salesDao.replaceStockBalances(
            tenantId,
            companyId,
            balances.map { b ->
                StockBalanceEntity(
                    id = b.id,
                    tenantId = tenantId,
                    companyId = b.companyId,
                    warehouseId = b.warehouseId,
                    warehouseName = b.warehouse?.name ?: "Warehouse",
                    warehouseCode = b.warehouse?.code ?: "",
                    productId = b.productId,
                    productSku = b.product?.sku ?: "",
                    productName = b.product?.name ?: "Product",
                    quantityOnHand = b.quantityOnHand,
                    quantityReserved = b.quantityReserved,
                    availableQuantity = b.availableQuantity,
                    averageCost = b.averageCost,
                    reorderLevel = b.product?.reorderLevel ?: 0.0,
                    syncedAtMillis = now
                )
            }
        )

        runCatching { api.listLowStockAlerts(tenantId, companyId).data }.getOrDefault(emptyList())
    }.recoverCatching { throw NetworkClientFactory.parseException(it) }

    /**
     * Records an authorized payment using an immutable client-generated idempotencyKey.
     * NEVER marks the payment as POSTED/CONFIRMED until server acknowledges HTTP 201 Created.
     */
    suspend fun submitAuthorizedPayment(
        tenantId: String,
        companyId: String,
        branchId: String?,
        accessScope: TenantAccessScopeDto?,
        customerId: String,
        customerName: String,
        bankAccountId: String?,
        paymentMethod: String,
        currency: String,
        amount: Double,
        referenceNumber: String?,
        notes: String?,
        allocations: List<SalesPaymentAllocationInputDto>
    ): MutationDispatchResult {
        if (accessScope == null || !accessScope.hasPermission("sales:payment:manage", companyId, branchId)) {
            return MutationDispatchResult(
                confirmedByServer = false,
                syncStatus = SyncStatus.FAILED,
                message = "Authorization denied: your role lacks 'sales:payment:manage' permission."
            )
        }

        val nowMillis = System.currentTimeMillis()
        val idempotencyKey = UUID.randomUUID().toString()
        val localId = "local-pay-$idempotencyKey"
        val paymentDateIso = Instant.ofEpochMilli(nowMillis).toString()
        val initialStatus = if (connectivity.isCurrentlyOnline()) SyncStatus.PENDING_SYNC else SyncStatus.OFFLINE

        val request = RecordSalesPaymentRequest(
            companyId = companyId,
            branchId = branchId,
            customerId = customerId,
            bankAccountId = bankAccountId?.takeIf { it.isNotBlank() },
            paymentMethod = paymentMethod,
            paymentDate = paymentDateIso,
            currency = currency,
            amount = amount,
            referenceNumber = referenceNumber?.trim()?.takeIf { it.isNotBlank() },
            notes = notes?.trim()?.takeIf { it.isNotBlank() },
            idempotencyKey = idempotencyKey,
            allocations = allocations
        )

        salesDao.upsertPayment(
            SalesPaymentEntity(
                id = localId,
                tenantId = tenantId,
                companyId = companyId,
                branchId = branchId,
                customerId = customerId,
                customerName = customerName,
                paymentNumber = "PENDING-SYNC",
                paymentMethod = paymentMethod,
                currency = currency,
                amount = amount,
                status = "PENDING_SERVER_POST",
                referenceNumber = request.referenceNumber,
                paymentDate = paymentDateIso,
                idempotencyKey = idempotencyKey,
                syncStatus = initialStatus
            )
        )

        val opId = UUID.randomUUID().toString()
        syncQueueDao.upsert(
            SyncOperationEntity(
                id = opId,
                tenantId = tenantId,
                companyId = companyId,
                branchId = branchId,
                entityType = SyncEntityTypes.PAYMENT_SUBMISSION,
                localEntityId = localId,
                operationType = "CREATE",
                idempotencyKey = idempotencyKey,
                payloadJson = json.encodeToString(RecordSalesPaymentRequest.serializer(), request),
                baseServerUpdatedAt = null,
                status = SyncStatus.PENDING_SYNC,
                createdAtMillis = nowMillis,
                updatedAtMillis = nowMillis
            )
        )

        syncScheduler.scheduleImmediateSync()
        if (!connectivity.isCurrentlyOnline()) {
            return MutationDispatchResult(
                confirmedByServer = false,
                syncStatus = SyncStatus.OFFLINE,
                message = "Payment staged offline (NOT yet posted to GL). Will auto-submit with idempotency key when online."
            )
        }

        syncEngine.processPendingQueue()
        val op = syncQueueDao.getById(opId)
        val status = op?.status ?: SyncStatus.PENDING_SYNC
        return MutationDispatchResult(
            confirmedByServer = status == SyncStatus.CONFIRMED,
            syncStatus = status,
            message = when (status) {
                SyncStatus.CONFIRMED -> "Payment posted & confirmed by SalesFlow ERP."
                SyncStatus.FAILED -> op?.lastErrorMessage ?: "Server rejected payment submission."
                else -> "Payment pending server confirmation — do not assume posted until Confirmed."
            }
        )
    }
}
