package com.salesflow.erp.data.repository

import com.salesflow.erp.core.database.*
import com.salesflow.erp.core.model.*
import com.salesflow.erp.core.network.NetworkClientFactory
import com.salesflow.erp.core.network.SalesFlowRetrofitApi
import com.salesflow.erp.core.sync.*
import kotlinx.coroutines.flow.Flow
import java.time.Instant
import java.util.UUID

data class MutationDispatchResult(
    val confirmedByServer: Boolean,
    val syncStatus: SyncStatus,
    val message: String
)

class CrmRepository(
    private val api: SalesFlowRetrofitApi,
    private val crmDao: CrmDao,
    private val syncQueueDao: SyncQueueDao,
    private val syncEngine: SyncEngine,
    private val syncScheduler: SyncScheduler,
    private val connectivity: ConnectivityStateProvider
) {
    private val json = NetworkClientFactory.json

    fun observeParties(tenantId: String, companyId: String?): Flow<List<CrmPartyEntity>> =
        crmDao.observeParties(tenantId, companyId)

    fun observeLeads(tenantId: String, companyId: String?): Flow<List<CrmLeadEntity>> =
        crmDao.observeLeads(tenantId, companyId)

    fun observeActivities(tenantId: String, companyId: String?): Flow<List<CrmActivityEntity>> =
        crmDao.observeActivities(tenantId, companyId)

    fun observeTasks(tenantId: String, companyId: String?): Flow<List<CrmTaskEntity>> =
        crmDao.observeTasks(tenantId, companyId)

    suspend fun refreshCrmAll(tenantId: String, companyId: String?): Result<List<CrmPipelineDto>> =
        runCatching {
            val parties = api.listParties(tenantId, companyId).data
            crmDao.replaceConfirmedParties(tenantId, companyId, parties.map { it.toEntity(SyncStatus.CONFIRMED) })

            val leads = api.listLeads(tenantId, companyId).data
            crmDao.replaceConfirmedLeads(tenantId, companyId, leads.map { it.toEntity(SyncStatus.CONFIRMED) })

            val activities = api.listActivities(tenantId, companyId).data
            crmDao.replaceConfirmedActivities(
                tenantId,
                companyId,
                activities.map { it.toEntity(tenantId, SyncStatus.CONFIRMED) }
            )

            val tasks = api.listTasks(tenantId, companyId).data
            crmDao.replaceConfirmedTasks(
                tenantId,
                companyId,
                tasks.map { it.toEntity(tenantId, SyncStatus.CONFIRMED) }
            )

            api.listPipelines(tenantId, companyId).data
        }.recoverCatching { throw NetworkClientFactory.parseException(it) }

    suspend fun createCustomerOrSupplierDraft(
        tenantId: String,
        companyId: String,
        branchId: String?,
        partyType: String,
        name: String,
        email: String?,
        phone: String?,
        currency: String
    ): MutationDispatchResult {
        val nowMillis = System.currentTimeMillis()
        val localId = "local-party-${UUID.randomUUID()}"
        val idempotencyKey = UUID.randomUUID().toString()
        val initialStatus = if (connectivity.isCurrentlyOnline()) SyncStatus.PENDING_SYNC else SyncStatus.OFFLINE

        val request = CreateCrmPartyRequest(
            companyId = companyId,
            branchId = branchId,
            partyType = partyType,
            name = name.trim(),
            email = email?.trim()?.takeIf { it.isNotBlank() },
            phone = phone?.trim()?.takeIf { it.isNotBlank() },
            currency = currency
        )

        crmDao.upsertParty(
            CrmPartyEntity(
                id = localId,
                tenantId = tenantId,
                companyId = companyId,
                branchId = branchId,
                code = "DRAFT",
                partyType = partyType,
                name = request.name,
                email = request.email,
                phone = request.phone,
                industry = null,
                currency = currency,
                updatedAt = Instant.ofEpochMilli(nowMillis).toString(),
                syncStatus = initialStatus
            )
        )

        val opId = enqueueOperation(
            tenantId = tenantId,
            companyId = companyId,
            branchId = branchId,
            entityType = SyncEntityTypes.PARTY,
            localEntityId = localId,
            operationType = "CREATE",
            idempotencyKey = idempotencyKey,
            payloadJson = json.encodeToString(CreateCrmPartyRequest.serializer(), request),
            baseServerUpdatedAt = null,
            nowMillis = nowMillis
        )
        return flushOrSchedule(opId, "Customer/Supplier saved as local draft; awaiting server confirmation.")
    }

    suspend fun createLeadDraft(
        tenantId: String,
        companyId: String,
        branchId: String?,
        title: String,
        fullName: String,
        companyName: String?,
        email: String?,
        phone: String?,
        expectedValue: Double,
        currency: String
    ): MutationDispatchResult {
        val nowMillis = System.currentTimeMillis()
        val localId = "local-lead-${UUID.randomUUID()}"
        val idempotencyKey = UUID.randomUUID().toString()
        val initialStatus = if (connectivity.isCurrentlyOnline()) SyncStatus.PENDING_SYNC else SyncStatus.OFFLINE

        val request = CreateCrmLeadRequest(
            companyId = companyId,
            branchId = branchId,
            title = title.trim(),
            fullName = fullName.trim(),
            companyName = companyName?.trim()?.takeIf { it.isNotBlank() },
            email = email?.trim()?.takeIf { it.isNotBlank() },
            phone = phone?.trim()?.takeIf { it.isNotBlank() },
            expectedValue = expectedValue
        )

        crmDao.upsertLead(
            CrmLeadEntity(
                id = localId,
                tenantId = tenantId,
                companyId = companyId,
                branchId = branchId,
                code = "DRAFT",
                title = request.title,
                fullName = request.fullName,
                companyName = request.companyName,
                email = request.email,
                phone = request.phone,
                status = "NEW",
                pipelineId = "",
                stageId = "",
                stageName = "Draft Stage",
                expectedValue = expectedValue,
                currency = currency,
                updatedAt = Instant.ofEpochMilli(nowMillis).toString(),
                syncStatus = initialStatus
            )
        )

        val opId = enqueueOperation(
            tenantId = tenantId,
            companyId = companyId,
            branchId = branchId,
            entityType = SyncEntityTypes.LEAD,
            localEntityId = localId,
            operationType = "CREATE",
            idempotencyKey = idempotencyKey,
            payloadJson = json.encodeToString(CreateCrmLeadRequest.serializer(), request),
            baseServerUpdatedAt = null,
            nowMillis = nowMillis
        )
        return flushOrSchedule(opId, "Lead staged offline; queued for server duplicate check & creation.")
    }

    suspend fun moveLeadStage(
        lead: CrmLeadEntity,
        targetStageId: String,
        targetStageName: String
    ): MutationDispatchResult {
        val nowMillis = System.currentTimeMillis()
        crmDao.upsertLead(
            lead.copy(
                stageId = targetStageId,
                stageName = targetStageName,
                syncStatus = if (connectivity.isCurrentlyOnline()) SyncStatus.PENDING_SYNC else SyncStatus.OFFLINE
            )
        )

        val payload = LeadStageQueuedPayload(
            leadId = lead.id,
            stageId = targetStageId,
            stageName = targetStageName
        )
        val opId = enqueueOperation(
            tenantId = lead.tenantId,
            companyId = lead.companyId,
            branchId = lead.branchId,
            entityType = SyncEntityTypes.LEAD_STAGE,
            localEntityId = lead.id,
            operationType = "TRANSITION",
            idempotencyKey = UUID.randomUUID().toString(),
            payloadJson = json.encodeToString(LeadStageQueuedPayload.serializer(), payload),
            baseServerUpdatedAt = lead.updatedAt,
            nowMillis = nowMillis
        )
        return flushOrSchedule(opId, "Stage transition queued offline with optimistic conflict check.")
    }

    suspend fun logFollowUpActivity(
        tenantId: String,
        companyId: String,
        branchId: String?,
        leadId: String?,
        partyId: String?,
        activityType: String,
        subject: String,
        body: String?,
        callOutcome: String?,
        durationMinutes: Int?
    ): MutationDispatchResult {
        val nowMillis = System.currentTimeMillis()
        val localId = "local-act-${UUID.randomUUID()}"
        val request = CreateCrmActivityRequest(
            companyId = companyId,
            branchId = branchId,
            leadId = leadId,
            partyId = partyId,
            activityType = activityType,
            subject = subject.trim(),
            body = body?.trim()?.takeIf { it.isNotBlank() },
            callOutcome = callOutcome,
            durationMinutes = durationMinutes
        )

        crmDao.upsertActivity(
            CrmActivityEntity(
                id = localId,
                tenantId = tenantId,
                companyId = companyId,
                branchId = branchId,
                leadId = leadId,
                partyId = partyId,
                activityType = activityType,
                subject = request.subject,
                body = request.body,
                callOutcome = callOutcome,
                durationMinutes = durationMinutes,
                createdAt = Instant.ofEpochMilli(nowMillis).toString(),
                syncStatus = if (connectivity.isCurrentlyOnline()) SyncStatus.PENDING_SYNC else SyncStatus.OFFLINE
            )
        )

        val opId = enqueueOperation(
            tenantId = tenantId,
            companyId = companyId,
            branchId = branchId,
            entityType = SyncEntityTypes.FOLLOWUP_ACTIVITY,
            localEntityId = localId,
            operationType = "CREATE",
            idempotencyKey = UUID.randomUUID().toString(),
            payloadJson = json.encodeToString(CreateCrmActivityRequest.serializer(), request),
            baseServerUpdatedAt = null,
            nowMillis = nowMillis
        )
        return flushOrSchedule(opId, "Sales follow-up saved locally; pending server confirmation.")
    }

    suspend fun createTaskDraft(
        tenantId: String,
        companyId: String,
        branchId: String?,
        title: String,
        description: String?,
        taskType: String,
        priority: String,
        dueAtIso: String,
        leadId: String? = null,
        partyId: String? = null
    ): MutationDispatchResult {
        val nowMillis = System.currentTimeMillis()
        val localId = "local-task-${UUID.randomUUID()}"
        val request = CreateCrmTaskRequest(
            companyId = companyId,
            branchId = branchId,
            leadId = leadId,
            partyId = partyId,
            title = title.trim(),
            description = description?.trim()?.takeIf { it.isNotBlank() },
            taskType = taskType,
            priority = priority,
            dueAt = dueAtIso
        )

        crmDao.upsertTask(
            CrmTaskEntity(
                id = localId,
                tenantId = tenantId,
                companyId = companyId,
                branchId = branchId,
                leadId = leadId,
                partyId = partyId,
                title = request.title,
                description = request.description,
                taskType = taskType,
                priority = priority,
                status = "PENDING",
                dueAt = dueAtIso,
                updatedAt = Instant.ofEpochMilli(nowMillis).toString(),
                syncStatus = if (connectivity.isCurrentlyOnline()) SyncStatus.PENDING_SYNC else SyncStatus.OFFLINE
            )
        )

        val opId = enqueueOperation(
            tenantId = tenantId,
            companyId = companyId,
            branchId = branchId,
            entityType = SyncEntityTypes.TASK,
            localEntityId = localId,
            operationType = "CREATE",
            idempotencyKey = UUID.randomUUID().toString(),
            payloadJson = json.encodeToString(CreateCrmTaskRequest.serializer(), request),
            baseServerUpdatedAt = null,
            nowMillis = nowMillis
        )
        return flushOrSchedule(opId, "Task saved locally; awaiting server confirmation.")
    }

    suspend fun completeTask(task: CrmTaskEntity): MutationDispatchResult {
        val nowMillis = System.currentTimeMillis()
        crmDao.upsertTask(
            task.copy(
                status = "COMPLETED",
                syncStatus = if (connectivity.isCurrentlyOnline()) SyncStatus.PENDING_SYNC else SyncStatus.OFFLINE
            )
        )
        val opId = enqueueOperation(
            tenantId = task.tenantId,
            companyId = task.companyId,
            branchId = task.branchId,
            entityType = SyncEntityTypes.TASK_COMPLETE,
            localEntityId = task.id,
            operationType = "TRANSITION",
            idempotencyKey = UUID.randomUUID().toString(),
            payloadJson = json.encodeToString(
                TaskCompleteQueuedPayload.serializer(),
                TaskCompleteQueuedPayload(task.id)
            ),
            baseServerUpdatedAt = task.updatedAt,
            nowMillis = nowMillis
        )
        return flushOrSchedule(opId, "Task completion queued for server sync.")
    }

    private suspend fun enqueueOperation(
        tenantId: String,
        companyId: String,
        branchId: String?,
        entityType: String,
        localEntityId: String,
        operationType: String,
        idempotencyKey: String,
        payloadJson: String,
        baseServerUpdatedAt: String?,
        nowMillis: Long
    ): String {
        val opId = UUID.randomUUID().toString()
        syncQueueDao.upsert(
            SyncOperationEntity(
                id = opId,
                tenantId = tenantId,
                companyId = companyId,
                branchId = branchId,
                entityType = entityType,
                localEntityId = localEntityId,
                operationType = operationType,
                idempotencyKey = idempotencyKey,
                payloadJson = payloadJson,
                baseServerUpdatedAt = baseServerUpdatedAt,
                status = SyncStatus.PENDING_SYNC,
                createdAtMillis = nowMillis,
                updatedAtMillis = nowMillis
            )
        )
        return opId
    }

    private suspend fun flushOrSchedule(
        opId: String,
        offlineMessage: String
    ): MutationDispatchResult {
        syncScheduler.scheduleImmediateSync()
        if (!connectivity.isCurrentlyOnline()) {
            return MutationDispatchResult(
                confirmedByServer = false,
                syncStatus = SyncStatus.OFFLINE,
                message = offlineMessage
            )
        }
        syncEngine.processPendingQueue()
        val after = syncQueueDao.getById(opId)
        val status = after?.status ?: SyncStatus.PENDING_SYNC
        return MutationDispatchResult(
            confirmedByServer = status == SyncStatus.CONFIRMED,
            syncStatus = status,
            message = when (status) {
                SyncStatus.CONFIRMED -> "Confirmed by SalesFlow ERP server."
                SyncStatus.FAILED -> after?.lastErrorMessage ?: "Sync failed — inspect queue."
                SyncStatus.CONFLICT -> after?.lastErrorMessage ?: "Conflict detected — resolve in Sync Queue."
                else -> offlineMessage
            }
        )
    }
}
