package com.salesflow.erp.core.database

import androidx.room.*
import kotlinx.coroutines.flow.Flow

@Dao
interface WorkspaceDao {
    @Query("SELECT * FROM workspace_tenants ORDER BY name ASC")
    fun observeTenants(): Flow<List<WorkspaceTenantEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertTenants(items: List<WorkspaceTenantEntity>)

    @Query("DELETE FROM workspace_tenants")
    suspend fun clearTenants()

    @Transaction
    suspend fun replaceTenants(items: List<WorkspaceTenantEntity>) {
        clearTenants()
        insertTenants(items)
    }

    @Query("SELECT * FROM workspace_companies WHERE tenantId = :tenantId ORDER BY displayName ASC")
    fun observeCompanies(tenantId: String): Flow<List<WorkspaceCompanyEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertCompanies(items: List<WorkspaceCompanyEntity>)

    @Query("DELETE FROM workspace_companies WHERE tenantId = :tenantId")
    suspend fun clearCompanies(tenantId: String)

    @Transaction
    suspend fun replaceCompanies(tenantId: String, items: List<WorkspaceCompanyEntity>) {
        clearCompanies(tenantId)
        insertCompanies(items)
    }

    @Query("SELECT * FROM workspace_branches WHERE companyId = :companyId ORDER BY name ASC")
    fun observeBranches(companyId: String): Flow<List<WorkspaceBranchEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertBranches(items: List<WorkspaceBranchEntity>)

    @Query("DELETE FROM workspace_branches WHERE companyId = :companyId")
    suspend fun clearBranches(companyId: String)

    @Transaction
    suspend fun replaceBranches(companyId: String, items: List<WorkspaceBranchEntity>) {
        clearBranches(companyId)
        insertBranches(items)
    }

    @Query("SELECT * FROM workspace_access_cache WHERE tenantId = :tenantId")
    fun observeAccess(tenantId: String): Flow<WorkspaceAccessEntity?>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun saveAccess(access: WorkspaceAccessEntity)

    @Query("SELECT * FROM dashboard_summary_cache WHERE cacheKey = :cacheKey")
    fun observeDashboardSummary(cacheKey: String): Flow<DashboardSummaryEntity?>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun saveDashboardSummary(summary: DashboardSummaryEntity)
}

@Dao
interface CrmDao {
    @Query("SELECT * FROM crm_parties WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) ORDER BY CASE WHEN syncStatus = 'CONFIRMED' THEN 1 ELSE 0 END ASC, name ASC")
    fun observeParties(tenantId: String, companyId: String?): Flow<List<CrmPartyEntity>>

    @Query("SELECT * FROM crm_parties WHERE id = :id LIMIT 1")
    suspend fun getPartyById(id: String): CrmPartyEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertParty(item: CrmPartyEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertParties(items: List<CrmPartyEntity>)

    @Query("DELETE FROM crm_parties WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) AND syncStatus = 'CONFIRMED'")
    suspend fun deleteConfirmedParties(tenantId: String, companyId: String?)

    @Query("DELETE FROM crm_parties WHERE id = :id")
    suspend fun deletePartyById(id: String)

    @Transaction
    suspend fun replaceConfirmedParties(tenantId: String, companyId: String?, items: List<CrmPartyEntity>) {
        deleteConfirmedParties(tenantId, companyId)
        upsertParties(items)
    }

    @Query("SELECT * FROM crm_leads WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) ORDER BY CASE WHEN syncStatus = 'CONFIRMED' THEN 1 ELSE 0 END ASC, updatedAt DESC")
    fun observeLeads(tenantId: String, companyId: String?): Flow<List<CrmLeadEntity>>

    @Query("SELECT * FROM crm_leads WHERE id = :id LIMIT 1")
    suspend fun getLeadById(id: String): CrmLeadEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertLead(item: CrmLeadEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertLeads(items: List<CrmLeadEntity>)

    @Query("DELETE FROM crm_leads WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) AND syncStatus = 'CONFIRMED'")
    suspend fun deleteConfirmedLeads(tenantId: String, companyId: String?)

    @Query("DELETE FROM crm_leads WHERE id = :id")
    suspend fun deleteLeadById(id: String)

    @Transaction
    suspend fun replaceConfirmedLeads(tenantId: String, companyId: String?, items: List<CrmLeadEntity>) {
        deleteConfirmedLeads(tenantId, companyId)
        upsertLeads(items)
    }

    @Query("SELECT * FROM crm_activities WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) ORDER BY CASE WHEN syncStatus = 'CONFIRMED' THEN 1 ELSE 0 END ASC, createdAt DESC")
    fun observeActivities(tenantId: String, companyId: String?): Flow<List<CrmActivityEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertActivity(item: CrmActivityEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertActivities(items: List<CrmActivityEntity>)

    @Query("DELETE FROM crm_activities WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) AND syncStatus = 'CONFIRMED'")
    suspend fun deleteConfirmedActivities(tenantId: String, companyId: String?)

    @Query("DELETE FROM crm_activities WHERE id = :id")
    suspend fun deleteActivityById(id: String)

    @Transaction
    suspend fun replaceConfirmedActivities(tenantId: String, companyId: String?, items: List<CrmActivityEntity>) {
        deleteConfirmedActivities(tenantId, companyId)
        upsertActivities(items)
    }

    @Query("SELECT * FROM crm_tasks WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) ORDER BY CASE WHEN syncStatus = 'CONFIRMED' THEN 1 ELSE 0 END ASC, dueAt ASC")
    fun observeTasks(tenantId: String, companyId: String?): Flow<List<CrmTaskEntity>>

    @Query("SELECT * FROM crm_tasks WHERE id = :id LIMIT 1")
    suspend fun getTaskById(id: String): CrmTaskEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertTask(item: CrmTaskEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertTasks(items: List<CrmTaskEntity>)

    @Query("DELETE FROM crm_tasks WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) AND syncStatus = 'CONFIRMED'")
    suspend fun deleteConfirmedTasks(tenantId: String, companyId: String?)

    @Query("DELETE FROM crm_tasks WHERE id = :id")
    suspend fun deleteTaskById(id: String)

    @Transaction
    suspend fun replaceConfirmedTasks(tenantId: String, companyId: String?, items: List<CrmTaskEntity>) {
        deleteConfirmedTasks(tenantId, companyId)
        upsertTasks(items)
    }
}

@Dao
interface SalesAndInventoryDao {
    @Query("SELECT * FROM sales_orders WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) ORDER BY orderDate DESC")
    fun observeOrders(tenantId: String, companyId: String?): Flow<List<SalesOrderEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertOrders(items: List<SalesOrderEntity>)

    @Query("DELETE FROM sales_orders WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId)")
    suspend fun deleteOrdersForScope(tenantId: String, companyId: String?)

    @Transaction
    suspend fun replaceOrders(tenantId: String, companyId: String?, items: List<SalesOrderEntity>) {
        deleteOrdersForScope(tenantId, companyId)
        upsertOrders(items)
    }

    @Query("SELECT * FROM sales_invoices WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) ORDER BY dueDate ASC")
    fun observeInvoices(tenantId: String, companyId: String?): Flow<List<SalesInvoiceEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertInvoices(items: List<SalesInvoiceEntity>)

    @Query("DELETE FROM sales_invoices WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId)")
    suspend fun deleteInvoicesForScope(tenantId: String, companyId: String?)

    @Transaction
    suspend fun replaceInvoices(tenantId: String, companyId: String?, items: List<SalesInvoiceEntity>) {
        deleteInvoicesForScope(tenantId, companyId)
        upsertInvoices(items)
    }

    @Query("SELECT * FROM sales_payments WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) ORDER BY CASE WHEN syncStatus = 'CONFIRMED' THEN 1 ELSE 0 END ASC, paymentDate DESC")
    fun observePayments(tenantId: String, companyId: String?): Flow<List<SalesPaymentEntity>>

    @Query("SELECT * FROM sales_payments WHERE id = :id LIMIT 1")
    suspend fun getPaymentById(id: String): SalesPaymentEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertPayment(item: SalesPaymentEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertPayments(items: List<SalesPaymentEntity>)

    @Query("DELETE FROM sales_payments WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) AND syncStatus = 'CONFIRMED'")
    suspend fun deleteConfirmedPayments(tenantId: String, companyId: String?)

    @Query("DELETE FROM sales_payments WHERE id = :id")
    suspend fun deletePaymentById(id: String)

    @Transaction
    suspend fun replaceConfirmedPayments(tenantId: String, companyId: String?, items: List<SalesPaymentEntity>) {
        deleteConfirmedPayments(tenantId, companyId)
        upsertPayments(items)
    }

    @Query("SELECT * FROM products_cache WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) ORDER BY name ASC")
    fun observeProducts(tenantId: String, companyId: String?): Flow<List<ProductEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertProducts(items: List<ProductEntity>)

    @Query("DELETE FROM products_cache WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId)")
    suspend fun deleteProductsForScope(tenantId: String, companyId: String?)

    @Transaction
    suspend fun replaceProducts(tenantId: String, companyId: String?, items: List<ProductEntity>) {
        deleteProductsForScope(tenantId, companyId)
        upsertProducts(items)
    }

    @Query("SELECT * FROM stock_balances_cache WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) ORDER BY productName ASC")
    fun observeStockBalances(tenantId: String, companyId: String?): Flow<List<StockBalanceEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertStockBalances(items: List<StockBalanceEntity>)

    @Query("DELETE FROM stock_balances_cache WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId)")
    suspend fun deleteStockForScope(tenantId: String, companyId: String?)

    @Transaction
    suspend fun replaceStockBalances(tenantId: String, companyId: String?, items: List<StockBalanceEntity>) {
        deleteStockForScope(tenantId, companyId)
        upsertStockBalances(items)
    }
}

@Dao
interface NotificationsAndAiDao {
    @Query("SELECT * FROM notifications_cache WHERE tenantId = :tenantId ORDER BY createdAt DESC")
    fun observeNotifications(tenantId: String): Flow<List<NotificationItemEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertNotifications(items: List<NotificationItemEntity>)

    @Query("UPDATE notifications_cache SET isRead = 1, syncStatus = :syncStatus WHERE id = :id")
    suspend fun markNotificationReadLocal(id: String, syncStatus: SyncStatus)

    @Query("DELETE FROM notifications_cache WHERE tenantId = :tenantId AND syncStatus = 'CONFIRMED'")
    suspend fun deleteConfirmedNotifications(tenantId: String)

    @Transaction
    suspend fun replaceConfirmedNotifications(tenantId: String, items: List<NotificationItemEntity>) {
        deleteConfirmedNotifications(tenantId)
        upsertNotifications(items)
    }

    @Query("SELECT * FROM approvals_cache WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) ORDER BY CASE WHEN status = 'PENDING' THEN 0 ELSE 1 END ASC, createdAt DESC")
    fun observeApprovals(tenantId: String, companyId: String?): Flow<List<ApprovalItemEntity>>

    @Query("SELECT * FROM approvals_cache WHERE id = :id LIMIT 1")
    suspend fun getApprovalById(id: String): ApprovalItemEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertApproval(item: ApprovalItemEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertApprovals(items: List<ApprovalItemEntity>)

    @Query("DELETE FROM approvals_cache WHERE tenantId = :tenantId AND (:companyId IS NULL OR companyId = :companyId) AND syncStatus = 'CONFIRMED'")
    suspend fun deleteConfirmedApprovals(tenantId: String, companyId: String?)

    @Transaction
    suspend fun replaceConfirmedApprovals(tenantId: String, companyId: String?, items: List<ApprovalItemEntity>) {
        deleteConfirmedApprovals(tenantId, companyId)
        upsertApprovals(items)
    }

    @Query("SELECT * FROM ai_messages_cache WHERE tenantId = :tenantId ORDER BY createdAtMillis DESC")
    fun observeAiMessages(tenantId: String): Flow<List<AiChatMessageEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAiMessage(item: AiChatMessageEntity)
}

@Dao
interface SyncQueueDao {
    @Query("SELECT * FROM sync_queue WHERE tenantId = :tenantId ORDER BY createdAtMillis DESC")
    fun observeOperations(tenantId: String): Flow<List<SyncOperationEntity>>

    @Query("SELECT * FROM sync_queue ORDER BY createdAtMillis DESC")
    fun observeAllOperations(): Flow<List<SyncOperationEntity>>

    @Query("SELECT COUNT(*) FROM sync_queue WHERE status IN ('PENDING_SYNC', 'SYNCING', 'FAILED', 'CONFLICT', 'OFFLINE')")
    fun observeActiveQueueCount(): Flow<Int>

    @Query("SELECT * FROM sync_queue WHERE status IN ('PENDING_SYNC', 'FAILED') AND attemptCount < maxAttempts AND nextAttemptAtMillis <= :nowMillis ORDER BY createdAtMillis ASC")
    suspend fun listDueOperations(nowMillis: Long): List<SyncOperationEntity>

    @Query("SELECT * FROM sync_queue WHERE id = :id LIMIT 1")
    suspend fun getById(id: String): SyncOperationEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(op: SyncOperationEntity)

    @Query("DELETE FROM sync_queue WHERE id = :id")
    suspend fun deleteById(id: String)

    @Query("DELETE FROM sync_queue WHERE status = 'CONFIRMED'")
    suspend fun pruneConfirmed()
}
