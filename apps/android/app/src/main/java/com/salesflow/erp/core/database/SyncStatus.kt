package com.salesflow.erp.core.database

import androidx.room.TypeConverter

/**
 * Explicit lifecycle state for offline-first records and pending mutations.
 * Pending records are NEVER treated as confirmed until server confirmation arrives.
 */
enum class SyncStatus {
    CONFIRMED,
    OFFLINE,
    PENDING_SYNC,
    SYNCING,
    FAILED,
    CONFLICT;

    val isUnsynced: Boolean
        get() = this != CONFIRMED
}

object SyncEntityTypes {
    const val PARTY = "PARTY"
    const val LEAD = "LEAD"
    const val LEAD_STAGE = "LEAD_STAGE"
    const val LEAD_CONVERT = "LEAD_CONVERT"
    const val FOLLOWUP_ACTIVITY = "FOLLOWUP_ACTIVITY"
    const val TASK = "TASK"
    const val TASK_COMPLETE = "TASK_COMPLETE"
    const val PAYMENT_SUBMISSION = "PAYMENT_SUBMISSION"
    const val APPROVAL_DECISION = "APPROVAL_DECISION"
    const val WORKFLOW_APPROVAL = "WORKFLOW_APPROVAL"
    const val AI_PROPOSAL_DECISION = "AI_PROPOSAL_DECISION"
    const val QUOTATION_DECISION = "QUOTATION_DECISION"
    const val NOTIFICATION_READ = "NOTIFICATION_READ"
}

class SalesFlowTypeConverters {
    @TypeConverter
    fun fromSyncStatus(status: SyncStatus): String = status.name

    @TypeConverter
    fun toSyncStatus(value: String): SyncStatus =
        runCatching { SyncStatus.valueOf(value) }.getOrDefault(SyncStatus.OFFLINE)
}
