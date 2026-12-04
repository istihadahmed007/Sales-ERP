package com.salesflow.erp.ui.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.salesflow.erp.core.database.*
import com.salesflow.erp.core.model.DeviceSessionDto
import com.salesflow.erp.core.model.MeResponseDto
import com.salesflow.erp.core.model.TenantAccessScopeDto
import com.salesflow.erp.core.storage.SessionStore
import com.salesflow.erp.data.repository.ApprovalsAndAiRepository
import com.salesflow.erp.data.repository.AuthAndWorkspaceRepository
import com.salesflow.erp.data.repository.MutationDispatchResult
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch

data class GovernanceAndProfileUiState(
    val notifications: List<NotificationItemEntity> = emptyList(),
    val approvals: List<ApprovalItemEntity> = emptyList(),
    val aiMessages: List<AiChatMessageEntity> = emptyList(),
    val syncQueue: List<SyncOperationEntity> = emptyList(),
    val me: MeResponseDto? = null,
    val sessions: List<DeviceSessionDto> = emptyList(),
    val busy: Boolean = false,
    val aiThinking: Boolean = false,
    val feedback: MutationDispatchResult? = null,
    val errorMessage: String? = null
)

@OptIn(ExperimentalCoroutinesApi::class)
class ApprovalsAiAndProfileViewModel(
    private val sessionStore: SessionStore,
    private val approvalsRepo: ApprovalsAndAiRepository,
    private val authRepo: AuthAndWorkspaceRepository
) : ViewModel() {

    private val me = MutableStateFlow<MeResponseDto?>(null)
    private val sessions = MutableStateFlow<List<DeviceSessionDto>>(emptyList())
    private val busy = MutableStateFlow(false)
    private val aiThinking = MutableStateFlow(false)
    private val feedback = MutableStateFlow<MutationDispatchResult?>(null)
    private val errorMessage = MutableStateFlow<String?>(null)

    private val streamsFlow = sessionStore.sessionFlow.flatMapLatest { sess ->
        val tId = sess.activeTenantId
        if (!sess.isAuthenticated || tId.isNullOrBlank()) {
            flowOf(Quad())
        } else {
            combine(
                approvalsRepo.observeNotifications(tId),
                approvalsRepo.observeApprovals(tId, sess.activeCompanyId),
                approvalsRepo.observeAiMessages(tId),
                approvalsRepo.observeSyncQueue(tId)
            ) { notifs, approvals, ai, queue ->
                Quad(notifs, approvals, ai, queue)
            }
        }
    }

    val uiState: StateFlow<GovernanceAndProfileUiState> = combine(
        streamsFlow,
        me,
        sessions,
        busy,
        aiThinking,
        feedback,
        errorMessage
    ) { arr ->
        val q = arr[0] as Quad
        val meData = arr[1] as MeResponseDto?
        @Suppress("UNCHECKED_CAST")
        val sessList = arr[2] as List<DeviceSessionDto>
        val isBusy = arr[3] as Boolean
        val thinking = arr[4] as Boolean
        val fb = arr[5] as MutationDispatchResult?
        val err = arr[6] as String?

        GovernanceAndProfileUiState(
            notifications = q.notifs,
            approvals = q.approvals,
            aiMessages = q.aiMessages,
            syncQueue = q.queue,
            me = meData,
            sessions = sessList,
            busy = isBusy,
            aiThinking = thinking,
            feedback = fb,
            errorMessage = err
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), GovernanceAndProfileUiState())

    fun refreshApprovals() {
        viewModelScope.launch {
            val sess = sessionStore.current()
            val tenantId = sess.activeTenantId ?: return@launch
            busy.value = true
            errorMessage.value = null
            approvalsRepo.refreshAll(tenantId, sess.activeCompanyId).onFailure {
                errorMessage.value = it.message
            }
            busy.value = false
        }
    }

    fun markNotificationRead(item: NotificationItemEntity) {
        viewModelScope.launch {
            val tenantId = sessionStore.current().activeTenantId ?: return@launch
            approvalsRepo.markNotificationRead(tenantId, item.id)
        }
    }

    fun decideApproval(
        approval: ApprovalItemEntity,
        decision: String,
        comment: String?,
        accessScope: TenantAccessScopeDto?
    ) {
        viewModelScope.launch {
            busy.value = true
            feedback.value = approvalsRepo.decideApproval(approval, decision, comment, accessScope)
            busy.value = false
        }
    }

    fun askAi(question: String, provider: String = "LOCAL_DETERMINISTIC") {
        if (question.isBlank()) return
        viewModelScope.launch {
            val sess = sessionStore.current()
            val tenantId = sess.activeTenantId ?: return@launch
            aiThinking.value = true
            errorMessage.value = null
            approvalsRepo.askAiAssistant(
                tenantId = tenantId,
                companyId = sess.activeCompanyId,
                branchId = sess.activeBranchId,
                question = question,
                provider = provider
            ).onFailure {
                errorMessage.value = it.message
            }
            aiThinking.value = false
        }
    }

    fun flushQueueNow() {
        viewModelScope.launch {
            busy.value = true
            approvalsRepo.flushQueueNow()
            busy.value = false
        }
    }

    fun retryQueueOperation(operationId: String) {
        viewModelScope.launch {
            approvalsRepo.retryOperation(operationId)
            approvalsRepo.flushQueueNow()
        }
    }

    fun discardQueueOperation(operationId: String) {
        viewModelScope.launch { approvalsRepo.discardOperation(operationId) }
    }

    fun resolveConflictKeepServer(operationId: String) {
        viewModelScope.launch { approvalsRepo.resolveConflictKeepServer(operationId) }
    }

    fun resolveConflictApplyDraft(operationId: String) {
        viewModelScope.launch {
            approvalsRepo.resolveConflictApplyDraft(operationId)
            approvalsRepo.flushQueueNow()
        }
    }

    fun pruneConfirmed() {
        viewModelScope.launch { approvalsRepo.pruneConfirmedQueue() }
    }

    fun loadProfileAndSessions() {
        viewModelScope.launch {
            busy.value = true
            authRepo.getProfileAndSessions().fold(
                onSuccess = { (profileMe, sessionList) ->
                    me.value = profileMe
                    sessions.value = sessionList
                },
                onFailure = { errorMessage.value = it.message }
            )
            busy.value = false
        }
    }

    fun updateProfile(displayName: String, phone: String?, timezone: String?) {
        viewModelScope.launch {
            busy.value = true
            authRepo.updateProfile(displayName, phone, timezone).fold(
                onSuccess = { loadProfileAndSessions() },
                onFailure = { errorMessage.value = it.message }
            )
            busy.value = false
        }
    }

    fun revokeSession(sessionId: String) {
        viewModelScope.launch {
            busy.value = true
            authRepo.revokeSession(sessionId).fold(
                onSuccess = { loadProfileAndSessions() },
                onFailure = { errorMessage.value = it.message }
            )
            busy.value = false
        }
    }

    fun clearNotices() {
        feedback.value = null
        errorMessage.value = null
    }

    private data class Quad(
        val notifs: List<NotificationItemEntity> = emptyList(),
        val approvals: List<ApprovalItemEntity> = emptyList(),
        val aiMessages: List<AiChatMessageEntity> = emptyList(),
        val queue: List<SyncOperationEntity> = emptyList()
    )

    class Factory(
        private val sessionStore: SessionStore,
        private val approvalsRepo: ApprovalsAndAiRepository,
        private val authRepo: AuthAndWorkspaceRepository
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T =
            ApprovalsAiAndProfileViewModel(sessionStore, approvalsRepo, authRepo) as T
    }
}
