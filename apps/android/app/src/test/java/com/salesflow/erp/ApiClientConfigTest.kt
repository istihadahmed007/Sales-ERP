package com.salesflow.erp

import com.salesflow.erp.core.config.AppEnvironmentConfig
import org.junit.Assert.assertEquals
import org.junit.Test

class ApiClientConfigTest {
    @Test
    fun buildsVersionedAndHealthEndpointsCorrectly() {
        val config = AppEnvironmentConfig(
            apiBaseUrl = "http://10.0.2.2:4000/api/",
            environment = "development",
            versionName = "0.1.0-dev"
        )

        assertEquals("http://10.0.2.2:4000/api/health", config.healthEndpoint())
        assertEquals("http://10.0.2.2:4000/api/v1/system/info", config.versionedEndpoint("/system/info"))
    }
}
