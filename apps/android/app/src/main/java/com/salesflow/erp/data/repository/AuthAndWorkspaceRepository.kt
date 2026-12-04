package com.salesflow.erp.data.repository

import com.salesflow.erp.core.database.*
import com.salesflow.erp.core.model.*
import com.salesflow.erp.core.network.NetworkClientFactory
import com.salesflow.erp.core.network.SalesFlowRetrofitApi
import com.salesflow.erp.core.storage.SessionState
import com.salesflow.erp.core.storage.SessionStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

class AuthAndWorkspaceRepository(
    private val api: SalesFlowRetrofitApi,
    private val sessionStore: SessionStore,
    private val workspaceDao: WorkspaceDao
) {
    private val json = NetworkClientFactory.json

    val sessionFlow: Flow<SessionState> = sessionStore.sessionFlow

    fun observeTenants(): Flow<List<WorkspaceTenantEntity>> = workspaceDao.observeTenants()

    fun observeCompanies(tenantId: String): Flow<List<WorkspaceCompanyEntity>> =
        workspaceDao.observeCompanies(tenantId)

    fun observeBranches(companyId: String): Flow<List<WorkspaceBranchEntity>> =
        workspaceDao.observeBranches(companyId)

    fun observeAccessScope(tenantId: String): Flow<TenantAccessScopeDto?> =
        workspaceDao.observeAccess(tenantId).map { entity ->
            entity?.let {
                runCatching { json.decodeFromString(TenantAccessScopeDto.serializer(), it.accessJson) }
                    .getOrNull()
            }
        }

    fun observeDashboardSummary(
        tenantId: String,
        companyId: String?
    ): Flow<Pair<CrmDashboardDto?, SalesSummaryReportDto?>> {
        val key = "$tenantId:${companyId ?: "ALL"}"
        return workspaceDao.observeDashboardSummary(key).map { entity ->
            val crm = entity?.crmDashboardJson?.let {
                runCatching { json.decodeFromString(CrmDashboardDto.serializer(), it) }.getOrNull()
            }
            val sales = entity?.salesSummaryJson?.let {
                runCatching { json.decodeFromString(SalesSummaryReportDto.serializer(), it) }.getOrNull()
            }
            crm to sales
        }
    }

    suspend fun login(email: String, password: String, deviceName: String): Result<AuthTokenPairDto> =
        runCatching {
            val response = api.login(
                LoginRequest(
                    email = email.trim(),
                    password = password,
                    deviceName = deviceName,
                    deviceType = "ANDROID"
                )
            )
            if (!response.isSuccessful) {
                throw NetworkClientFactory.parseException(retrofit2.HttpException(response))
            }
            val tokens = response.body()?.data ?: error("Empty authentication response")
            sessionStore.saveLoginSession(
                accessToken = tokens.accessToken,
                refreshToken = tokens.refreshToken,
                sessionId = tokens.sessionId,
                userId = tokens.user.id,
                email = tokens.user.email,
                displayName = tokens.user.displayName.ifBlank { "${tokens.user.firstName} ${tokens.user.lastName}".trim() }
            )
            sessionStore.current().fcmToken?.let { fcm ->
                runCatching {
                    api.registerPushToken(
                        RegisterPushTokenRequest(pushToken = fcm, provider = "FCM", deviceName = deviceName)
                    )
                }
            }
            bootstrapDefaultWorkspace()
            tokens
        }.recoverCatching { throw NetworkClientFactory.parseException(it) }

    suspend fun registerPushToken(token: String, deviceName: String): Result<Unit> = runCatching {
        sessionStore.saveFcmToken(token)
        if (sessionStore.current().isAuthenticated) {
            api.registerPushToken(
                RegisterPushTokenRequest(pushToken = token, provider = "FCM", deviceName = deviceName)
            )
        }
    }

    suspend fun logout() {
        runCatching { api.unregisterPushToken() }
        runCatching { api.logout() }
        sessionStore.clearSession()
    }

    suspend fun bootstrapDefaultWorkspace(): Result<Unit> = runCatching {
        val tenants = api.listTenants().data
        workspaceDao.replaceTenants(
            tenants.map {
                WorkspaceTenantEntity(
                    id = it.id,
                    name = it.name,
                    slug = it.slug,
                    defaultCurrency = it.defaultCurrency,
                    plan = it.plan,
                    status = it.status
                )
            }
        )
        val currentState = sessionStore.current()
        val chosenTenant = tenants.firstOrNull { it.id == currentState.activeTenantId }
            ?: tenants.firstOrNull()
        if (chosenTenant != null) {
            sessionStore.setActiveTenant(chosenTenant.id, chosenTenant.name)
            refreshCompaniesAndScope(chosenTenant.id)
        }
        Unit
    }.recoverCatching { throw NetworkClientFactory.parseException(it) }

    suspend fun refreshCompaniesAndScope(tenantId: String): Result<Unit> = runCatching {
        val scope = api.getMyAccess(tenantId).data
        workspaceDao.saveAccess(
            WorkspaceAccessEntity(
                tenantId = tenantId,
                accessJson = json.encodeToString(TenantAccessScopeDto.serializer(), scope),
                syncedAtMillis = System.currentTimeMillis()
            )
        )
        val companies = api.listCompanies(tenantId).data
        workspaceDao.replaceCompanies(
            tenantId,
            companies.map {
                WorkspaceCompanyEntity(
                    id = it.id,
                    tenantId = it.tenantId,
                    code = it.code,
                    displayName = it.displayName,
                    baseCurrency = it.baseCurrency,
                    status = it.status
                )
            }
        )
        val state = sessionStore.current()
        val chosenCompany = companies.firstOrNull { it.id == state.activeCompanyId }
            ?: companies.firstOrNull()
        if (chosenCompany != null) {
            sessionStore.setActiveCompany(
                companyId = chosenCompany.id,
                companyName = "${chosenCompany.displayName} (${chosenCompany.code})",
                currency = chosenCompany.baseCurrency
            )
            refreshBranches(tenantId, chosenCompany.id)
        }
        Unit
    }.recoverCatching { throw NetworkClientFactory.parseException(it) }

    suspend fun refreshBranches(tenantId: String, companyId: String): Result<List<BranchDto>> =
        runCatching {
            val branches = api.listBranches(tenantId, companyId).data
            workspaceDao.replaceBranches(
                companyId,
                branches.map {
                    WorkspaceBranchEntity(
                        id = it.id,
                        tenantId = it.tenantId,
                        companyId = it.companyId,
                        code = it.code,
                        name = it.name,
                        isDefault = it.isDefault
                    )
                }
            )
            branches
        }.recoverCatching { throw NetworkClientFactory.parseException(it) }

    suspend fun switchTenant(tenant: WorkspaceTenantEntity) {
        sessionStore.setActiveTenant(tenant.id, tenant.name)
        runCatching { refreshCompaniesAndScope(tenant.id) }
    }

    suspend fun switchCompany(company: WorkspaceCompanyEntity) {
        sessionStore.setActiveCompany(
            companyId = company.id,
            companyName = "${company.displayName} (${company.code})",
            currency = company.baseCurrency
        )
        runCatching { refreshBranches(company.tenantId, company.id) }
    }

    suspend fun switchBranch(branch: WorkspaceBranchEntity?) {
        sessionStore.setActiveBranch(branch?.id, branch?.name)
    }

    suspend fun refreshDashboardMetrics(
        tenantId: String,
        companyId: String?,
        branchId: String?
    ): Result<Unit> = runCatching {
        val crmJson = runCatching {
            val crm = api.getCrmDashboard(tenantId, companyId, branchId).data
            json.encodeToString(CrmDashboardDto.serializer(), crm)
        }.getOrNull()

        val salesJson = runCatching {
            val sales = api.getSalesSummary(tenantId, companyId).data
            json.encodeToString(SalesSummaryReportDto.serializer(), sales)
        }.getOrNull()

        val key = "$tenantId:${companyId ?: "ALL"}"
        workspaceDao.saveDashboardSummary(
            DashboardSummaryEntity(
                cacheKey = key,
                tenantId = tenantId,
                companyId = companyId,
                crmDashboardJson = crmJson,
                salesSummaryJson = salesJson,
                syncedAtMillis = System.currentTimeMillis()
            )
        )
    }.recoverCatching { throw NetworkClientFactory.parseException(it) }

    suspend fun getProfileAndSessions(): Result<Pair<MeResponseDto, List<DeviceSessionDto>>> =
        runCatching {
            val me = api.getMe().data
            val sessions = api.listSessions().data
            me to sessions
        }.recoverCatching { throw NetworkClientFactory.parseException(it) }

    suspend fun updateProfile(displayName: String, phone: String?, timezone: String?): Result<UserProfileDto> =
        runCatching {
            api.updateProfile(
                UpdateProfileRequest(
                    displayName = displayName.takeIf { it.isNotBlank() },
                    phone = phone?.takeIf { it.isNotBlank() },
                    timezone = timezone?.takeIf { it.isNotBlank() }
                )
            ).data
        }.recoverCatching { throw NetworkClientFactory.parseException(it) }

    suspend fun revokeSession(sessionId: String): Result<Unit> = runCatching {
        api.revokeSession(sessionId)
        Unit
    }.recoverCatching { throw NetworkClientFactory.parseException(it) }

    suspend fun getCachedAccess(tenantId: String): TenantAccessScopeDto? =
        observeAccessScope(tenantId).first()
}
