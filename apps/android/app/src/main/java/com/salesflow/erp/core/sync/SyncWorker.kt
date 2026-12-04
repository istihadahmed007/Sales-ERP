package com.salesflow.erp.core.sync

import android.content.Context
import androidx.work.*
import com.salesflow.erp.SalesFlowApp
import java.util.concurrent.TimeUnit

class SyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val container = (applicationContext as? SalesFlowApp)?.container
            ?: return Result.failure()

        if (!container.sessionStore.current().isAuthenticated) {
            return Result.success()
        }

        val outcome = container.syncEngine.processPendingQueue()
        return if (outcome.retryScheduledCount > 0) {
            Result.retry()
        } else {
            Result.success()
        }
    }
}

class WorkManagerSyncScheduler(private val context: Context) : SyncScheduler {

    override fun scheduleImmediateSync() {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        val request = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(constraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 10, TimeUnit.SECONDS)
            .build()

        WorkManager.getInstance(context).enqueueUniqueWork(
            UNIQUE_IMMEDIATE_SYNC,
            ExistingWorkPolicy.REPLACE,
            request
        )
    }

    override fun schedulePeriodicSync() {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        val periodic = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
            .setConstraints(constraints)
            .build()

        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            UNIQUE_PERIODIC_SYNC,
            ExistingPeriodicWorkPolicy.KEEP,
            periodic
        )
    }

    companion object {
        private const val UNIQUE_IMMEDIATE_SYNC = "salesflow_immediate_outbox_sync"
        private const val UNIQUE_PERIODIC_SYNC = "salesflow_periodic_outbox_sync"
    }
}
