package com.salesflow.erp.data.repository

import com.salesflow.erp.core.database.*
import com.salesflow.erp.core.model.*
import com.salesflow.erp.core.network.NetworkClientFactory
import com.salesflow.erp.core.network.SalesFlowRetrofitApi
import com.salesflow.erp.core.sync.*
import kotlinx.coroutines.flow.Flow
import java.util.UUID

class ApprovalsAndAiRepository(
    private val api: SalesFlowRetrofitApi,
    private val notificationsDao: NotificationsAndAiDao,
    private val syncQueueDao: SyncQueueDao,
    private val syncEngine: SyncEngine,
    private val syncScheduler: SyncScheduler,
    private val connectivity: ConnectivityStateProvider
) {
    private val json = NetworkClientFactory.json

    fun observeNotifications(tenantId: String): Flow<List<NotificationItemEntity>> =
        notificationsDao.observeNotifications(tenantId)

    fun observeApprovals(tenantId: String, companyId: String?): Flow<List<ApprovalItemEntity>> =
        notificationsDao.observeApprovals(tenantId, companyId)

    fun observeAiMessages(tenantId: String): Flow<List<AiChatMessageEntity>> =
        notificationsDao.observeAiMessages(tenantId)

    fun observeSyncQueue(tenantId: String?): Flow<List<SyncOperationEntity>> =
        if (tenantId.isNullOrBlank()) syncQueueDao.observeAllOperations()
        else syncQueueDao.observeOperations(tenantId)

    fun observeActiveQueueCount(): Flow<Int> = syncQueueDao.observeActiveQueueCount()

    suspend fun refreshAll(tenantId: String, companyId: String?): Result<Int> = runCatching {
        var unreadCount = 0
        runCatching { api.listNotifications(tenantId, companyId).data }.onSuccess { notifResp ->
            unreadCount = notifResp.unreadCount
            notificationsDao.replaceConfirmedNotifications(
                tenantId,
                notifResp.items.map { n ->
                    NotificationItemEntity(
                        id = n.id,
                        tenantId = tenantId,
                        companyId = n.companyId,
                        category = n.category,
                        eventType = n.eventType,
                        title = n.title,
                        message = n.message,
                        resourceType = n.resourceType,
                        resourceId = n.resourceId,
                        isRead = n.isRead,
                        createdAt = n.createdAt,
                        syncStatus = SyncStatus.CONFIRMED
                    )
                }
            )
        }

        val combinedApprovals = mutableListOf<ApprovalItemEntity>()
        runCatching { api.listWorkflowApprovals(tenantId, companyId).data }.onSuccess { list ->
            combinedApprovals += list.map { it.toEntity(tenantId, SyncStatus.CONFIRMED) }
        }
        runCatching { api.listAiProposals(tenantId, companyId).data }.onSuccess { list ->
            combinedApprovals += list.map { it.toEntity(tenantId, SyncStatus.CONFIRMED) }
        }
        runCatching { api.listSalesQuotations(tenantId, companyId).data }.onSuccess { list ->
            combinedApprovals += list
                .filter { it.status == "PENDING_APPROVAL" || it.status == "SUBMITTED" }
                .map { it.toEntity(tenantId, SyncStatus.CONFIRMED) }
        }

        notificationsDao.replaceConfirmedApprovals(tenantId, companyId, combinedApprovals)
        unreadCount
    }.recoverCatching { throw NetworkClientFactory.parseException(it) }

    suspend fun markNotificationRead(tenantId: String, notificationId: String) {
        notificationsDao.markNotificationReadLocal(notificationId, SyncStatus.SYNCING)
        runCatching { api.markNotificationRead(tenantId, notificationId) }.onSuccess {
            notificationsDao.markNotificationReadLocal(notificationId, SyncStatus.CONFIRMED)
        }
    }

    suspend fun decideApproval(
        approval: ApprovalItemEntity,
        decision: String, // APPROVE | REJECT
        comment: String?,
        accessScope: TenantAccessScopeDto?
    ): MutationDispatchResult {
        if (accessScope == null ||
            !accessScope.hasPermission(approval.requiredPermission, approval.companyId, null)
        ) {
            return MutationDispatchResult(
                confirmedByServer = false,
                syncStatus = SyncStatus.FAILED,
                message = "Missing required permission '${approval.requiredPermission}' to decide this approval."
            )
        }

        val nowMillis = System.currentTimeMillis()
        notificationsDao.upsertApproval(
            approval.copy(syncStatus = SyncStatus.PENDING_SYNC, syncError = null)
        )

        val payload = ApprovalDecisionQueuedPayload(
            approvalKind = approval.approvalKind,
            targetId = approval.id,
            decision = decision,
            comment = comment
        )
        val opId = UUID.randomUUID().toString()
        syncQueueDao.upsert(
            SyncOperationEntity(
                id = opId,
                tenantId = approval.tenantId,
                companyId = approval.companyId,
                branchId = null,
                entityType = SyncEntityTypes.APPROVAL_DECISION,
                localEntityId = approval.id,
                operationType = "TRANSITION",
                idempotencyKey = UUID.randomUUID().toString(),
                payloadJson = json.encodeToString(ApprovalDecisionQueuedPayload.serializer(), payload),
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
                message = "Approval decision queued offline. Remains PENDING until server confirms authorization."
            )
        }

        syncEngine.processPendingQueue()
        val after = syncQueueDao.getById(opId)
        val status = after?.status ?: SyncStatus.PENDING_SYNC
        return MutationDispatchResult(
            confirmedByServer = status == SyncStatus.CONFIRMED,
            syncStatus = status,
            message = when (status) {
                SyncStatus.CONFIRMED -> "Approval $decision confirmed by ERP server."
                SyncStatus.FAILED -> after?.lastErrorMessage ?: "Approval rejected by server."
                else -> "Decision awaiting server confirmation."
            }
        )
    }

    suspend fun askAiAssistant(
        tenantId: String,
        companyId: String?,
        branchId: String?,
        question: String,
        provider: String = "LOCAL_DETERMINISTIC"
    ): Result<AiChatMessageEntity> = runCatching {
        if (!connectivity.isCurrentlyOnline()) {
            error("Live connection required to query SalesFlow AI Copilot so financial metrics remain strictly factual.")
        }
        val response = api.askAiCopilot(
            tenantId,
            AskAiCopilotRequest(
                companyId = companyId,
                branchId = branchId,
                question = question.trim(),
                provider = provider,
                autoProposeActions = true
            )
        ).data

        val entity = AiChatMessageEntity(
            id = response.interactionId,
            tenantId = tenantId,
            companyId = companyId,
            question = response.questionRedacted,
            answerText = response.answerText,
            provider = response.provider,
            modelName = response.modelName,
            redactionCount = response.redactionSummary.count,
            toolsSummary = response.toolExecutions.joinToString { "${it.toolKey} (${it.recordCount})" },
            totalTokens = response.tokenUsage.totalTokens,
            verifiedMetricsJson = response.verifiedMetrics?.toString(),
            createdAtMillis = System.currentTimeMillis()
        )
        notificationsDao.insertAiMessage(entity)
        entity
    }.recoverCatching { throw NetworkClientFactory.parseException(it) }

    suspend fun flushQueueNow(): SyncBatchResult = syncEngine.processPendingQueue()

    suspend fun retryOperation(operationId: String) {
        syncEngine.retryFailedOperation(operationId)
        syncScheduler.scheduleImmediateSync()
    }

    suspend fun discardOperation(operationId: String) = syncEngine.discardOperation(operationId)

    suspend fun resolveConflictKeepServer(operationId: String) =
        syncEngine.resolveConflictKeepServer(operationId)

    suspend fun resolveConflictApplyDraft(operationId: String) {
        syncEngine.resolveConflictApplyLocalDraft(operationId)
        syncScheduler.scheduleImmediateSync()
    }

    suspend fun pruneConfirmedQueue() = syncQueueDao.pruneConfirmed()
}
