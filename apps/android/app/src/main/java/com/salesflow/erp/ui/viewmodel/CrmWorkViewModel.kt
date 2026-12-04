package com.salesflow.erp.ui.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.salesflow.erp.core.database.*
import com.salesflow.erp.core.model.CrmPipelineDto
import com.salesflow.erp.core.storage.SessionStore
import com.salesflow.erp.data.repository.CrmRepository
import com.salesflow.erp.data.repository.MutationDispatchResult
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch

data class CrmWorkUiState(
    val parties: List<CrmPartyEntity> = emptyList(),
    val leads: List<CrmLeadEntity> = emptyList(),
    val activities: List<CrmActivityEntity> = emptyList(),
    val tasks: List<CrmTaskEntity> = emptyList(),
    val pipelines: List<CrmPipelineDto> = emptyList(),
    val busy: Boolean = false,
    val feedback: MutationDispatchResult? = null,
    val errorMessage: String? = null
)

@OptIn(ExperimentalCoroutinesApi::class)
class CrmWorkViewModel(
    private val sessionStore: SessionStore,
    private val crmRepo: CrmRepository
) : ViewModel() {

    private val pipelines = MutableStateFlow<List<CrmPipelineDto>>(emptyList())
    private val busy = MutableStateFlow(false)
    private val feedback = MutableStateFlow<MutationDispatchResult?>(null)
    private val errorMessage = MutableStateFlow<String?>(null)

    private val crmRecordsFlow = sessionStore.sessionFlow.flatMapLatest { sess ->
        val tId = sess.activeTenantId
        if (!sess.isAuthenticated || tId.isNullOrBlank()) {
            flowOf(CrmRecordsBundle())
        } else {
            combine(
                crmRepo.observeParties(tId, sess.activeCompanyId),
                crmRepo.observeLeads(tId, sess.activeCompanyId),
                crmRepo.observeActivities(tId, sess.activeCompanyId),
                crmRepo.observeTasks(tId, sess.activeCompanyId)
            ) { parties, leads, activities, tasks ->
                CrmRecordsBundle(parties, leads, activities, tasks)
            }
        }
    }

    val uiState: StateFlow<CrmWorkUiState> = combine(
        crmRecordsFlow,
        pipelines,
        busy,
        feedback,
        errorMessage
    ) { bundle, pipes, isBusy, msg, err ->
        CrmWorkUiState(
            parties = bundle.parties,
            leads = bundle.leads,
            activities = bundle.activities,
            tasks = bundle.tasks,
            pipelines = pipes,
            busy = isBusy,
            feedback = msg,
            errorMessage = err
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), CrmWorkUiState())

    fun refresh() {
        viewModelScope.launch {
            val sess = sessionStore.current()
            val tenantId = sess.activeTenantId ?: return@launch
            busy.value = true
            errorMessage.value = null
            crmRepo.refreshCrmAll(tenantId, sess.activeCompanyId).fold(
                onSuccess = { pipelines.value = it },
                onFailure = { errorMessage.value = it.message }
            )
            busy.value = false
        }
    }

    fun createParty(partyType: String, name: String, email: String?, phone: String?) {
        viewModelScope.launch {
            val sess = sessionStore.current()
            val tenantId = sess.activeTenantId ?: return@launch
            val companyId = sess.activeCompanyId ?: run {
                errorMessage.value = "Select a company first."
                return@launch
            }
            busy.value = true
            feedback.value = crmRepo.createCustomerOrSupplierDraft(
                tenantId = tenantId,
                companyId = companyId,
                branchId = sess.activeBranchId,
                partyType = partyType,
                name = name,
                email = email,
                phone = phone,
                currency = sess.activeCompanyCurrency
            )
            busy.value = false
        }
    }

    fun createLead(
        title: String,
        fullName: String,
        companyName: String?,
        email: String?,
        phone: String?,
        expectedValue: Double
    ) {
        viewModelScope.launch {
            val sess = sessionStore.current()
            val tenantId = sess.activeTenantId ?: return@launch
            val companyId = sess.activeCompanyId ?: run {
                errorMessage.value = "Select a company first."
                return@launch
            }
            busy.value = true
            feedback.value = crmRepo.createLeadDraft(
                tenantId = tenantId,
                companyId = companyId,
                branchId = sess.activeBranchId,
                title = title,
                fullName = fullName,
                companyName = companyName,
                email = email,
                phone = phone,
                expectedValue = expectedValue,
                currency = sess.activeCompanyCurrency
            )
            busy.value = false
        }
    }

    fun moveLeadStage(lead: CrmLeadEntity, stageId: String, stageName: String) {
        viewModelScope.launch {
            busy.value = true
            feedback.value = crmRepo.moveLeadStage(lead, stageId, stageName)
            busy.value = false
        }
    }

    fun logFollowUp(
        activityType: String,
        subject: String,
        body: String?,
        callOutcome: String?,
        durationMinutes: Int?,
        leadId: String? = null,
        partyId: String? = null
    ) {
        viewModelScope.launch {
            val sess = sessionStore.current()
            val tenantId = sess.activeTenantId ?: return@launch
            val companyId = sess.activeCompanyId ?: return@launch
            busy.value = true
            feedback.value = crmRepo.logFollowUpActivity(
                tenantId = tenantId,
                companyId = companyId,
                branchId = sess.activeBranchId,
                leadId = leadId,
                partyId = partyId,
                activityType = activityType,
                subject = subject,
                body = body,
                callOutcome = callOutcome,
                durationMinutes = durationMinutes
            )
            busy.value = false
        }
    }

    fun createTask(
        title: String,
        description: String?,
        taskType: String,
        priority: String,
        dueAtIso: String
    ) {
        viewModelScope.launch {
            val sess = sessionStore.current()
            val tenantId = sess.activeTenantId ?: return@launch
            val companyId = sess.activeCompanyId ?: return@launch
            busy.value = true
            feedback.value = crmRepo.createTaskDraft(
                tenantId = tenantId,
                companyId = companyId,
                branchId = sess.activeBranchId,
                title = title,
                description = description,
                taskType = taskType,
                priority = priority,
                dueAtIso = dueAtIso
            )
            busy.value = false
        }
    }

    fun completeTask(task: CrmTaskEntity) {
        viewModelScope.launch {
            busy.value = true
            feedback.value = crmRepo.completeTask(task)
            busy.value = false
        }
    }

    fun clearFeedback() {
        feedback.value = null
        errorMessage.value = null
    }

    private data class CrmRecordsBundle(
        val parties: List<CrmPartyEntity> = emptyList(),
        val leads: List<CrmLeadEntity> = emptyList(),
        val activities: List<CrmActivityEntity> = emptyList(),
        val tasks: List<CrmTaskEntity> = emptyList()
    )

    class Factory(
        private val sessionStore: SessionStore,
        private val crmRepo: CrmRepository
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T =
            CrmWorkViewModel(sessionStore, crmRepo) as T
    }
}
