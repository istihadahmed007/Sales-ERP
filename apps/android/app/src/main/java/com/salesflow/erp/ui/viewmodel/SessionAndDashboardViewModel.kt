package com.salesflow.erp.ui.viewmodel

import android.os.Build
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.salesflow.erp.core.database.WorkspaceBranchEntity
import com.salesflow.erp.core.database.WorkspaceCompanyEntity
import com.salesflow.erp.core.database.WorkspaceTenantEntity
import com.salesflow.erp.core.model.CrmDashboardDto
import com.salesflow.erp.core.model.SalesSummaryReportDto
import com.salesflow.erp.core.model.TenantAccessScopeDto
import com.salesflow.erp.core.storage.SessionState
import com.salesflow.erp.core.sync.ConnectivityStateProvider
import com.salesflow.erp.data.repository.ApprovalsAndAiRepository
import com.salesflow.erp.data.repository.AuthAndWorkspaceRepository
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch

data class MainShellUiState(
    val session: SessionState = SessionState(),
    val isOnline: Boolean = true,
    val activeQueueCount: Int = 0,
    val tenants: List<WorkspaceTenantEntity> = emptyList(),
    val companies: List<WorkspaceCompanyEntity> = emptyList(),
    val branches: List<WorkspaceBranchEntity> = emptyList(),
    val accessScope: TenantAccessScopeDto? = null,
    val crmDashboard: CrmDashboardDto? = null,
    val salesSummary: SalesSummaryReportDto? = null,
    val loginBusy: Boolean = false,
    val refreshing: Boolean = false,
    val errorMessage: String? = null,
    val statusBanner: String? = null
)

@OptIn(ExperimentalCoroutinesApi::class)
class SessionAndDashboardViewModel(
    private val authRepo: AuthAndWorkspaceRepository,
    private val approvalsRepo: ApprovalsAndAiRepository,
    private val connectivity: ConnectivityStateProvider
) : ViewModel() {

    private val loginBusy = MutableStateFlow(false)
    private val refreshing = MutableStateFlow(false)
    private val errorMessage = MutableStateFlow<String?>(null)
    private val statusBanner = MutableStateFlow<String?>(null)

    private val workspaceDataFlow = authRepo.sessionFlow.flatMapLatest { sess ->
        val tenantId = sess.activeTenantId
        val companyId = sess.activeCompanyId
        if (!sess.isAuthenticated || tenantId.isNullOrBlank()) {
            flowOf(WorkspaceBundle())
        } else {
            combine(
                authRepo.observeTenants(),
                authRepo.observeCompanies(tenantId),
                if (companyId.isNullOrBlank()) flowOf(emptyList()) else authRepo.observeBranches(companyId),
                authRepo.observeAccessScope(tenantId),
                authRepo.observeDashboardSummary(tenantId, companyId)
            ) { tenants, companies, branches, scope, summary ->
                WorkspaceBundle(
                    tenants = tenants,
                    companies = companies,
                    branches = branches,
                    accessScope = scope,
                    crmDashboard = summary.first,
                    salesSummary = summary.second
                )
            }
        }
    }

    val uiState: StateFlow<MainShellUiState> = combine(
        combine(
            authRepo.sessionFlow,
            connectivity.isOnline,
            approvalsRepo.observeActiveQueueCount(),
            workspaceDataFlow
        ) { sess, online, queueCount, bundle ->
            Quadruple(sess, online, queueCount, bundle)
        },
        loginBusy,
        refreshing,
        errorMessage,
        statusBanner
    ) { (sess, online, queueCount, bundle), busy, refresh, err, banner ->
        MainShellUiState(
            session = sess,
            isOnline = online,
            activeQueueCount = queueCount,
            tenants = bundle.tenants,
            companies = bundle.companies,
            branches = bundle.branches,
            accessScope = bundle.accessScope,
            crmDashboard = bundle.crmDashboard,
            salesSummary = bundle.salesSummary,
            loginBusy = busy,
            refreshing = refresh,
            errorMessage = err,
            statusBanner = banner
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), MainShellUiState())

    fun login(email: String, password: String) {
        if (email.isBlank() || password.isBlank()) {
            errorMessage.value = "Email and password are required."
            return
        }
        viewModelScope.launch {
            loginBusy.value = true
            errorMessage.value = null
            val deviceName = "${Build.MANUFACTURER} ${Build.MODEL}".trim().ifBlank { "SalesFlow Android" }
            authRepo.login(email, password, deviceName).fold(
                onSuccess = {
                    statusBanner.value = "Signed in as ${it.user.displayName}"
                    refreshDashboard()
                },
                onFailure = { err ->
                    errorMessage.value = err.message ?: "Sign-in failed"
                }
            )
            loginBusy.value = false
        }
    }

    fun registerPushToken(token: String) {
        viewModelScope.launch {
            val deviceName = "${Build.MANUFACTURER} ${Build.MODEL}".trim().ifBlank { "SalesFlow Android" }
            authRepo.registerPushToken(token, deviceName)
        }
    }

    fun logout() {
        viewModelScope.launch {
            authRepo.logout()
            statusBanner.value = null
            errorMessage.value = null
        }
    }

    fun switchTenant(tenant: WorkspaceTenantEntity) {
        viewModelScope.launch {
            refreshing.value = true
            authRepo.switchTenant(tenant)
            refreshDashboard()
            refreshing.value = false
        }
    }

    fun switchCompany(company: WorkspaceCompanyEntity) {
        viewModelScope.launch {
            refreshing.value = true
            authRepo.switchCompany(company)
            refreshDashboard()
            refreshing.value = false
        }
    }

    fun switchBranch(branch: WorkspaceBranchEntity?) {
        viewModelScope.launch {
            authRepo.switchBranch(branch)
            refreshDashboard()
        }
    }

    fun refreshDashboard() {
        viewModelScope.launch {
            val sess = uiState.value.session
            val tenantId = sess.activeTenantId ?: return@launch
            refreshing.value = true
            errorMessage.value = null
            authRepo.refreshCompaniesAndScope(tenantId)
            val updatedSess = authRepo.sessionFlow.first()
            authRepo.refreshDashboardMetrics(
                tenantId = tenantId,
                companyId = updatedSess.activeCompanyId,
                branchId = updatedSess.activeBranchId
            ).onFailure {
                if (connectivity.isCurrentlyOnline()) {
                    errorMessage.value = it.message
                }
            }
            refreshing.value = false
        }
    }

    fun syncQueueNow() {
        viewModelScope.launch {
            refreshing.value = true
            val res = approvalsRepo.flushQueueNow()
            statusBanner.value = when {
                !connectivity.isCurrentlyOnline() -> "Device is offline; queued drafts will auto-sync on reconnection."
                res.processedCount == 0 -> "Sync queue is clear."
                else -> "Synced ${res.confirmedCount}/${res.processedCount} queued items (${res.failedCount} failed, ${res.conflictCount} conflicts)."
            }
            refreshing.value = false
        }
    }

    fun clearNotices() {
        errorMessage.value = null
        statusBanner.value = null
    }

    private data class WorkspaceBundle(
        val tenants: List<WorkspaceTenantEntity> = emptyList(),
        val companies: List<WorkspaceCompanyEntity> = emptyList(),
        val branches: List<WorkspaceBranchEntity> = emptyList(),
        val accessScope: TenantAccessScopeDto? = null,
        val crmDashboard: CrmDashboardDto? = null,
        val salesSummary: SalesSummaryReportDto? = null
    )

    private data class Quadruple<A, B, C, D>(
        val first: A,
        val second: B,
        val third: C,
        val fourth: D
    )

    class Factory(
        private val authRepo: AuthAndWorkspaceRepository,
        private val approvalsRepo: ApprovalsAndAiRepository,
        private val connectivity: ConnectivityStateProvider
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T =
            SessionAndDashboardViewModel(authRepo, approvalsRepo, connectivity) as T
    }
}
