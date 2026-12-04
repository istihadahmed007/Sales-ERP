package com.salesflow.erp.core.network

import com.salesflow.erp.core.config.AppEnvironmentConfig
import com.salesflow.erp.core.model.ApiErrorEnvelope
import com.salesflow.erp.core.model.ApiSuccessEnvelope
import com.salesflow.erp.core.model.AuthTokenPairDto
import com.salesflow.erp.core.model.RefreshTokenRequest
import com.salesflow.erp.core.storage.SessionStore
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit

class ApiHttpException(
    val statusCode: Int,
    val errorCode: String,
    override val message: String
) : IOException(message) {
    val isConflict: Boolean get() = statusCode == 409
    val isForbiddenOrUnauthorized: Boolean get() = statusCode == 401 || statusCode == 403
    val isPermanentClientError: Boolean get() = statusCode in 400..499 && statusCode != 408 && statusCode != 429 && statusCode != 409
    val isRetryable: Boolean get() = statusCode == 408 || statusCode == 429 || statusCode >= 500
}

object NetworkClientFactory {

    val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        explicitNulls = false
    }

    fun parseException(throwable: Throwable): Throwable {
        if (throwable is HttpException) {
            val code = throwable.code()
            val errorBody = throwable.response()?.errorBody()?.string()
            val parsed = errorBody?.let {
                runCatching { json.decodeFromString(ApiErrorEnvelope.serializer(), it) }.getOrNull()
            }
            return ApiHttpException(
                statusCode = code,
                errorCode = parsed?.error?.code ?: "HTTP_$code",
                message = parsed?.error?.message ?: throwable.message()
            )
        }
        return throwable
    }

    fun createRetrofitApi(
        config: AppEnvironmentConfig,
        sessionStore: SessionStore,
        enableDebugLogging: Boolean = false
    ): SalesFlowRetrofitApi {
        val baseClient = OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(25, TimeUnit.SECONDS)
            .build()

        val refreshLock = Any()

        val authInterceptor = Interceptor { chain ->
            val currentSession = runBlocking { sessionStore.current() }
            val original = chain.request()
            val builder = original.newBuilder()
                .header("x-request-id", UUID.randomUUID().toString())

            val urlPath = original.url.encodedPath
            val isAuthPublic = urlPath.endsWith("/auth/login") ||
                urlPath.endsWith("/auth/refresh") ||
                urlPath.endsWith("/auth/oauth/google/id-token")

            if (!isAuthPublic && !currentSession.accessToken.isNullOrBlank()) {
                builder.header("Authorization", "Bearer ${currentSession.accessToken}")
            }
            chain.proceed(builder.build())
        }

        val tokenRefreshAuthenticator = Authenticator { _, response ->
            val urlPath = response.request.url.encodedPath
            if (urlPath.endsWith("/auth/login") || urlPath.endsWith("/auth/refresh")) {
                return@Authenticator null
            }
            if (responseCount(response) >= 2) {
                return@Authenticator null
            }

            synchronized(refreshLock) {
                val state = runBlocking { sessionStore.current() }
                val latestAccess = state.accessToken
                val attemptedHeader = response.request.header("Authorization")

                // Another thread already refreshed the token cleanly
                if (!latestAccess.isNullOrBlank() && attemptedHeader != "Bearer $latestAccess") {
                    return@synchronized response.request.newBuilder()
                        .header("Authorization", "Bearer $latestAccess")
                        .build()
                }

                val refreshToken = state.refreshToken ?: return@synchronized null
                val payload = json.encodeToString(
                    RefreshTokenRequest.serializer(),
                    RefreshTokenRequest(refreshToken)
                )
                val refreshReq = Request.Builder()
                    .url(config.versionedEndpoint("auth/refresh"))
                    .header("x-request-id", UUID.randomUUID().toString())
                    .post(payload.toRequestBody("application/json; charset=utf-8".toMediaType()))
                    .build()

                val refreshResp = runCatching { baseClient.newCall(refreshReq).execute() }.getOrNull()
                    ?: return@synchronized null

                refreshResp.use { resp ->
                    if (!resp.isSuccessful) {
                        runBlocking { sessionStore.clearSession() }
                        return@synchronized null
                    }
                    val bodyStr = resp.body?.string() ?: return@synchronized null
                    val parsed = runCatching {
                        json.decodeFromString(
                            ApiSuccessEnvelope.serializer(AuthTokenPairDto.serializer()),
                            bodyStr
                        )
                    }.getOrNull() ?: return@synchronized null

                    runBlocking {
                        sessionStore.updateTokens(
                            accessToken = parsed.data.accessToken,
                            refreshToken = parsed.data.refreshToken
                        )
                    }

                    return@synchronized response.request.newBuilder()
                        .header("Authorization", "Bearer ${parsed.data.accessToken}")
                        .build()
                }
            }
        }

        val okHttpBuilder = OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(25, TimeUnit.SECONDS)
            .addInterceptor(authInterceptor)
            .authenticator(tokenRefreshAuthenticator)

        if (enableDebugLogging) {
            val logging = HttpLoggingInterceptor().apply {
                level = HttpLoggingInterceptor.Level.BASIC
                redactHeader("Authorization")
            }
            okHttpBuilder.addInterceptor(logging)
        }

        val normalizedBase = "${config.apiBaseUrl.trimEnd('/')}/"
        return Retrofit.Builder()
            .baseUrl(normalizedBase)
            .client(okHttpBuilder.build())
            .addConverterFactory(json.asConverterFactory("application/json; charset=utf-8".toMediaType()))
            .build()
            .create(SalesFlowRetrofitApi::class.java)
    }

    private fun responseCount(response: Response): Int {
        var result = 1
        var prior = response.priorResponse
        while (prior != null) {
            result++
            prior = prior.priorResponse
        }
        return result
    }
}
