package com.salesflow.erp

import android.app.Application
import androidx.work.Configuration
import com.salesflow.erp.core.config.AppEnvironmentConfig
import com.salesflow.erp.core.database.SalesFlowDatabase
import com.salesflow.erp.core.network.NetworkClientFactory
import com.salesflow.erp.core.network.SalesFlowApiClient
import com.salesflow.erp.core.network.SalesFlowRetrofitApi
import com.salesflow.erp.core.storage.DataStoreSessionStore
import com.salesflow.erp.core.storage.SessionStore
import com.salesflow.erp.core.sync.AndroidConnectivityMonitor
import com.salesflow.erp.core.sync.SyncEngine
import com.salesflow.erp.core.sync.SyncScheduler
import com.salesflow.erp.core.sync.WorkManagerSyncScheduler
import com.salesflow.erp.data.repository.ApprovalsAndAiRepository
import com.salesflow.erp.data.repository.AuthAndWorkspaceRepository
import com.salesflow.erp.data.repository.CrmRepository
import com.salesflow.erp.data.repository.SalesAndCatalogRepository
import com.salesflow.erp.fcm.NotificationChannels

class AppContainer(application: Application) {
    val envConfig = AppEnvironmentConfig(
        apiBaseUrl = BuildConfig.API_BASE_URL,
        environment = BuildConfig.APP_ENV,
        versionName = BuildConfig.VERSION_NAME
    )

    val sessionStore: SessionStore = DataStoreSessionStore(application)
    val database: SalesFlowDatabase = SalesFlowDatabase.create(application)
    val connectivityMonitor = AndroidConnectivityMonitor(application)
    val syncScheduler: SyncScheduler = WorkManagerSyncScheduler(application)

    val api: SalesFlowRetrofitApi = NetworkClientFactory.createRetrofitApi(
        config = envConfig,
        sessionStore = sessionStore,
        enableDebugLogging = BuildConfig.DEBUG
    )

    val apiClient = SalesFlowApiClient(envConfig, api)

    val syncEngine = SyncEngine(
        api = api,
        syncQueueDao = database.syncQueueDao(),
        crmDao = database.crmDao(),
        salesDao = database.salesAndInventoryDao(),
        notificationsDao = database.notificationsAndAiDao(),
        connectivity = connectivityMonitor
    )

    val authAndWorkspaceRepository = AuthAndWorkspaceRepository(
        api = api,
        sessionStore = sessionStore,
        workspaceDao = database.workspaceDao()
    )

    val crmRepository = CrmRepository(
        api = api,
        crmDao = database.crmDao(),
        syncQueueDao = database.syncQueueDao(),
        syncEngine = syncEngine,
        syncScheduler = syncScheduler,
        connectivity = connectivityMonitor
    )

    val salesAndCatalogRepository = SalesAndCatalogRepository(
        api = api,
        salesDao = database.salesAndInventoryDao(),
        syncQueueDao = database.syncQueueDao(),
        syncEngine = syncEngine,
        syncScheduler = syncScheduler,
        connectivity = connectivityMonitor
    )

    val approvalsRepository = ApprovalsAndAiRepository(
        api = api,
        notificationsDao = database.notificationsAndAiDao(),
        syncQueueDao = database.syncQueueDao(),
        syncEngine = syncEngine,
        syncScheduler = syncScheduler,
        connectivity = connectivityMonitor
    )

    init {
        connectivityMonitor.onNetworkRestored = {
            syncScheduler.scheduleImmediateSync()
        }
    }
}

class SalesFlowApp : Application(), Configuration.Provider {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        NotificationChannels.ensureChannels(this)
        container = AppContainer(this)
        container.syncScheduler.schedulePeriodicSync()
    }

    override val workManagerConfiguration: Configuration
        get() = Configuration.Builder()
            .setMinimumLoggingLevel(android.util.Log.INFO)
            .build()
}
