package com.salesflow.erp

import com.salesflow.erp.core.config.AppEnvironmentConfig
import com.salesflow.erp.core.database.*
import com.salesflow.erp.core.model.TenantAccessScopeDto
import com.salesflow.erp.core.network.NetworkClientFactory
import com.salesflow.erp.core.storage.SessionState
import com.salesflow.erp.core.storage.SessionStore
import com.salesflow.erp.core.sync.ConnectivityStateProvider
import com.salesflow.erp.core.sync.LeadStageQueuedPayload
import com.salesflow.erp.core.sync.SyncEngine
import com.salesflow.erp.core.sync.SyncScheduler
import com.salesflow.erp.data.repository.SalesAndCatalogRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

class SyncEngineAndRepositoryTest {

    private lateinit var mockWebServer: MockWebServer
    private lateinit var sessionStore: FakeSessionStore
    private lateinit var connectivity: FakeConnectivityProvider
    private lateinit var syncQueueDao: FakeSyncQueueDao
    private lateinit var crmDao: FakeCrmDao
    private lateinit var salesDao: FakeSalesDao
    private lateinit var notificationsDao: FakeNotificationsDao
    private lateinit var syncScheduler: FakeSyncScheduler
    private var virtualClockMillis: Long = 10_000_000L

    private lateinit var syncEngine: SyncEngine
    private lateinit var salesRepo: SalesAndCatalogRepository

    @Before
    fun setUp() {
        mockWebServer = MockWebServer()
        mockWebServer.start()

        sessionStore = FakeSessionStore(
            SessionState(
                isAuthenticated = true,
                accessToken = "test-access-jwt",
                refreshToken = "test-refresh-jwt",
                userId = "u1",
                activeTenantId = "t1",
                activeCompanyId = "c1"
            )
        )
        connectivity = FakeConnectivityProvider(online = true)
        syncQueueDao = FakeSyncQueueDao()
        crmDao = FakeCrmDao()
        salesDao = FakeSalesDao()
        notificationsDao = FakeNotificationsDao()
        syncScheduler = FakeSyncScheduler()

        val config = AppEnvironmentConfig(
            apiBaseUrl = mockWebServer.url("/api").toString(),
            environment = "test",
            versionName = "0.1.0-test"
        )
        val api = NetworkClientFactory.createRetrofitApi(config, sessionStore, enableDebugLogging = false)

        syncEngine = SyncEngine(
            api = api,
            syncQueueDao = syncQueueDao,
            crmDao = crmDao,
            salesDao = salesDao,
            notificationsDao = notificationsDao,
            connectivity = connectivity,
            clockMillis = { virtualClockMillis }
        )

        salesRepo = SalesAndCatalogRepository(
            api = api,
            salesDao = salesDao,
            syncQueueDao = syncQueueDao,
            syncEngine = syncEngine,
            syncScheduler = syncScheduler,
            connectivity = connectivity
        )
    }

    @After
    fun tearDown() {
        mockWebServer.shutdown()
    }

    @Test
    fun offlinePaymentStagesDraftAndNeverReportsConfirmedEarly() = runTest {
        connectivity.setOnline(false)
        val authorizedScope = TenantAccessScopeDto(
            tenantId = "t1",
            membershipId = "m1",
            companyPermissions = mapOf("c1" to listOf("sales:payment:manage"))
        )

        val result = salesRepo.submitAuthorizedPayment(
            tenantId = "t1",
            companyId = "c1",
            branchId = null,
            accessScope = authorizedScope,
            customerId = "cust-1",
            customerName = "Acme Logistics",
            bankAccountId = "bank-1",
            paymentMethod = "BANK_TRANSFER",
            currency = "USD",
            amount = 500.0,
            referenceNumber = "TXN-900",
            notes = "Field collection",
            allocations = emptyList()
        )

        assertFalse(result.confirmedByServer)
        assertEquals(SyncStatus.OFFLINE, result.syncStatus)
        assertTrue(syncScheduler.immediateScheduledCount > 0)

        val localPayments = salesDao.observePayments("t1", "c1").first()
        assertEquals(1, localPayments.size)
        assertEquals("PENDING_SERVER_POST", localPayments.first().status)
        assertEquals(SyncStatus.OFFLINE, localPayments.first().syncStatus)
        assertNotNull(localPayments.first().idempotencyKey)

        val queuedOps = syncQueueDao.observeOperations("t1").first()
        assertEquals(1, queuedOps.size)
        assertEquals(SyncStatus.PENDING_SYNC, queuedOps.first().status)
    }

    @Test
    fun unauthorizedPaymentIsBlockedBeforeQueueing() = runTest {
        val restrictedScope = TenantAccessScopeDto(
            tenantId = "t1",
            membershipId = "m1",
            companyPermissions = mapOf("c1" to listOf("sales:invoice:read"))
        )

        val result = salesRepo.submitAuthorizedPayment(
            tenantId = "t1",
            companyId = "c1",
            branchId = null,
            accessScope = restrictedScope,
            customerId = "cust-1",
            customerName = "Acme Logistics",
            bankAccountId = null,
            paymentMethod = "CASH",
            currency = "USD",
            amount = 120.0,
            referenceNumber = null,
            notes = null,
            allocations = emptyList()
        )

        assertFalse(result.confirmedByServer)
        assertEquals(SyncStatus.FAILED, result.syncStatus)
        assertTrue(salesDao.observePayments("t1", "c1").first().isEmpty())
        assertTrue(syncQueueDao.observeOperations("t1").first().isEmpty())
    }

    @Test
    fun queuedPaymentRetriesWithSameIdempotencyKeyAndConfirmsOn201() = runTest {
        connectivity.setOnline(false)
        val authorizedScope = TenantAccessScopeDto(
            tenantId = "t1",
            membershipId = "m1",
            isOwner = true
        )

        salesRepo.submitAuthorizedPayment(
            tenantId = "t1",
            companyId = "c1",
            branchId = null,
            accessScope = authorizedScope,
            customerId = "cust-1",
            customerName = "Acme Logistics",
            bankAccountId = "bank-1",
            paymentMethod = "CARD",
            currency = "USD",
            amount = 275.50,
            referenceNumber = "POS-11",
            notes = null,
            allocations = emptyList()
        )

        val queuedOp = syncQueueDao.observeOperations("t1").first().single()
        val originalIdempotencyKey = queuedOp.idempotencyKey

        // Come back online, but first server attempt returns 503 Service Unavailable
        connectivity.setOnline(true)
        mockWebServer.enqueue(
            MockResponse()
                .setResponseCode(503)
                .setBody("""{"success":false,"error":{"code":"TEMP_UNAVAILABLE","message":"Busy","statusCode":503}}""")
        )

        val firstBatch = syncEngine.processPendingQueue()
        assertEquals(1, firstBatch.processedCount)
        assertEquals(1, firstBatch.retryScheduledCount)
        assertEquals(0, firstBatch.confirmedCount)

        val afterFirstTry = syncQueueDao.getById(queuedOp.id)!!
        assertEquals(SyncStatus.PENDING_SYNC, afterFirstTry.status)
        assertEquals(1, afterFirstTry.attemptCount)
        assertTrue(afterFirstTry.nextAttemptAtMillis > virtualClockMillis)

        // Advance virtual clock beyond exponential backoff window and serve HTTP 201 Created
        virtualClockMillis = afterFirstTry.nextAttemptAtMillis + 1_000L
        mockWebServer.enqueue(
            MockResponse()
                .setResponseCode(201)
                .setBody(
                    """
                    {
                      "success": true,
                      "data": {
                        "id": "pay-srv-88",
                        "companyId": "c1",
                        "receiptNumber": "RCPT-2026-0088",
                        "customerId": "cust-1",
                        "paymentMethod": "CARD",
                        "currency": "USD",
                        "amount": "275.50",
                        "paymentDate": "2026-12-04T09:00:00Z",
                        "referenceNumber": "POS-11"
                      },
                      "meta": { "requestId": "req-1", "timestamp": "2026-12-04T09:00:01Z", "version": "1" }
                    }
                    """.trimIndent()
                )
        )

        val secondBatch = syncEngine.processPendingQueue()
        assertEquals(1, secondBatch.confirmedCount)

        val firstHttpReq = mockWebServer.takeRequest()
        val secondHttpReq = mockWebServer.takeRequest()
        val firstBody = firstHttpReq.body.readUtf8()
        val secondBody = secondHttpReq.body.readUtf8()
        assertTrue(firstBody.contains(originalIdempotencyKey))
        assertTrue(secondBody.contains(originalIdempotencyKey))

        val storedPayments = salesDao.observePayments("t1", "c1").first()
        assertEquals(1, storedPayments.size)
        assertEquals("pay-srv-88", storedPayments.first().id)
        assertEquals("RCPT-2026-0088", storedPayments.first().paymentNumber)
        assertEquals("POSTED", storedPayments.first().status)
        assertEquals(SyncStatus.CONFIRMED, storedPayments.first().syncStatus)
    }

    @Test
    fun staleLeadVersionTriggersConflictAndSupportsKeepServerResolution() = runTest {
        val localLead = CrmLeadEntity(
            id = "lead-1",
            tenantId = "t1",
            companyId = "c1",
            branchId = null,
            code = "LD-001",
            title = "Annual ERP License",
            fullName = "Sara Khan",
            companyName = "BluePeak Ltd",
            email = "sara@bluepeak.example",
            phone = null,
            status = "CONTACTED",
            pipelineId = "pipe-1",
            stageId = "stage-proposal",
            stageName = "Proposal",
            expectedValue = 12000.0,
            currency = "USD",
            updatedAt = "2026-12-04T08:00:00Z",
            syncStatus = SyncStatus.PENDING_SYNC
        )
        crmDao.upsertLead(localLead)

        val payloadJson = NetworkClientFactory.json.encodeToString(
            LeadStageQueuedPayload.serializer(),
            LeadStageQueuedPayload(
                leadId = "lead-1",
                stageId = "stage-proposal",
                stageName = "Proposal",
                forceOverwrite = false
            )
        )

        val op = SyncOperationEntity(
            id = "op-conflict-1",
            tenantId = "t1",
            companyId = "c1",
            branchId = null,
            entityType = SyncEntityTypes.LEAD_STAGE,
            localEntityId = "lead-1",
            operationType = "TRANSITION",
            idempotencyKey = "idem-lead-stage-1",
            payloadJson = payloadJson,
            baseServerUpdatedAt = "2026-12-04T07:00:00Z", // Older than server timestamp below
            status = SyncStatus.PENDING_SYNC,
            createdAtMillis = virtualClockMillis,
            updatedAtMillis = virtualClockMillis
        )
        syncQueueDao.upsert(op)

        // Server returns newer updatedAt for lead-1
        mockWebServer.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody(
                    """
                    {
                      "success": true,
                      "data": [
                        {
                          "id": "lead-1",
                          "tenantId": "t1",
                          "companyId": "c1",
                          "code": "LD-001",
                          "title": "Annual ERP License",
                          "fullName": "Sara Khan",
                          "companyName": "BluePeak Ltd",
                          "status": "QUALIFIED",
                          "pipelineId": "pipe-1",
                          "stageId": "stage-qualified",
                          "stage": { "id": "stage-qualified", "key": "QUALIFIED", "name": "Qualified (Server)", "stageType": "OPEN", "sortOrder": 2 },
                          "expectedValue": "15000.00",
                          "currency": "USD",
                          "updatedAt": "2026-12-04T08:30:00Z"
                        }
                      ],
                      "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 },
                      "meta": { "requestId": "req-2", "timestamp": "2026-12-04T08:35:00Z", "version": "1" }
                    }
                    """.trimIndent()
                )
        )

        val batch = syncEngine.processPendingQueue()
        assertEquals(1, batch.conflictCount)

        val conflictedOp = syncQueueDao.getById("op-conflict-1")!!
        assertEquals(SyncStatus.CONFLICT, conflictedOp.status)
        assertNotNull(conflictedOp.conflictServerJson)
        assertEquals(SyncStatus.CONFLICT, crmDao.getLeadById("lead-1")?.syncStatus)

        // Resolving via Keep Server restores server stage and clears conflict from outbox
        syncEngine.resolveConflictKeepServer("op-conflict-1")
        assertNull(syncQueueDao.getById("op-conflict-1"))
        val resolvedLead = crmDao.getLeadById("lead-1")!!
        assertEquals("Qualified (Server)", resolvedLead.stageName)
        assertEquals(15000.0, resolvedLead.expectedValue, 0.01)
        assertEquals(SyncStatus.CONFIRMED, resolvedLead.syncStatus)
    }

    // ==================== LIGHTWEIGHT IN-MEMORY FAKES ====================

    private class FakeSessionStore(initial: SessionState) : SessionStore {
        private val flow = MutableStateFlow(initial)
        override val sessionFlow: Flow<SessionState> = flow
        override suspend fun current(): SessionState = flow.value
        override suspend fun saveLoginSession(
            accessToken: String,
            refreshToken: String,
            sessionId: String,
            userId: String,
            email: String,
            displayName: String
        ) {
            flow.value = flow.value.copy(
                isAuthenticated = true,
                accessToken = accessToken,
                refreshToken = refreshToken,
                sessionId = sessionId,
                userId = userId,
                userEmail = email,
                userDisplayName = displayName
            )
        }
        override suspend fun updateTokens(accessToken: String, refreshToken: String) {
            flow.value = flow.value.copy(accessToken = accessToken, refreshToken = refreshToken)
        }
        override suspend fun setActiveTenant(tenantId: String, tenantName: String) {
            flow.value = flow.value.copy(activeTenantId = tenantId, activeTenantName = tenantName)
        }
        override suspend fun setActiveCompany(companyId: String?, companyName: String?, currency: String) {
            flow.value = flow.value.copy(
                activeCompanyId = companyId,
                activeCompanyName = companyName,
                activeCompanyCurrency = currency
            )
        }
        override suspend fun setActiveBranch(branchId: String?, branchName: String?) {
            flow.value = flow.value.copy(activeBranchId = branchId, activeBranchName = branchName)
        }
        override suspend fun saveFcmToken(token: String) {
            flow.value = flow.value.copy(fcmToken = token)
        }
        override suspend fun updateLastSync(timestampMillis: Long) {
            flow.value = flow.value.copy(lastSyncMillis = timestampMillis)
        }
        override suspend fun clearSession() {
            flow.value = SessionState()
        }
    }

    private class FakeConnectivityProvider(online: Boolean) : ConnectivityStateProvider {
        private val _online = MutableStateFlow(online)
        override val isOnline: StateFlow<Boolean> = _online
        fun setOnline(online: Boolean) { _online.value = online }
        override fun isCurrentlyOnline(): Boolean = _online.value
    }

    private class FakeSyncScheduler : SyncScheduler {
        var immediateScheduledCount = 0
        var periodicScheduledCount = 0
        override fun scheduleImmediateSync() { immediateScheduledCount++ }
        override fun schedulePeriodicSync() { periodicScheduledCount++ }
    }

    private class FakeSyncQueueDao : SyncQueueDao {
        private val state = MutableStateFlow<Map<String, SyncOperationEntity>>(emptyMap())
        override fun observeOperations(tenantId: String): Flow<List<SyncOperationEntity>> =
            state.map { map -> map.values.filter { it.tenantId == tenantId }.sortedByDescending { it.createdAtMillis } }
        override fun observeAllOperations(): Flow<List<SyncOperationEntity>> =
            state.map { map -> map.values.sortedByDescending { it.createdAtMillis } }
        override fun observeActiveQueueCount(): Flow<Int> =
            state.map { map -> map.values.count { it.status != SyncStatus.CONFIRMED } }
        override suspend fun listDueOperations(nowMillis: Long): List<SyncOperationEntity> =
            state.value.values.filter {
                (it.status == SyncStatus.PENDING_SYNC || it.status == SyncStatus.FAILED) &&
                    it.attemptCount < it.maxAttempts &&
                    it.nextAttemptAtMillis <= nowMillis
            }.sortedBy { it.createdAtMillis }
        override suspend fun getById(id: String): SyncOperationEntity? = state.value[id]
        override suspend fun upsert(op: SyncOperationEntity) { state.value = state.value + (op.id to op) }
        override suspend fun deleteById(id: String) { state.value = state.value - id }
        override suspend fun pruneConfirmed() {
            state.value = state.value.filterValues { it.status != SyncStatus.CONFIRMED }
        }
    }

    private class FakeCrmDao : CrmDao {
        private val parties = MutableStateFlow<Map<String, CrmPartyEntity>>(emptyMap())
        private val leads = MutableStateFlow<Map<String, CrmLeadEntity>>(emptyMap())
        private val activities = MutableStateFlow<Map<String, CrmActivityEntity>>(emptyMap())
        private val tasks = MutableStateFlow<Map<String, CrmTaskEntity>>(emptyMap())

        override fun observeParties(tenantId: String, companyId: String?): Flow<List<CrmPartyEntity>> =
            parties.map { m -> m.values.filter { it.tenantId == tenantId && (companyId == null || it.companyId == companyId) } }
        override suspend fun getPartyById(id: String): CrmPartyEntity? = parties.value[id]
        override suspend fun upsertParty(item: CrmPartyEntity) { parties.value = parties.value + (item.id to item) }
        override suspend fun upsertParties(items: List<CrmPartyEntity>) { parties.value = parties.value + items.associateBy { it.id } }
        override suspend fun deleteConfirmedParties(tenantId: String, companyId: String?) {
            parties.value = parties.value.filterValues { !(it.tenantId == tenantId && (companyId == null || it.companyId == companyId) && it.syncStatus == SyncStatus.CONFIRMED) }
        }
        override suspend fun deletePartyById(id: String) { parties.value = parties.value - id }

        override fun observeLeads(tenantId: String, companyId: String?): Flow<List<CrmLeadEntity>> =
            leads.map { m -> m.values.filter { it.tenantId == tenantId && (companyId == null || it.companyId == companyId) } }
        override suspend fun getLeadById(id: String): CrmLeadEntity? = leads.value[id]
        override suspend fun upsertLead(item: CrmLeadEntity) { leads.value = leads.value + (item.id to item) }
        override suspend fun upsertLeads(items: List<CrmLeadEntity>) { leads.value = leads.value + items.associateBy { it.id } }
        override suspend fun deleteConfirmedLeads(tenantId: String, companyId: String?) {
            leads.value = leads.value.filterValues { !(it.tenantId == tenantId && (companyId == null || it.companyId == companyId) && it.syncStatus == SyncStatus.CONFIRMED) }
        }
        override suspend fun deleteLeadById(id: String) { leads.value = leads.value - id }

        override fun observeActivities(tenantId: String, companyId: String?): Flow<List<CrmActivityEntity>> =
            activities.map { m -> m.values.filter { it.tenantId == tenantId && (companyId == null || it.companyId == companyId) } }
        override suspend fun upsertActivity(item: CrmActivityEntity) { activities.value = activities.value + (item.id to item) }
        override suspend fun upsertActivities(items: List<CrmActivityEntity>) { activities.value = activities.value + items.associateBy { it.id } }
        override suspend fun deleteConfirmedActivities(tenantId: String, companyId: String?) {
            activities.value = activities.value.filterValues { !(it.tenantId == tenantId && (companyId == null || it.companyId == companyId) && it.syncStatus == SyncStatus.CONFIRMED) }
        }
        override suspend fun deleteActivityById(id: String) { activities.value = activities.value - id }

        override fun observeTasks(tenantId: String, companyId: String?): Flow<List<CrmTaskEntity>> =
            tasks.map { m -> m.values.filter { it.tenantId == tenantId && (companyId == null || it.companyId == companyId) } }
        override suspend fun getTaskById(id: String): CrmTaskEntity? = tasks.value[id]
        override suspend fun upsertTask(item: CrmTaskEntity) { tasks.value = tasks.value + (item.id to item) }
        override suspend fun upsertTasks(items: List<CrmTaskEntity>) { tasks.value = tasks.value + items.associateBy { it.id } }
        override suspend fun deleteConfirmedTasks(tenantId: String, companyId: String?) {
            tasks.value = tasks.value.filterValues { !(it.tenantId == tenantId && (companyId == null || it.companyId == companyId) && it.syncStatus == SyncStatus.CONFIRMED) }
        }
        override suspend fun deleteTaskById(id: String) { tasks.value = tasks.value - id }
    }

    private class FakeSalesDao : SalesAndInventoryDao {
        private val orders = MutableStateFlow<Map<String, SalesOrderEntity>>(emptyMap())
        private val invoices = MutableStateFlow<Map<String, SalesInvoiceEntity>>(emptyMap())
        private val payments = MutableStateFlow<Map<String, SalesPaymentEntity>>(emptyMap())
        private val products = MutableStateFlow<Map<String, ProductEntity>>(emptyMap())
        private val stock = MutableStateFlow<Map<String, StockBalanceEntity>>(emptyMap())

        override fun observeOrders(tenantId: String, companyId: String?): Flow<List<SalesOrderEntity>> =
            orders.map { m -> m.values.filter { it.tenantId == tenantId && (companyId == null || it.companyId == companyId) } }
        override suspend fun upsertOrders(items: List<SalesOrderEntity>) { orders.value = orders.value + items.associateBy { it.id } }
        override suspend fun deleteOrdersForScope(tenantId: String, companyId: String?) {
            orders.value = orders.value.filterValues { !(it.tenantId == tenantId && (companyId == null || it.companyId == companyId)) }
        }

        override fun observeInvoices(tenantId: String, companyId: String?): Flow<List<SalesInvoiceEntity>> =
            invoices.map { m -> m.values.filter { it.tenantId == tenantId && (companyId == null || it.companyId == companyId) } }
        override suspend fun upsertInvoices(items: List<SalesInvoiceEntity>) { invoices.value = invoices.value + items.associateBy { it.id } }
        override suspend fun deleteInvoicesForScope(tenantId: String, companyId: String?) {
            invoices.value = invoices.value.filterValues { !(it.tenantId == tenantId && (companyId == null || it.companyId == companyId)) }
        }

        override fun observePayments(tenantId: String, companyId: String?): Flow<List<SalesPaymentEntity>> =
            payments.map { m -> m.values.filter { it.tenantId == tenantId && (companyId == null || it.companyId == companyId) } }
        override suspend fun getPaymentById(id: String): SalesPaymentEntity? = payments.value[id]
        override suspend fun upsertPayment(item: SalesPaymentEntity) { payments.value = payments.value + (item.id to item) }
        override suspend fun upsertPayments(items: List<SalesPaymentEntity>) { payments.value = payments.value + items.associateBy { it.id } }
        override suspend fun deleteConfirmedPayments(tenantId: String, companyId: String?) {
            payments.value = payments.value.filterValues { !(it.tenantId == tenantId && (companyId == null || it.companyId == companyId) && it.syncStatus == SyncStatus.CONFIRMED) }
        }
        override suspend fun deletePaymentById(id: String) { payments.value = payments.value - id }

        override fun observeProducts(tenantId: String, companyId: String?): Flow<List<ProductEntity>> =
            products.map { m -> m.values.filter { it.tenantId == tenantId && (companyId == null || it.companyId == companyId) } }
        override suspend fun upsertProducts(items: List<ProductEntity>) { products.value = products.value + items.associateBy { it.id } }
        override suspend fun deleteProductsForScope(tenantId: String, companyId: String?) {
            products.value = products.value.filterValues { !(it.tenantId == tenantId && (companyId == null || it.companyId == companyId)) }
        }

        override fun observeStockBalances(tenantId: String, companyId: String?): Flow<List<StockBalanceEntity>> =
            stock.map { m -> m.values.filter { it.tenantId == tenantId && (companyId == null || it.companyId == companyId) } }
        override suspend fun upsertStockBalances(items: List<StockBalanceEntity>) { stock.value = stock.value + items.associateBy { it.id } }
        override suspend fun deleteStockForScope(tenantId: String, companyId: String?) {
            stock.value = stock.value.filterValues { !(it.tenantId == tenantId && (companyId == null || it.companyId == companyId)) }
        }
    }

    private class FakeNotificationsDao : NotificationsAndAiDao {
        private val notifications = MutableStateFlow<Map<String, NotificationItemEntity>>(emptyMap())
        private val approvals = MutableStateFlow<Map<String, ApprovalItemEntity>>(emptyMap())
        private val aiMessages = MutableStateFlow<Map<String, AiChatMessageEntity>>(emptyMap())

        override fun observeNotifications(tenantId: String): Flow<List<NotificationItemEntity>> =
            notifications.map { m -> m.values.filter { it.tenantId == tenantId } }
        override suspend fun upsertNotifications(items: List<NotificationItemEntity>) {
            notifications.value = notifications.value + items.associateBy { it.id }
        }
        override suspend fun markNotificationReadLocal(id: String, syncStatus: SyncStatus) {
            notifications.value[id]?.let {
                notifications.value = notifications.value + (id to it.copy(isRead = true, syncStatus = syncStatus))
            }
        }
        override suspend fun deleteConfirmedNotifications(tenantId: String) {
            notifications.value = notifications.value.filterValues { !(it.tenantId == tenantId && it.syncStatus == SyncStatus.CONFIRMED) }
        }

        override fun observeApprovals(tenantId: String, companyId: String?): Flow<List<ApprovalItemEntity>> =
            approvals.map { m -> m.values.filter { it.tenantId == tenantId && (companyId == null || it.companyId == companyId) } }
        override suspend fun getApprovalById(id: String): ApprovalItemEntity? = approvals.value[id]
        override suspend fun upsertApproval(item: ApprovalItemEntity) { approvals.value = approvals.value + (item.id to item) }
        override suspend fun upsertApprovals(items: List<ApprovalItemEntity>) { approvals.value = approvals.value + items.associateBy { it.id } }
        override suspend fun deleteConfirmedApprovals(tenantId: String, companyId: String?) {
            approvals.value = approvals.value.filterValues { !(it.tenantId == tenantId && (companyId == null || it.companyId == companyId) && it.syncStatus == SyncStatus.CONFIRMED) }
        }

        override fun observeAiMessages(tenantId: String): Flow<List<AiChatMessageEntity>> =
            aiMessages.map { m -> m.values.filter { it.tenantId == tenantId } }
        override suspend fun insertAiMessage(item: AiChatMessageEntity) {
            aiMessages.value = aiMessages.value + (item.id to item)
        }
    }
}
