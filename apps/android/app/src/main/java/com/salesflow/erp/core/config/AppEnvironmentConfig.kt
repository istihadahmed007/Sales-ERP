package com.salesflow.erp.core.config

data class AppEnvironmentConfig(
    val apiBaseUrl: String,
    val environment: String,
    val versionName: String,
    val apiVersion: String = "v1"
) {
    fun versionedEndpoint(path: String): String {
        val cleanBase = apiBaseUrl.trimEnd('/')
        val cleanPath = path.trimStart('/')
        return "$cleanBase/$apiVersion/$cleanPath"
    }

    fun healthEndpoint(): String {
        return "${apiBaseUrl.trimEnd('/')}/health"
    }
}
