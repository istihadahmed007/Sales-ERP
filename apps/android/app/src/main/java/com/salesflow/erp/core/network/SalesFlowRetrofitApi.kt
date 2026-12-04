package com.salesflow.erp.core.network

import com.salesflow.erp.core.model.*
import retrofit2.Response
import retrofit2.http.*

/**
 * Retrofit contract aligned 1:1 with the SalesFlow ERP OpenAPI (/api/v1) REST specification.
 */
interface SalesFlowRetrofitApi {

    // ==================== HEALTH & SYSTEM ====================

    @GET("health")
    suspend fun getHealth(): HealthCheckDto

    @GET("v1/system/info")
    suspend fun getSystemInfo(): ApiSuccessEnvelope<SystemInfoDto>

    // ==================== AUTHENTICATION ====================

    @POST("v1/auth/login")
    suspend fun login(@Body body: LoginRequest): Response<ApiSuccessEnvelope<AuthTokenPairDto>>

    @POST("v1/auth/oauth/google/id-token")
    suspend fun loginWithGoogleIdToken(
        @Body body: GoogleIdTokenRequest
    ): Response<ApiSuccessEnvelope<AuthTokenPairDto>>

    @POST("v1/auth/refresh")
    suspend fun refreshToken(
        @Body body: RefreshTokenRequest
    ): Response<ApiSuccessEnvelope<AuthTokenPairDto>>

    @POST("v1/auth/logout")
    suspend fun logout(): Response<Unit>

    // ==================== PROFILE, SESSIONS & FCM PUSH ====================

    @GET("v1/me")
    suspend fun getMe(): ApiSuccessEnvelope<MeResponseDto>

    @PATCH("v1/me")
    suspend fun updateProfile(
        @Body body: UpdateProfileRequest
    ): ApiSuccessEnvelope<UserProfileDto>

    @GET("v1/me/sessions")
    suspend fun listSessions(): ApiSuccessEnvelope<List<DeviceSessionDto>>

    @DELETE("v1/me/sessions/{sessionId}")
    suspend fun revokeSession(
        @Path("sessionId") sessionId: String
    ): ApiSuccessEnvelope<Unit>

    @POST("v1/me/push-token")
    suspend fun registerPushToken(
        @Body body: RegisterPushTokenRequest
    ): ApiSuccessEnvelope<PushRegistrationResponseDto>

    @DELETE("v1/me/push-token")
    suspend fun unregisterPushToken(): ApiSuccessEnvelope<Unit>

    // ==================== TENANTS, COMPANIES, BRANCHES & ACCESS ====================

    @GET("v1/tenants")
    suspend fun listTenants(): ApiSuccessEnvelope<List<TenantDto>>

    @GET("v1/tenants/{tenantId}/companies")
    suspend fun listCompanies(
        @Path("tenantId") tenantId: String
    ): ApiSuccessEnvelope<List<CompanyDto>>

    @GET("v1/tenants/{tenantId}/companies/{companyId}/branches")
    suspend fun listBranches(
        @Path("tenantId") tenantId: String,
        @Path("companyId") companyId: String
    ): ApiSuccessEnvelope<List<BranchDto>>

    @GET("v1/tenants/{tenantId}/my-access")
    suspend fun getMyAccess(
        @Path("tenantId") tenantId: String
    ): ApiSuccessEnvelope<TenantAccessScopeDto>

    // ==================== CRM DASHBOARD, CUSTOMERS, LEADS, FOLLOW-UPS & TASKS ====================

    @GET("v1/tenants/{tenantId}/crm/dashboard")
    suspend fun getCrmDashboard(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null,
        @Query("branchId") branchId: String? = null
    ): ApiSuccessEnvelope<CrmDashboardDto>

    @GET("v1/tenants/{tenantId}/crm/parties")
    suspend fun listParties(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null,
        @Query("partyType") partyType: String? = null,
        @Query("search") search: String? = null
    ): ApiSuccessEnvelope<List<CrmPartyDto>>

    @POST("v1/tenants/{tenantId}/crm/parties")
    suspend fun createParty(
        @Path("tenantId") tenantId: String,
        @Body body: CreateCrmPartyRequest
    ): ApiSuccessEnvelope<CrmPartyDto>

    @GET("v1/tenants/{tenantId}/crm/pipelines")
    suspend fun listPipelines(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null
    ): ApiSuccessEnvelope<List<CrmPipelineDto>>

    @GET("v1/tenants/{tenantId}/crm/leads")
    suspend fun listLeads(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null,
        @Query("status") status: String? = null
    ): ApiSuccessEnvelope<List<CrmLeadDto>>

    @POST("v1/tenants/{tenantId}/crm/leads")
    suspend fun createLead(
        @Path("tenantId") tenantId: String,
        @Body body: CreateCrmLeadRequest
    ): ApiSuccessEnvelope<CrmLeadDto>

    @POST("v1/tenants/{tenantId}/crm/leads/{leadId}/stage")
    suspend fun moveLeadStage(
        @Path("tenantId") tenantId: String,
        @Path("leadId") leadId: String,
        @Body body: MoveLeadStageRequest
    ): ApiSuccessEnvelope<CrmLeadDto>

    @POST("v1/tenants/{tenantId}/crm/leads/{leadId}/convert")
    suspend fun convertLead(
        @Path("tenantId") tenantId: String,
        @Path("leadId") leadId: String,
        @Body body: ConvertLeadRequest
    ): ApiSuccessEnvelope<CrmLeadDto>

    @GET("v1/tenants/{tenantId}/crm/activities")
    suspend fun listActivities(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null,
        @Query("leadId") leadId: String? = null,
        @Query("partyId") partyId: String? = null
    ): ApiSuccessEnvelope<List<CrmActivityDto>>

    @POST("v1/tenants/{tenantId}/crm/activities")
    suspend fun createActivity(
        @Path("tenantId") tenantId: String,
        @Body body: CreateCrmActivityRequest
    ): ApiSuccessEnvelope<CrmActivityDto>

    @GET("v1/tenants/{tenantId}/crm/tasks")
    suspend fun listTasks(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null,
        @Query("status") status: String? = null
    ): ApiSuccessEnvelope<List<CrmTaskDto>>

    @POST("v1/tenants/{tenantId}/crm/tasks")
    suspend fun createTask(
        @Path("tenantId") tenantId: String,
        @Body body: CreateCrmTaskRequest
    ): ApiSuccessEnvelope<CrmTaskDto>

    @POST("v1/tenants/{tenantId}/crm/tasks/{taskId}/complete")
    suspend fun completeTask(
        @Path("tenantId") tenantId: String,
        @Path("taskId") taskId: String
    ): ApiSuccessEnvelope<CrmTaskDto>

    // ==================== SALES ORDERS, DELIVERIES, INVOICES & PAYMENTS ====================

    @GET("v1/tenants/{tenantId}/sales/orders")
    suspend fun listSalesOrders(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null
    ): ApiSuccessEnvelope<List<SalesOrderDto>>

    @GET("v1/tenants/{tenantId}/sales/deliveries")
    suspend fun listSalesDeliveries(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null
    ): ApiSuccessEnvelope<List<SalesDeliveryDto>>

    @GET("v1/tenants/{tenantId}/sales/invoices")
    suspend fun listSalesInvoices(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null
    ): ApiSuccessEnvelope<List<SalesInvoiceDto>>

    @GET("v1/tenants/{tenantId}/sales/payments")
    suspend fun listSalesPayments(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null
    ): ApiSuccessEnvelope<List<SalesPaymentDto>>

    @POST("v1/tenants/{tenantId}/sales/payments")
    suspend fun recordSalesPayment(
        @Path("tenantId") tenantId: String,
        @Body body: RecordSalesPaymentRequest
    ): ApiSuccessEnvelope<SalesPaymentDto>

    @GET("v1/tenants/{tenantId}/sales/quotations")
    suspend fun listSalesQuotations(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null
    ): ApiSuccessEnvelope<List<SalesQuotationDto>>

    @POST("v1/tenants/{tenantId}/sales/quotations/{quotationId}/approve")
    suspend fun approveQuotation(
        @Path("tenantId") tenantId: String,
        @Path("quotationId") quotationId: String
    ): ApiSuccessEnvelope<SalesQuotationDto>

    @POST("v1/tenants/{tenantId}/sales/quotations/{quotationId}/reject")
    suspend fun rejectQuotation(
        @Path("tenantId") tenantId: String,
        @Path("quotationId") quotationId: String,
        @Body body: Map<String, String> = mapOf("reason" to "Rejected from mobile")
    ): ApiSuccessEnvelope<SalesQuotationDto>

    @GET("v1/tenants/{tenantId}/sales/reports/summary")
    suspend fun getSalesSummary(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null
    ): ApiSuccessEnvelope<SalesSummaryReportDto>

    @GET("v1/tenants/{tenantId}/accounting/bank-accounts")
    suspend fun listBankAccounts(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null
    ): ApiSuccessEnvelope<List<BankAccountDto>>

    // ==================== CATALOG & INVENTORY STOCK VISIBILITY ====================

    @GET("v1/tenants/{tenantId}/catalog/products")
    suspend fun listProducts(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null,
        @Query("search") search: String? = null
    ): ApiSuccessEnvelope<List<ProductDto>>

    @GET("v1/tenants/{tenantId}/inventory/warehouses")
    suspend fun listWarehouses(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null
    ): ApiSuccessEnvelope<List<WarehouseDto>>

    @GET("v1/tenants/{tenantId}/inventory/stock")
    suspend fun listStockBalances(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null,
        @Query("warehouseId") warehouseId: String? = null
    ): ApiSuccessEnvelope<List<StockBalanceDto>>

    @GET("v1/tenants/{tenantId}/inventory/alerts")
    suspend fun listLowStockAlerts(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null
    ): ApiSuccessEnvelope<List<LowStockAlertDto>>

    // ==================== NOTIFICATIONS, WORKFLOWS & AI COPILOT ====================

    @GET("v1/tenants/{tenantId}/notifications")
    suspend fun listNotifications(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null,
        @Query("unreadOnly") unreadOnly: Boolean? = null
    ): ApiSuccessEnvelope<NotificationsListDto>

    @POST("v1/tenants/{tenantId}/notifications/{notificationId}/read")
    suspend fun markNotificationRead(
        @Path("tenantId") tenantId: String,
        @Path("notificationId") notificationId: String
    ): ApiSuccessEnvelope<NotificationDto>

    @GET("v1/tenants/{tenantId}/workflows/approvals")
    suspend fun listWorkflowApprovals(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null
    ): ApiSuccessEnvelope<List<WorkflowApprovalDto>>

    @POST("v1/tenants/{tenantId}/workflows/approvals/{approvalId}/approve")
    suspend fun approveWorkflowStep(
        @Path("tenantId") tenantId: String,
        @Path("approvalId") approvalId: String,
        @Body body: DecideWorkflowApprovalRequest = DecideWorkflowApprovalRequest()
    ): ApiSuccessEnvelope<WorkflowApprovalDto>

    @POST("v1/tenants/{tenantId}/workflows/approvals/{approvalId}/reject")
    suspend fun rejectWorkflowStep(
        @Path("tenantId") tenantId: String,
        @Path("approvalId") approvalId: String,
        @Body body: DecideWorkflowApprovalRequest = DecideWorkflowApprovalRequest()
    ): ApiSuccessEnvelope<WorkflowApprovalDto>

    @POST("v1/tenants/{tenantId}/ai/ask")
    suspend fun askAiCopilot(
        @Path("tenantId") tenantId: String,
        @Body body: AskAiCopilotRequest
    ): ApiSuccessEnvelope<AiAskResponseDto>

    @GET("v1/tenants/{tenantId}/ai/tools")
    suspend fun listAiTools(
        @Path("tenantId") tenantId: String
    ): ApiSuccessEnvelope<List<AiToolItemDto>>

    @GET("v1/tenants/{tenantId}/ai/interactions")
    suspend fun listAiInteractions(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null
    ): ApiSuccessEnvelope<List<AiInteractionDto>>

    @GET("v1/tenants/{tenantId}/ai/proposals")
    suspend fun listAiProposals(
        @Path("tenantId") tenantId: String,
        @Query("companyId") companyId: String? = null
    ): ApiSuccessEnvelope<List<AiProposalDto>>

    @POST("v1/tenants/{tenantId}/ai/proposals/{proposalId}/decide")
    suspend fun decideAiProposal(
        @Path("tenantId") tenantId: String,
        @Path("proposalId") proposalId: String,
        @Body body: DecideAiProposalRequest
    ): ApiSuccessEnvelope<AiProposalDto>

    @POST("v1/tenants/{tenantId}/ai/proposals/{proposalId}/execute")
    suspend fun executeAiProposal(
        @Path("tenantId") tenantId: String,
        @Path("proposalId") proposalId: String
    ): ApiSuccessEnvelope<AiProposalDto>
}
