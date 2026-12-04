package com.salesflow.erp.core.model

import kotlinx.serialization.Serializable

@Serializable
data class ApiMeta(
    val requestId: String,
    val timestamp: String,
    val version: String
)

@Serializable
data class PaginationMeta(
    val page: Int,
    val limit: Int,
    val total: Int,
    val totalPages: Int
)

@Serializable
data class ApiSuccessEnvelope<T>(
    val success: Boolean,
    val data: T,
    val meta: ApiMeta,
    val pagination: PaginationMeta? = null
)

@Serializable
data class ApiErrorDetail(
    val field: String? = null,
    val message: String,
    val code: String? = null
)

@Serializable
data class ApiErrorBody(
    val code: String,
    val message: String,
    val statusCode: Int,
    val details: List<ApiErrorDetail> = emptyList()
)

@Serializable
data class ApiErrorEnvelope(
    val success: Boolean = false,
    val error: ApiErrorBody,
    val meta: ApiMeta? = null
)

@Serializable
data class SystemInfoDto(
    val name: String,
    val version: String,
    val environment: String,
    val apiVersion: String,
    val workerEnabled: Boolean,
    val timestamp: String,
    val uptimeSeconds: Long
)

@Serializable
data class HealthCheckDto(
    val status: String
)
