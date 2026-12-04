package com.salesflow.erp.core.model

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

// ==================== AUTH, SESSION, PROFILE & PUSH ====================

@Serializable
data class LoginRequest(
    val email: String,
    val password: String,
    val deviceName: String = "SalesFlow Android",
    val deviceType: String = "ANDROID"
)

@Serializable
data class GoogleIdTokenRequest(
    val idToken: String,
    val deviceName: String = "SalesFlow Android",
    val deviceType: String = "ANDROID"
)

@Serializable
data class RefreshTokenRequest(
    val refreshToken: String
)

@Serializable
data class RegisterPushTokenRequest(
    val pushToken: String,
    val provider: String = "FCM",
    val deviceName: String? = null
)

@Serializable
data class UpdateProfileRequest(
    val firstName: String? = null,
    val lastName: String? = null,
    val displayName: String? = null,
    val phone: String? = null,
    val timezone: String? = null
)

@Serializable
data class AuthUserDto(
    val id: String,
    val email: String,
    val firstName: String = "",
    val lastName: String = "",
    val displayName: String = "",
    val avatarUrl: String? = null,
    val emailVerified: Boolean = true
)

@Serializable
data class AuthTokenPairDto(
    val user: AuthUserDto,
    val sessionId: String,
    val accessToken: String,
    val refreshToken: String,
    val expiresInSeconds: Int,
    val refreshExpiresAt: String
)

@Serializable
data class UserProfileDto(
    val id: String,
    val email: String,
    val firstName: String = "",
    val lastName: String = "",
    val displayName: String = "",
    val phone: String? = null,
    val avatarUrl: String? = null,
    val locale: String = "en-US",
    val timezone: String = "UTC",
    val status: String = "ACTIVE",
    val lastLoginAt: String? = null
)

@Serializable
data class RoleRefDto(
    val id: String,
    val key: String,
    val name: String,
    val rank: Int = 0
)

@Serializable
data class RoleAssignmentSummaryDto(
    val id: String,
    val scopeType: String,
    val companyId: String? = null,
    val branchId: String? = null,
    val role: RoleRefDto? = null
)

@Serializable
data class TenantSummaryRefDto(
    val id: String,
    val name: String,
    val slug: String,
    val plan: String = "FREE",
    val status: String = "ACTIVE"
)

@Serializable
data class TenantMembershipSummaryDto(
    val id: String,
    val tenantId: String,
    val status: String,
    val tenant: TenantSummaryRefDto? = null,
    val roleAssignments: List<RoleAssignmentSummaryDto> = emptyList()
)

@Serializable
data class MeResponseDto(
    val profile: UserProfileDto,
    val memberships: List<TenantMembershipSummaryDto> = emptyList()
)

@Serializable
data class DeviceSessionDto(
    val id: String,
    val deviceName: String? = null,
    val deviceType: String = "UNKNOWN",
    val ipAddress: String? = null,
    val lastActivityAt: String? = null,
    val pushProvider: String? = null,
    val revokedAt: String? = null,
    val isCurrent: Boolean = false
)

@Serializable
data class PushRegistrationResponseDto(
    val registered: Boolean
)

// ==================== TENANTS, COMPANIES, BRANCHES & RBAC ====================

@Serializable
data class TenantDto(
    val id: String,
    val name: String,
    val slug: String,
    val defaultCurrency: String = "USD",
    val plan: String = "FREE",
    val status: String = "ACTIVE"
)

@Serializable
data class CompanyDto(
    val id: String,
    val tenantId: String,
    val code: String,
    val legalName: String = "",
    val displayName: String,
    val countryCode: String = "US",
    val baseCurrency: String = "USD",
    val status: String = "ACTIVE"
)

@Serializable
data class BranchDto(
    val id: String,
    val tenantId: String,
    val companyId: String,
    val code: String,
    val name: String,
    val isHeadquarters: Boolean = false,
    val status: String = "ACTIVE"
) {
    val isDefault: Boolean get() = isHeadquarters
}

@Serializable
data class TenantAccessScopeDto(
    val tenantId: String,
    val membershipId: String,
    val isOwner: Boolean = false,
    val maxRank: Int = 0,
    val tenantPermissions: List<String> = emptyList(),
    val companyPermissions: Map<String, List<String>> = emptyMap(),
    val branchPermissions: Map<String, List<String>> = emptyMap(),
    val branchToCompany: Map<String, String> = emptyMap()
) {
    fun hasPermission(
        permissionKey: String,
        companyId: String? = null,
        branchId: String? = null
    ): Boolean {
        if (isOwner) return true
        if (tenantPermissions.contains(permissionKey)) return true
        if (!companyId.isNullOrBlank()) {
            if (companyPermissions[companyId]?.contains(permissionKey) == true) return true
            if (branchId.isNullOrBlank()) {
                return branchPermissions.entries.any { (bId, perms) ->
                    branchToCompany[bId] == companyId && perms.contains(permissionKey)
                }
            }
        }
        if (!branchId.isNullOrBlank()) {
            if (branchPermissions[branchId]?.contains(permissionKey) == true) return true
            val parentCompany = branchToCompany[branchId]
            if (parentCompany != null && companyPermissions[parentCompany]?.contains(permissionKey) == true) {
                return true
            }
        }
        return false
    }

    fun hasAnyPermission(
        permissions: List<String>,
        companyId: String? = null,
        branchId: String? = null
    ): Boolean = permissions.any { hasPermission(it, companyId, branchId) }

    fun roleTierLabel(): String = when {
        isOwner -> "Owner"
        maxRank >= 90 -> "Company Admin"
        maxRank >= 60 -> "Branch Manager"
        else -> "Field Staff"
    }
}

// ==================== CRM, LEADS, FOLLOW-UPS & TASKS ====================

@Serializable
data class CrmDashboardKpisDto(
    val totalLeadsCount: Int = 0,
    val newLeadsCount: Int = 0,
    val contactedLeadsCount: Int = 0,
    val qualifiedLeadsCount: Int = 0,
    val convertedLeadsCount: Int = 0,
    val lostLeadsCount: Int = 0,
    val pendingFollowUpsCount: Int = 0,
    val overdueFollowUpsCount: Int = 0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val conversionRatePercent: Double = 0.0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val totalPipelineValue: Double = 0.0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val wonPipelineValue: Double = 0.0,
    val totalPartiesCount: Int = 0,
    val customersCount: Int = 0,
    val suppliersCount: Int = 0
)

@Serializable
data class CrmStageBreakdownDto(
    val stageId: String,
    val stageKey: String,
    val stageName: String,
    val stageType: String,
    val count: Int = 0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val expectedValue: Double = 0.0
)

@Serializable
data class CrmSalespersonPerfDto(
    val userId: String,
    val displayName: String,
    val totalLeads: Int = 0,
    val convertedLeads: Int = 0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val conversionRatePercent: Double = 0.0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val wonValue: Double = 0.0,
    val pendingTasks: Int = 0
)

@Serializable
data class CrmDashboardDto(
    val kpis: CrmDashboardKpisDto = CrmDashboardKpisDto(),
    val stageBreakdown: List<CrmStageBreakdownDto> = emptyList(),
    val salespersonPerformance: List<CrmSalespersonPerfDto> = emptyList()
)

@Serializable
data class CrmPartyDto(
    val id: String,
    val tenantId: String,
    val companyId: String,
    val branchId: String? = null,
    val code: String = "",
    val partyType: String = "CUSTOMER",
    val name: String,
    val legalName: String? = null,
    val email: String? = null,
    val phone: String? = null,
    val industry: String? = null,
    val currency: String = "USD",
    val updatedAt: String = ""
)

@Serializable
data class CreateCrmPartyRequest(
    val companyId: String,
    val branchId: String? = null,
    val partyType: String = "CUSTOMER",
    val name: String,
    val email: String? = null,
    val phone: String? = null,
    val industry: String? = null,
    val currency: String = "USD"
)

@Serializable
data class CrmStageRefDto(
    val id: String,
    val key: String = "",
    val name: String = "",
    val stageType: String = "OPEN",
    val probability: Int = 10,
    val sortOrder: Int = 0
)

@Serializable
data class CrmPipelineDto(
    val id: String,
    val key: String,
    val name: String,
    val isDefault: Boolean = false,
    val stages: List<CrmStageRefDto> = emptyList()
)

@Serializable
data class CrmLeadDto(
    val id: String,
    val tenantId: String,
    val companyId: String,
    val branchId: String? = null,
    val code: String = "",
    val title: String,
    val fullName: String,
    val companyName: String? = null,
    val email: String? = null,
    val phone: String? = null,
    val status: String = "NEW",
    val pipelineId: String = "",
    val stageId: String = "",
    val stage: CrmStageRefDto? = null,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val expectedValue: Double = 0.0,
    val currency: String = "USD",
    val nextFollowUpAt: String? = null,
    val updatedAt: String = ""
)

@Serializable
data class CreateCrmLeadRequest(
    val companyId: String,
    val branchId: String? = null,
    val title: String,
    val fullName: String,
    val companyName: String? = null,
    val email: String? = null,
    val phone: String? = null,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val expectedValue: Double = 0.0,
    val notes: String? = null
)

@Serializable
data class MoveLeadStageRequest(
    val stageId: String,
    val lostNotes: String? = null
)

@Serializable
data class ConvertLeadRequest(
    val partyType: String = "CUSTOMER",
    val createOnboardingFollowUp: Boolean = true
)

@Serializable
data class CrmActivityDto(
    val id: String,
    val companyId: String,
    val branchId: String? = null,
    val leadId: String? = null,
    val partyId: String? = null,
    val activityType: String = "CALL",
    val subject: String,
    val body: String? = null,
    val direction: String? = null,
    val callOutcome: String? = null,
    val durationMinutes: Int? = null,
    val createdAt: String = ""
)

@Serializable
data class CreateCrmActivityRequest(
    val companyId: String,
    val branchId: String? = null,
    val leadId: String? = null,
    val partyId: String? = null,
    val activityType: String = "CALL",
    val subject: String,
    val body: String? = null,
    val direction: String? = null,
    val callOutcome: String? = null,
    val durationMinutes: Int? = null
)

@Serializable
data class CrmTaskDto(
    val id: String,
    val companyId: String,
    val branchId: String? = null,
    val leadId: String? = null,
    val partyId: String? = null,
    val title: String,
    val description: String? = null,
    val taskType: String = "FOLLOW_UP",
    val priority: String = "MEDIUM",
    val status: String = "PENDING",
    val dueAt: String,
    val updatedAt: String = ""
)

@Serializable
data class CreateCrmTaskRequest(
    val companyId: String,
    val branchId: String? = null,
    val leadId: String? = null,
    val partyId: String? = null,
    val title: String,
    val description: String? = null,
    val taskType: String = "FOLLOW_UP",
    val priority: String = "MEDIUM",
    val dueAt: String
)

// ==================== SALES ORDERS, DELIVERIES, INVOICES & PAYMENTS ====================

@Serializable
data class CustomerRefDto(
    val id: String,
    val code: String = "",
    val name: String
)

@Serializable
data class SalesOrderDto(
    val id: String,
    val companyId: String,
    val branchId: String? = null,
    val orderNumber: String = "",
    val status: String = "DRAFT",
    val fulfillmentStatus: String = "PENDING",
    val currency: String = "USD",
    @Serializable(with = FlexibleDoubleSerializer::class)
    val totalAmount: Double = 0.0,
    val orderDate: String = "",
    val customer: CustomerRefDto? = null,
    val updatedAt: String = ""
)

@Serializable
data class SalesDeliveryDto(
    val id: String,
    val salesOrderId: String,
    val deliveryNumber: String = "",
    val status: String = "PENDING",
    val trackingNumber: String? = null,
    val carrierName: String? = null,
    val dispatchedAt: String? = null,
    val deliveredAt: String? = null
)

@Serializable
data class SalesInvoiceDto(
    val id: String,
    val companyId: String,
    val branchId: String? = null,
    val customerId: String = "",
    val invoiceNumber: String = "",
    val status: String = "ISSUED",
    val currency: String = "USD",
    @Serializable(with = FlexibleDoubleSerializer::class)
    val totalAmount: Double = 0.0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val paidAmount: Double = 0.0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val balanceAmount: Double = 0.0,
    val issueDate: String = "",
    val dueDate: String = "",
    val customer: CustomerRefDto? = null
)

@Serializable
data class BankAccountDto(
    val id: String,
    val companyId: String,
    val code: String = "",
    val name: String,
    val bankName: String = "",
    val currency: String = "USD",
    val isDefault: Boolean = false
)

@Serializable
data class SalesPaymentAllocationInputDto(
    val salesInvoiceId: String,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val allocatedAmount: Double
)

@Serializable
data class RecordSalesPaymentRequest(
    val companyId: String,
    val branchId: String? = null,
    val customerId: String,
    val bankAccountId: String? = null,
    val paymentMethod: String = "BANK_TRANSFER",
    val paymentDate: String? = null,
    val currency: String = "USD",
    @Serializable(with = FlexibleDoubleSerializer::class)
    val amount: Double,
    val referenceNumber: String? = null,
    val notes: String? = null,
    val idempotencyKey: String,
    val allocations: List<SalesPaymentAllocationInputDto> = emptyList()
)

@Serializable
data class SalesPaymentDto(
    val id: String,
    val companyId: String,
    val receiptNumber: String = "",
    val customerId: String = "",
    val paymentMethod: String = "BANK_TRANSFER",
    val currency: String = "USD",
    @Serializable(with = FlexibleDoubleSerializer::class)
    val amount: Double = 0.0,
    val status: String = "POSTED",
    val paymentDate: String = "",
    val referenceNumber: String? = null,
    val customer: CustomerRefDto? = null
) {
    val paymentNumber: String get() = receiptNumber
}

@Serializable
data class SalesQuotationDto(
    val id: String,
    val companyId: String,
    val quotationNumber: String = "",
    val status: String = "DRAFT",
    @Serializable(with = FlexibleDoubleSerializer::class)
    val totalAmount: Double = 0.0,
    val customer: CustomerRefDto? = null,
    val createdAt: String = ""
)

@Serializable
data class SalesSummaryKpisDto(
    @Serializable(with = FlexibleDoubleSerializer::class)
    val grossInvoiced: Double = 0.0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val totalPaymentsCollected: Double = 0.0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val outstandingReceivables: Double = 0.0,
    val ordersCount: Int = 0,
    val invoicesCount: Int = 0
)

@Serializable
data class SalesSummaryReportDto(
    val kpis: SalesSummaryKpisDto = SalesSummaryKpisDto()
) {
    val totalInvoiced: Double get() = kpis.grossInvoiced
    val totalCollected: Double get() = kpis.totalPaymentsCollected
    val outstandingReceivables: Double get() = kpis.outstandingReceivables
    val ordersCount: Int get() = kpis.ordersCount
    val invoicesCount: Int get() = kpis.invoicesCount
}

// ==================== CATALOG & INVENTORY STOCK VISIBILITY ====================

@Serializable
data class NamedRefDto(
    val id: String = "",
    val code: String = "",
    val name: String = ""
)

@Serializable
data class ProductDto(
    val id: String,
    val companyId: String,
    val sku: String = "",
    val barcode: String? = null,
    val name: String,
    val itemType: String = "STOCKED_GOOD",
    @Serializable(with = FlexibleDoubleSerializer::class)
    val costPrice: Double = 0.0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val sellingPrice: Double = 0.0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val reorderLevel: Double = 0.0,
    val isActive: Boolean = true,
    val category: NamedRefDto? = null,
    val brand: NamedRefDto? = null
)

@Serializable
data class WarehouseDto(
    val id: String,
    val companyId: String,
    val branchId: String? = null,
    val code: String,
    val name: String,
    val isDefault: Boolean = false
)

@Serializable
data class StockBalanceDto(
    val id: String,
    val companyId: String,
    val warehouseId: String,
    val productId: String,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val quantityOnHand: Double = 0.0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val quantityReserved: Double = 0.0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val averageCost: Double = 0.0,
    val product: ProductDto? = null,
    val warehouse: WarehouseDto? = null
) {
    val availableQuantity: Double get() = (quantityOnHand - quantityReserved).coerceAtLeast(0.0)
}

@Serializable
data class LowStockAlertDto(
    val id: String,
    val warehouseId: String,
    val productId: String,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val currentAvailable: Double = 0.0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val reorderLevel: Double = 0.0,
    val status: String = "OPEN",
    val product: ProductDto? = null,
    val warehouse: WarehouseDto? = null
)

// ==================== NOTIFICATIONS, WORKFLOW APPROVALS & AI COPILOT ====================

@Serializable
data class NotificationDto(
    val id: String,
    val companyId: String? = null,
    val category: String = "SALES",
    val eventType: String = "",
    val title: String,
    val message: String,
    val resourceType: String? = null,
    val resourceId: String? = null,
    val isRead: Boolean = false,
    val createdAt: String = ""
)

@Serializable
data class NotificationsListDto(
    val items: List<NotificationDto> = emptyList(),
    val unreadCount: Int = 0
)

@Serializable
data class WorkflowApprovalDto(
    val id: String,
    val companyId: String? = null,
    val nodeId: String = "",
    val targetActionType: String = "",
    val requiredPermission: String = "",
    val status: String = "PENDING",
    val title: String = "",
    val summary: String = "",
    val createdAt: String = ""
) {
    val stepKey: String get() = targetActionType.ifBlank { nodeId }
    val requestedAt: String get() = createdAt
}

@Serializable
data class DecideWorkflowApprovalRequest(
    val reason: String? = null
)

@Serializable
data class AiProposalDto(
    val id: String,
    val companyId: String,
    val proposalNumber: String = "",
    val actionType: String = "",
    val title: String,
    val rationale: String = "",
    val requiredPermission: String = "",
    val status: String = "PENDING",
    val createdAt: String = ""
)

@Serializable
data class DecideAiProposalRequest(
    val decision: String,
    val comment: String? = null,
    val executeImmediately: Boolean = false
)

@Serializable
data class AskAiCopilotRequest(
    val companyId: String? = null,
    val branchId: String? = null,
    val question: String,
    val provider: String = "LOCAL_DETERMINISTIC",
    val autoProposeActions: Boolean = true
)

@Serializable
data class AiToolExecutionSummaryDto(
    val toolKey: String,
    val recordCount: Int = 0,
    val durationMs: Int = 0
)

@Serializable
data class AiRedactionSummaryDto(
    val count: Int = 0
)

@Serializable
data class AiTokenUsageDto(
    val promptTokens: Int = 0,
    val completionTokens: Int = 0,
    val totalTokens: Int = 0,
    @Serializable(with = FlexibleDoubleSerializer::class)
    val estimatedCostUsd: Double = 0.0
)

@Serializable
data class AiAskResponseDto(
    val interactionId: String,
    val provider: String = "LOCAL_DETERMINISTIC",
    val modelName: String = "",
    val promptVersion: Int? = null,
    val questionRedacted: String = "",
    val answerText: String,
    val verifiedMetrics: JsonObject? = null,
    val permissionNotices: List<String> = emptyList(),
    val redactionSummary: AiRedactionSummaryDto = AiRedactionSummaryDto(),
    val tokenUsage: AiTokenUsageDto = AiTokenUsageDto(),
    val toolExecutions: List<AiToolExecutionSummaryDto> = emptyList(),
    val proposalsCreated: List<AiProposalDto> = emptyList()
)

@Serializable
data class AiToolItemDto(
    val toolKey: String,
    val name: String,
    val category: String,
    val permissionKey: String,
    val authorizedForCurrentUser: Boolean = false
)

@Serializable
data class AiInteractionDto(
    val id: String,
    val provider: String = "LOCAL_DETERMINISTIC",
    val modelName: String = "",
    val questionRedacted: String = "",
    val answerText: String = "",
    val redactionCount: Int = 0,
    val totalTokens: Int = 0,
    val blockedReason: String? = null,
    val createdAt: String = ""
)
