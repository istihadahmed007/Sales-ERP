package com.salesflow.erp.core.sync

import com.salesflow.erp.core.database.*
import com.salesflow.erp.core.model.*
import com.salesflow.erp.core.network.ApiHttpException
import com.salesflow.erp.core.network.NetworkClientFactory
import com.salesflow.erp.core.network.SalesFlowRetrofitApi
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable

interface SyncScheduler {
    fun scheduleImmediateSync()
    fun schedulePeriodicSync()
}

@Serializable
data class LeadStageQueuedPayload(
    val leadId: String,
    val stageId: String,
    val stageName: String,
    val lostNotes: String? = null,
    val forceOverwrite: Boolean = false
)

@Serializable
data class TaskCompleteQueuedPayload(
    val taskId: String
)

@Serializable
data class ApprovalDecisionQueuedPayload(
    val approvalKind: String, // WORKFLOW | AI_PROPOSAL | SALES_QUOTATION
    val targetId: String,
    val decision: String, // APPROVE | REJECT
    val comment: String? = null
)

data class SyncBatchResult(
    val processedCount: Int,
    val confirmedCount: Int,
    val retryScheduledCount: Int,
    val failedCount: Int,
    val conflictCount: Int
)

/**
 * Coordinates durable outbox operations between Room and SalesFlow backend APIs.
 * Enforces strict state transitions (PENDING_SYNC -> SYNCING -> CONFIRMED | FAILED | CONFLICT)
 * and never reports pending mutations as confirmed prior to server acknowledgment.
 */
class SyncEngine(
    private val api: SalesFlowRetrofitApi,
    private val syncQueueDao: SyncQueueDao,
    private val crmDao: CrmDao,
    private val salesDao: SalesAndInventoryDao,
    private val notificationsDao: NotificationsAndAiDao,
    private val connectivity: ConnectivityStateProvider,
    private val clockMillis: () -> Long = { System.currentTimeMillis() }
) {
    private val json = NetworkClientFactory.json
    private val syncMutex = Mutex()

    suspend fun processPendingQueue(): SyncBatchResult = syncMutex.withLock {
        if (!connectivity.isCurrentlyOnline()) {
            return@withLock SyncBatchResult(0, 0, 0, 0, 0)
        }

        val dueOps = syncQueueDao.listDueOperations(clockMillis())
        var confirmed = 0
        var retried = 0
        var failed = 0
        var conflict = 0

        for (op in dueOps) {
            val now = clockMillis()
            val syncingOp = op.copy(status = SyncStatus.SYNCING, updatedAtMillis = now)
            syncQueueDao.upsert(syncingOp)
            updateLocalEntityStatus(op, SyncStatus.SYNCING, error = null)

            val outcome = runCatching {
                executeOperation(syncingOp)
            }.recoverCatching { throwable ->
                throw NetworkClientFactory.parseException(throwable)
            }

            outcome.fold(
                onSuccess = {
                    confirmed++
                    syncQueueDao.upsert(
                        syncingOp.copy(
                            status = SyncStatus.CONFIRMED,
                            lastErrorMessage = null,
                            updatedAtMillis = clockMillis()
                        )
                    )
                },
                onFailure = { rawErr ->
                    val decision = SyncRetryPolicy.evaluateFailure(
                        throwable = rawErr,
                        currentAttemptCount = syncingOp.attemptCount,
                        maxAttempts = syncingOp.maxAttempts,
                        nowMillis = clockMillis()
                    )
                    when (decision.nextStatus) {
                        SyncStatus.CONFLICT -> conflict++
                        SyncStatus.FAILED -> failed++
                        else -> retried++
                    }

                    val persisted = syncQueueDao.getById(syncingOp.id) ?: syncingOp
                    syncQueueDao.upsert(
                        persisted.copy(
                            status = decision.nextStatus,
                            attemptCount = decision.nextAttemptCount,
                            nextAttemptAtMillis = decision.nextAttemptAtMillis,
                            lastHttpCode = decision.httpCode,
                            lastErrorMessage = decision.errorMessage,
                            updatedAtMillis = clockMillis()
                        )
                    )
                    updateLocalEntityStatus(op, decision.nextStatus, decision.errorMessage)
                }
            )
        }

        SyncBatchResult(
            processedCount = dueOps.size,
            confirmedCount = confirmed,
            retryScheduledCount = retried,
            failedCount = failed,
            conflictCount = conflict
        )
    }

    suspend fun retryFailedOperation(operationId: String) {
        val op = syncQueueDao.getById(operationId) ?: return
        val reset = op.copy(
            status = SyncStatus.PENDING_SYNC,
            attemptCount = 0,
            nextAttemptAtMillis = 0L,
            lastErrorMessage = null,
            updatedAtMillis = clockMillis()
        )
        syncQueueDao.upsert(reset)
        updateLocalEntityStatus(reset, SyncStatus.PENDING_SYNC, null)
    }

    suspend fun discardOperation(operationId: String) {
        val op = syncQueueDao.getById(operationId) ?: return
        when (op.entityType) {
            SyncEntityTypes.PARTY -> crmDao.deletePartyById(op.localEntityId)
            SyncEntityTypes.LEAD -> crmDao.deleteLeadById(op.localEntityId)
            SyncEntityTypes.FOLLOWUP_ACTIVITY -> crmDao.deleteActivityById(op.localEntityId)
            SyncEntityTypes.TASK -> crmDao.deleteTaskById(op.localEntityId)
            SyncEntityTypes.PAYMENT_SUBMISSION -> salesDao.deletePaymentById(op.localEntityId)
        }
        syncQueueDao.deleteById(operationId)
    }

    suspend fun resolveConflictKeepServer(operationId: String) {
        val op = syncQueueDao.getById(operationId) ?: return
        val serverSnapshot = op.conflictServerJson
        if (op.entityType == SyncEntityTypes.LEAD_STAGE && !serverSnapshot.isNullOrBlank()) {
            val serverLead = runCatching {
                json.decodeFromString(CrmLeadDto.serializer(), serverSnapshot)
            }.getOrNull()
            if (serverLead != null) {
                crmDao.upsertLead(serverLead.toEntity(SyncStatus.CONFIRMED))
            }
        }
        updateLocalEntityStatus(op, SyncStatus.CONFIRMED, null)
        syncQueueDao.deleteById(operationId)
    }

    suspend fun resolveConflictApplyLocalDraft(operationId: String) {
        val op = syncQueueDao.getById(operationId) ?: return
        val updatedPayload = if (op.entityType == SyncEntityTypes.LEAD_STAGE) {
            val decoded = json.decodeFromString(LeadStageQueuedPayload.serializer(), op.payloadJson)
            json.encodeToString(
                LeadStageQueuedPayload.serializer(),
                decoded.copy(forceOverwrite = true)
            )
        } else {
            op.payloadJson
        }
        syncQueueDao.upsert(
            op.copy(
                payloadJson = updatedPayload,
                baseServerUpdatedAt = null,
                status = SyncStatus.PENDING_SYNC,
                attemptCount = 0,
                nextAttemptAtMillis = 0L,
                lastErrorMessage = null,
                conflictServerJson = null,
                updatedAtMillis = clockMillis()
            )
        )
        updateLocalEntityStatus(op, SyncStatus.PENDING_SYNC, null)
    }

    private suspend fun executeOperation(op: SyncOperationEntity) {
        when (op.entityType) {
            SyncEntityTypes.PARTY -> {
                val req = json.decodeFromString(CreateCrmPartyRequest.serializer(), op.payloadJson)
                val server = api.createParty(op.tenantId, req).data
                crmDao.deletePartyById(op.localEntityId)
                crmDao.upsertParty(server.toEntity(SyncStatus.CONFIRMED))
            }

            SyncEntityTypes.LEAD -> {
                val req = json.decodeFromString(CreateCrmLeadRequest.serializer(), op.payloadJson)
                val server = api.createLead(op.tenantId, req).data
                crmDao.deleteLeadById(op.localEntityId)
                crmDao.upsertLead(server.toEntity(SyncStatus.CONFIRMED))
            }

            SyncEntityTypes.LEAD_STAGE -> {
                val req = json.decodeFromString(LeadStageQueuedPayload.serializer(), op.payloadJson)
                if (!req.forceOverwrite && !op.baseServerUpdatedAt.isNullOrBlank()) {
                    val currentServer = api.listLeads(op.tenantId, op.companyId).data
                        .firstOrNull { it.id == req.leadId }
                    if (currentServer != null &&
                        currentServer.updatedAt.isNotBlank() &&
                        currentServer.updatedAt != op.baseServerUpdatedAt
                    ) {
                        val serverSnapshot = json.encodeToString(CrmLeadDto.serializer(), currentServer)
                        syncQueueDao.upsert(op.copy(conflictServerJson = serverSnapshot))
                        throw ApiHttpException(
                            statusCode = 409,
                            errorCode = "STALE_LEAD_VERSION",
                            message = "Lead was modified on the server (stage: ${currentServer.stage?.name ?: currentServer.status})"
                        )
                    }
                }
                val server = api.moveLeadStage(
                    op.tenantId,
                    req.leadId,
                    MoveLeadStageRequest(stageId = req.stageId, lostNotes = req.lostNotes)
                ).data
                crmDao.upsertLead(server.toEntity(SyncStatus.CONFIRMED))
            }

            SyncEntityTypes.FOLLOWUP_ACTIVITY -> {
                val req = json.decodeFromString(CreateCrmActivityRequest.serializer(), op.payloadJson)
                val server = api.createActivity(op.tenantId, req).data
                crmDao.deleteActivityById(op.localEntityId)
                crmDao.upsertActivity(server.toEntity(op.tenantId, SyncStatus.CONFIRMED))
            }

            SyncEntityTypes.TASK -> {
                val req = json.decodeFromString(CreateCrmTaskRequest.serializer(), op.payloadJson)
                val server = api.createTask(op.tenantId, req).data
                crmDao.deleteTaskById(op.localEntityId)
                crmDao.upsertTask(server.toEntity(op.tenantId, SyncStatus.CONFIRMED))
            }

            SyncEntityTypes.TASK_COMPLETE -> {
                val payload = json.decodeFromString(TaskCompleteQueuedPayload.serializer(), op.payloadJson)
                val server = api.completeTask(op.tenantId, payload.taskId).data
                crmDao.upsertTask(server.toEntity(op.tenantId, SyncStatus.CONFIRMED))
            }

            SyncEntityTypes.PAYMENT_SUBMISSION -> {
                // Uses deterministic op.idempotencyKey so transient retries NEVER duplicate financial postings
                val req = json.decodeFromString(RecordSalesPaymentRequest.serializer(), op.payloadJson)
                    .copy(idempotencyKey = op.idempotencyKey)
                val server = api.recordSalesPayment(op.tenantId, req).data
                val existingLocal = salesDao.getPaymentById(op.localEntityId)
                salesDao.deletePaymentById(op.localEntityId)
                salesDao.upsertPayment(
                    server.toEntity(
                        tenantId = op.tenantId,
                        branchId = op.branchId,
                        fallbackCustomerName = existingLocal?.customerName ?: server.customer?.name ?: "Customer",
                        idempotencyKey = op.idempotencyKey,
                        syncStatus = SyncStatus.CONFIRMED
                    )
                )
            }

            SyncEntityTypes.APPROVAL_DECISION -> {
                val req = json.decodeFromString(ApprovalDecisionQueuedPayload.serializer(), op.payloadJson)
                when (req.approvalKind) {
                    "WORKFLOW" -> {
                        val updated = if (req.decision == "APPROVE") {
                            api.approveWorkflowStep(op.tenantId, req.targetId, DecideWorkflowApprovalRequest(req.comment)).data
                        } else {
                            api.rejectWorkflowStep(op.tenantId, req.targetId, DecideWorkflowApprovalRequest(req.comment)).data
                        }
                        notificationsDao.upsertApproval(updated.toEntity(op.tenantId, SyncStatus.CONFIRMED))
                    }
                    "AI_PROPOSAL" -> {
                        val updated = api.decideAiProposal(
                            op.tenantId,
                            req.targetId,
                            DecideAiProposalRequest(
                                decision = req.decision,
                                comment = req.comment,
                                executeImmediately = false
                            )
                        ).data
                        notificationsDao.upsertApproval(updated.toEntity(op.tenantId, SyncStatus.CONFIRMED))
                    }
                    "SALES_QUOTATION" -> {
                        val updated = if (req.decision == "APPROVE") {
                            api.approveQuotation(op.tenantId, req.targetId).data
                        } else {
                            api.rejectQuotation(op.tenantId, req.targetId).data
                        }
                        notificationsDao.upsertApproval(updated.toEntity(op.tenantId, SyncStatus.CONFIRMED))
                    }
                }
            }
        }
    }

    private suspend fun updateLocalEntityStatus(
        op: SyncOperationEntity,
        status: SyncStatus,
        error: String?
    ) {
        when (op.entityType) {
            SyncEntityTypes.PARTY -> crmDao.getPartyById(op.localEntityId)?.let {
                crmDao.upsertParty(it.copy(syncStatus = status, syncError = error))
            }
            SyncEntityTypes.LEAD, SyncEntityTypes.LEAD_STAGE -> crmDao.getLeadById(op.localEntityId)?.let {
                crmDao.upsertLead(it.copy(syncStatus = status, syncError = error))
            }
            SyncEntityTypes.TASK, SyncEntityTypes.TASK_COMPLETE -> crmDao.getTaskById(op.localEntityId)?.let {
                crmDao.upsertTask(it.copy(syncStatus = status, syncError = error))
            }
            SyncEntityTypes.PAYMENT_SUBMISSION -> salesDao.getPaymentById(op.localEntityId)?.let {
                salesDao.upsertPayment(it.copy(syncStatus = status, syncError = error))
            }
            SyncEntityTypes.APPROVAL_DECISION -> notificationsDao.getApprovalById(op.localEntityId)?.let {
                notificationsDao.upsertApproval(it.copy(syncStatus = status, syncError = error))
            }
        }
    }
}

// ==================== DTO -> ROOM ENTITY MAPPERS ====================

fun CrmPartyDto.toEntity(syncStatus: SyncStatus = SyncStatus.CONFIRMED) = CrmPartyEntity(
    id = id,
    tenantId = tenantId,
    companyId = companyId,
    branchId = branchId,
    code = code,
    partyType = partyType,
    name = name,
    email = email,
    phone = phone,
    industry = industry,
    currency = currency,
    updatedAt = updatedAt,
    syncStatus = syncStatus
)

fun CrmLeadDto.toEntity(syncStatus: SyncStatus = SyncStatus.CONFIRMED) = CrmLeadEntity(
    id = id,
    tenantId = tenantId,
    companyId = companyId,
    branchId = branchId,
    code = code,
    title = title,
    fullName = fullName,
    companyName = companyName,
    email = email,
    phone = phone,
    status = status,
    pipelineId = pipelineId,
    stageId = stageId,
    stageName = stage?.name ?: status,
    expectedValue = expectedValue,
    currency = currency,
    updatedAt = updatedAt,
    syncStatus = syncStatus
)

fun CrmActivityDto.toEntity(tenantId: String, syncStatus: SyncStatus = SyncStatus.CONFIRMED) =
    CrmActivityEntity(
        id = id,
        tenantId = tenantId,
        companyId = companyId,
        branchId = branchId,
        leadId = leadId,
        partyId = partyId,
        activityType = activityType,
        subject = subject,
        body = body,
        callOutcome = callOutcome,
        durationMinutes = durationMinutes,
        createdAt = createdAt,
        syncStatus = syncStatus
    )

fun CrmTaskDto.toEntity(tenantId: String, syncStatus: SyncStatus = SyncStatus.CONFIRMED) =
    CrmTaskEntity(
        id = id,
        tenantId = tenantId,
        companyId = companyId,
        branchId = branchId,
        leadId = leadId,
        partyId = partyId,
        title = title,
        description = description,
        taskType = taskType,
        priority = priority,
        status = status,
        dueAt = dueAt,
        updatedAt = updatedAt,
        syncStatus = syncStatus
    )

fun SalesPaymentDto.toEntity(
    tenantId: String,
    branchId: String?,
    fallbackCustomerName: String,
    idempotencyKey: String?,
    syncStatus: SyncStatus = SyncStatus.CONFIRMED
) = SalesPaymentEntity(
    id = id,
    tenantId = tenantId,
    companyId = companyId,
    branchId = branchId,
    customerId = customerId,
    customerName = customer?.name ?: fallbackCustomerName,
    paymentNumber = paymentNumber,
    paymentMethod = paymentMethod,
    currency = currency,
    amount = amount,
    status = status,
    referenceNumber = referenceNumber,
    paymentDate = paymentDate,
    idempotencyKey = idempotencyKey,
    syncStatus = syncStatus
)

fun WorkflowApprovalDto.toEntity(tenantId: String, syncStatus: SyncStatus = SyncStatus.CONFIRMED) =
    ApprovalItemEntity(
        id = id,
        tenantId = tenantId,
        companyId = companyId ?: "",
        approvalKind = "WORKFLOW",
        referenceNumber = stepKey,
        title = title.ifBlank { "Workflow Approval ($stepKey)" },
        subtitle = summary.ifBlank { "Required permission: $requiredPermission" },
        requiredPermission = requiredPermission,
        status = status,
        createdAt = requestedAt,
        syncStatus = syncStatus
    )

fun AiProposalDto.toEntity(tenantId: String, syncStatus: SyncStatus = SyncStatus.CONFIRMED) =
    ApprovalItemEntity(
        id = id,
        tenantId = tenantId,
        companyId = companyId,
        approvalKind = "AI_PROPOSAL",
        referenceNumber = proposalNumber,
        title = title,
        subtitle = "$actionType · $rationale",
        requiredPermission = requiredPermission,
        status = status,
        createdAt = createdAt,
        syncStatus = syncStatus
    )

fun SalesQuotationDto.toEntity(tenantId: String, syncStatus: SyncStatus = SyncStatus.CONFIRMED) =
    ApprovalItemEntity(
        id = id,
        tenantId = tenantId,
        companyId = companyId,
        approvalKind = "SALES_QUOTATION",
        referenceNumber = quotationNumber,
        title = "Quotation $quotationNumber (${customer?.name ?: "Customer"})",
        subtitle = "Total: ${"%.2f".format(totalAmount)}",
        requiredPermission = "sales:quote:approve",
        status = status,
        createdAt = createdAt,
        syncStatus = syncStatus
    )
