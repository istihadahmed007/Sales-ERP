package com.salesflow.erp.core.sync

import com.salesflow.erp.core.database.SyncStatus
import com.salesflow.erp.core.network.ApiHttpException
import java.io.IOException
import kotlin.math.min
import kotlin.math.pow

data class RetryDecision(
    val nextStatus: SyncStatus,
    val nextAttemptCount: Int,
    val nextAttemptAtMillis: Long,
    val httpCode: Int?,
    val errorMessage: String
)

/**
 * Pure exponential-backoff retry and error classification policy.
 * Distinguishes retryable transient failures from permanent RBAC/validation failures and 409 conflicts.
 */
object SyncRetryPolicy {

    fun computeBackoffMillis(attemptNumber: Int, jitterMillis: Long = 0L): Long {
        val clampedAttempt = attemptNumber.coerceIn(1, 8)
        val baseSeconds = min(300.0, 5.0 * 2.0.pow((clampedAttempt - 1).toDouble()))
        return (baseSeconds * 1000L).toLong() + jitterMillis.coerceAtLeast(0L)
    }

    fun evaluateFailure(
        throwable: Throwable,
        currentAttemptCount: Int,
        maxAttempts: Int,
        nowMillis: Long,
        jitterMillis: Long = 500L
    ): RetryDecision {
        val nextAttempt = currentAttemptCount + 1

        if (throwable is ApiHttpException) {
            if (throwable.isConflict) {
                return RetryDecision(
                    nextStatus = SyncStatus.CONFLICT,
                    nextAttemptCount = nextAttempt,
                    nextAttemptAtMillis = nowMillis,
                    httpCode = throwable.statusCode,
                    errorMessage = "Server version conflict (${throwable.errorCode}): ${throwable.message}"
                )
            }
            if (throwable.isPermanentClientError) {
                return RetryDecision(
                    nextStatus = SyncStatus.FAILED,
                    nextAttemptCount = nextAttempt,
                    nextAttemptAtMillis = nowMillis,
                    httpCode = throwable.statusCode,
                    errorMessage = "${throwable.errorCode} (${throwable.statusCode}): ${throwable.message}"
                )
            }
        }

        val retryable = (throwable is ApiHttpException && throwable.isRetryable) ||
            throwable is IOException

        if (!retryable || nextAttempt >= maxAttempts) {
            return RetryDecision(
                nextStatus = SyncStatus.FAILED,
                nextAttemptCount = nextAttempt,
                nextAttemptAtMillis = nowMillis,
                httpCode = (throwable as? ApiHttpException)?.statusCode,
                errorMessage = throwable.message ?: "Sync failed after $nextAttempt attempt(s)"
            )
        }

        return RetryDecision(
            nextStatus = SyncStatus.PENDING_SYNC,
            nextAttemptCount = nextAttempt,
            nextAttemptAtMillis = nowMillis + computeBackoffMillis(nextAttempt, jitterMillis),
            httpCode = (throwable as? ApiHttpException)?.statusCode,
            errorMessage = "Retry #$nextAttempt scheduled: ${throwable.message ?: "Network unavailable"}"
        )
    }
}
