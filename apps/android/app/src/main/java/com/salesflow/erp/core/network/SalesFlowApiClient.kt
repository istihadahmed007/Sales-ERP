package com.salesflow.erp.core.network

import com.salesflow.erp.core.config.AppEnvironmentConfig
import com.salesflow.erp.core.model.HealthCheckDto
import com.salesflow.erp.core.model.SystemInfoDto
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Facade wrapping Retrofit API calls for health/connectivity diagnostics alongside config access.
 */
class SalesFlowApiClient(
    val config: AppEnvironmentConfig,
    val api: SalesFlowRetrofitApi
) {
    suspend fun fetchHealthStatus(): Result<HealthCheckDto> = withContext(Dispatchers.IO) {
        runCatching { api.getHealth() }.recoverCatching { throw NetworkClientFactory.parseException(it) }
    }

    suspend fun fetchSystemInfo(): Result<SystemInfoDto> = withContext(Dispatchers.IO) {
        runCatching { api.getSystemInfo().data }
            .recoverCatching { throw NetworkClientFactory.parseException(it) }
    }
}
