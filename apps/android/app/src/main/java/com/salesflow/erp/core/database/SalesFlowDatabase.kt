package com.salesflow.erp.core.database

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.TypeConverters

@Database(
    entities = [
        WorkspaceTenantEntity::class,
        WorkspaceCompanyEntity::class,
        WorkspaceBranchEntity::class,
        WorkspaceAccessEntity::class,
        DashboardSummaryEntity::class,
        CrmPartyEntity::class,
        CrmLeadEntity::class,
        CrmActivityEntity::class,
        CrmTaskEntity::class,
        SalesOrderEntity::class,
        SalesInvoiceEntity::class,
        SalesPaymentEntity::class,
        ProductEntity::class,
        StockBalanceEntity::class,
        NotificationItemEntity::class,
        ApprovalItemEntity::class,
        AiChatMessageEntity::class,
        SyncOperationEntity::class
    ],
    version = 1,
    exportSchema = true
)
@TypeConverters(SalesFlowTypeConverters::class)
abstract class SalesFlowDatabase : RoomDatabase() {
    abstract fun workspaceDao(): WorkspaceDao
    abstract fun crmDao(): CrmDao
    abstract fun salesAndInventoryDao(): SalesAndInventoryDao
    abstract fun notificationsAndAiDao(): NotificationsAndAiDao
    abstract fun syncQueueDao(): SyncQueueDao

    companion object {
        fun create(context: Context): SalesFlowDatabase {
            return Room.databaseBuilder(
                context.applicationContext,
                SalesFlowDatabase::class.java,
                "salesflow_erp_offline.db"
            )
                .fallbackToDestructiveMigration()
                .build()
        }
    }
}
