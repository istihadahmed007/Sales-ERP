package com.salesflow.erp.core.database

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(tableName = "workspace_tenants")
data class WorkspaceTenantEntity(
    @PrimaryKey val id: String,
    val name: String,
    val slug: String,
    val defaultCurrency: String,
    val plan: String,
    val status: String
)

@Entity(
    tableName = "workspace_companies",
    indices = [Index("tenantId")]
)
data class WorkspaceCompanyEntity(
    @PrimaryKey val id: String,
    val tenantId: String,
    val code: String,
    val displayName: String,
    val baseCurrency: String,
    val status: String
)

@Entity(
    tableName = "workspace_branches",
    indices = [Index("companyId")]
)
data class WorkspaceBranchEntity(
    @PrimaryKey val id: String,
    val tenantId: String,
    val companyId: String,
    val code: String,
    val name: String,
    val isDefault: Boolean
)

@Entity(tableName = "workspace_access_cache")
data class WorkspaceAccessEntity(
    @PrimaryKey val tenantId: String,
    val accessJson: String,
    val syncedAtMillis: Long
)

@Entity(tableName = "dashboard_summary_cache")
data class DashboardSummaryEntity(
    @PrimaryKey val cacheKey: String, // "$tenantId:${companyId ?: "ALL"}"
    val tenantId: String,
    val companyId: String?,
    val crmDashboardJson: String?,
    val salesSummaryJson: String?,
    val syncedAtMillis: Long
)

@Entity(
    tableName = "crm_parties",
    indices = [Index("tenantId", "companyId")]
)
data class CrmPartyEntity(
    @PrimaryKey val id: String,
    val tenantId: String,
    val companyId: String,
    val branchId: String?,
    val code: String,
    val partyType: String,
    val name: String,
    val email: String?,
    val phone: String?,
    val industry: String?,
    val currency: String,
    val updatedAt: String,
    val syncStatus: SyncStatus = SyncStatus.CONFIRMED,
    val syncError: String? = null
)

@Entity(
    tableName = "crm_leads",
    indices = [Index("tenantId", "companyId")]
)
data class CrmLeadEntity(
    @PrimaryKey val id: String,
    val tenantId: String,
    val companyId: String,
    val branchId: String?,
    val code: String,
    val title: String,
    val fullName: String,
    val companyName: String?,
    val email: String?,
    val phone: String?,
    val status: String,
    val pipelineId: String,
    val stageId: String,
    val stageName: String,
    val expectedValue: Double,
    val currency: String,
    val updatedAt: String,
    val syncStatus: SyncStatus = SyncStatus.CONFIRMED,
    val syncError: String? = null
)

@Entity(
    tableName = "crm_activities",
    indices = [Index("tenantId", "companyId")]
)
data class CrmActivityEntity(
    @PrimaryKey val id: String,
    val tenantId: String,
    val companyId: String,
    val branchId: String?,
    val leadId: String?,
    val partyId: String?,
    val activityType: String,
    val subject: String,
    val body: String?,
    val callOutcome: String?,
    val durationMinutes: Int?,
    val createdAt: String,
    val syncStatus: SyncStatus = SyncStatus.CONFIRMED,
    val syncError: String? = null
)

@Entity(
    tableName = "crm_tasks",
    indices = [Index("tenantId", "companyId")]
)
data class CrmTaskEntity(
    @PrimaryKey val id: String,
    val tenantId: String,
    val companyId: String,
    val branchId: String?,
    val leadId: String?,
    val partyId: String?,
    val title: String,
    val description: String?,
    val taskType: String,
    val priority: String,
    val status: String,
    val dueAt: String,
    val updatedAt: String,
    val syncStatus: SyncStatus = SyncStatus.CONFIRMED,
    val syncError: String? = null
)

@Entity(
    tableName = "sales_orders",
    indices = [Index("tenantId", "companyId")]
)
data class SalesOrderEntity(
    @PrimaryKey val id: String,
    val tenantId: String,
    val companyId: String,
    val orderNumber: String,
    val customerName: String,
    val status: String,
    val fulfillmentStatus: String,
    val trackingNumber: String?,
    val carrierName: String?,
    val currency: String,
    val totalAmount: Double,
    val orderDate: String,
    val syncedAtMillis: Long
)

@Entity(
    tableName = "sales_invoices",
    indices = [Index("tenantId", "companyId")]
)
data class SalesInvoiceEntity(
    @PrimaryKey val id: String,
    val tenantId: String,
    val companyId: String,
    val customerId: String,
    val customerName: String,
    val invoiceNumber: String,
    val status: String,
    val currency: String,
    val totalAmount: Double,
    val paidAmount: Double,
    val balanceAmount: Double,
    val dueDate: String
)

@Entity(
    tableName = "sales_payments",
    indices = [Index("tenantId", "companyId")]
)
data class SalesPaymentEntity(
    @PrimaryKey val id: String,
    val tenantId: String,
    val companyId: String,
    val branchId: String?,
    val customerId: String,
    val customerName: String,
    val paymentNumber: String,
    val paymentMethod: String,
    val currency: String,
    val amount: Double,
    val status: String,
    val referenceNumber: String?,
    val paymentDate: String,
    val idempotencyKey: String?,
    val syncStatus: SyncStatus = SyncStatus.CONFIRMED,
    val syncError: String? = null
)

@Entity(
    tableName = "products_cache",
    indices = [Index("tenantId", "companyId")]
)
data class ProductEntity(
    @PrimaryKey val id: String,
    val tenantId: String,
    val companyId: String,
    val sku: String,
    val barcode: String?,
    val name: String,
    val itemType: String,
    val sellingPrice: Double,
    val costPrice: Double,
    val reorderLevel: Double,
    val categoryName: String?,
    val brandName: String?,
    val syncedAtMillis: Long
)

@Entity(
    tableName = "stock_balances_cache",
    indices = [Index("tenantId", "companyId")]
)
data class StockBalanceEntity(
    @PrimaryKey val id: String,
    val tenantId: String,
    val companyId: String,
    val warehouseId: String,
    val warehouseName: String,
    val warehouseCode: String,
    val productId: String,
    val productSku: String,
    val productName: String,
    val quantityOnHand: Double,
    val quantityReserved: Double,
    val availableQuantity: Double,
    val averageCost: Double,
    val reorderLevel: Double,
    val syncedAtMillis: Long
)

@Entity(
    tableName = "notifications_cache",
    indices = [Index("tenantId")]
)
data class NotificationItemEntity(
    @PrimaryKey val id: String,
    val tenantId: String,
    val companyId: String?,
    val category: String,
    val eventType: String,
    val title: String,
    val message: String,
    val resourceType: String?,
    val resourceId: String?,
    val isRead: Boolean,
    val createdAt: String,
    val syncStatus: SyncStatus = SyncStatus.CONFIRMED
)

@Entity(
    tableName = "approvals_cache",
    indices = [Index("tenantId", "companyId")]
)
data class ApprovalItemEntity(
    @PrimaryKey val id: String,
    val tenantId: String,
    val companyId: String,
    val approvalKind: String, // WORKFLOW | AI_PROPOSAL | SALES_QUOTATION
    val referenceNumber: String,
    val title: String,
    val subtitle: String,
    val requiredPermission: String,
    val status: String,
    val createdAt: String,
    val syncStatus: SyncStatus = SyncStatus.CONFIRMED,
    val syncError: String? = null
)

@Entity(
    tableName = "ai_messages_cache",
    indices = [Index("tenantId")]
)
data class AiChatMessageEntity(
    @PrimaryKey val id: String,
    val tenantId: String,
    val companyId: String?,
    val question: String,
    val answerText: String,
    val provider: String,
    val modelName: String,
    val redactionCount: Int,
    val toolsSummary: String,
    val totalTokens: Int,
    val verifiedMetricsJson: String?,
    val createdAtMillis: Long
)

/**
 * Durable offline-first outbox mutation queue processed sequentially with exponential backoff
 * and idempotency keys by WorkManager + SyncEngine.
 */
@Entity(
    tableName = "sync_queue",
    indices = [Index("status", "nextAttemptAtMillis"), Index("tenantId")]
)
data class SyncOperationEntity(
    @PrimaryKey val id: String,
    val tenantId: String,
    val companyId: String,
    val branchId: String?,
    val entityType: String,
    val localEntityId: String,
    val operationType: String, // CREATE | UPDATE | TRANSITION
    val idempotencyKey: String,
    val payloadJson: String,
    val baseServerUpdatedAt: String? = null,
    val status: SyncStatus = SyncStatus.PENDING_SYNC,
    val attemptCount: Int = 0,
    val maxAttempts: Int = 5,
    val nextAttemptAtMillis: Long = 0L,
    val lastHttpCode: Int? = null,
    val lastErrorMessage: String? = null,
    val conflictServerJson: String? = null,
    val createdAtMillis: Long,
    val updatedAtMillis: Long
)
