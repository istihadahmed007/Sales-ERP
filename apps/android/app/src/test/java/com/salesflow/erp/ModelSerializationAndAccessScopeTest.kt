package com.salesflow.erp

import com.salesflow.erp.core.database.SyncStatus
import com.salesflow.erp.core.model.*
import com.salesflow.erp.core.network.ApiHttpException
import com.salesflow.erp.core.network.NetworkClientFactory
import com.salesflow.erp.core.sync.SyncRetryPolicy
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException

class ModelSerializationAndAccessScopeTest {

    @Serializable
    private data class PriceWrapper(
        @Serializable(with = FlexibleDoubleSerializer::class)
        val amount: Double
    )

    @Test
    fun flexibleDoubleSerializerDecodesDecimalStringsAndNumbers() {
        val json = NetworkClientFactory.json

        val fromString = json.decodeFromString(PriceWrapper.serializer(), """{"amount":"1450.75"}""")
        val fromNumber = json.decodeFromString(PriceWrapper.serializer(), """{"amount":99.25}""")
        val fromInvalid = json.decodeFromString(PriceWrapper.serializer(), """{"amount":"N/A"}""")

        assertEquals(1450.75, fromString.amount, 0.0001)
        assertEquals(99.25, fromNumber.amount, 0.0001)
        assertEquals(0.0, fromInvalid.amount, 0.0001)
    }

    @Test
    fun accessScopeEvaluatesTenantCompanyAndBranchInheritance() {
        val scope = TenantAccessScopeDto(
            tenantId = "t1",
            membershipId = "m1",
            isOwner = false,
            maxRank = 60,
            tenantPermissions = listOf("notification:read"),
            companyPermissions = mapOf(
                "c1" to listOf("crm:dashboard:read", "sales:payment:manage")
            ),
            branchPermissions = mapOf(
                "b1" to listOf("inventory:stock:read")
            ),
            branchToCompany = mapOf(
                "b1" to "c1",
                "b2" to "c2"
            )
        )

        // Inherited from tenant
        assertTrue(scope.hasPermission("notification:read", companyId = "c2", branchId = "b2"))
        // Inherited from c1 down to branch b1
        assertTrue(scope.hasPermission("sales:payment:manage", companyId = "c1", branchId = "b1"))
        // Direct branch permission visible on b1 & parent company c1
        assertTrue(scope.hasPermission("inventory:stock:read", companyId = "c1", branchId = "b1"))
        // Denied on unrelated branch/company
        assertFalse(scope.hasPermission("sales:payment:manage", companyId = "c2", branchId = "b2"))
        assertFalse(scope.hasPermission("workflow:approve", companyId = "c1", branchId = "b1"))
        assertEquals("Branch Manager", scope.roleTierLabel())
    }

    @Test
    fun retryPolicyClassifiesConflictsPermanentErrorsAndExponentialBackoff() {
        val now = 1_000_000L

        assertEquals(5_000L, SyncRetryPolicy.computeBackoffMillis(1, jitterMillis = 0L))
        assertEquals(10_000L, SyncRetryPolicy.computeBackoffMillis(2, jitterMillis = 0L))
        assertEquals(20_000L, SyncRetryPolicy.computeBackoffMillis(3, jitterMillis = 0L))
        assertEquals(300_000L, SyncRetryPolicy.computeBackoffMillis(8, jitterMillis = 0L))

        val conflict = SyncRetryPolicy.evaluateFailure(
            throwable = ApiHttpException(409, "CONFLICT", "Stale state"),
            currentAttemptCount = 0,
            maxAttempts = 5,
            nowMillis = now,
            jitterMillis = 0L
        )
        assertEquals(SyncStatus.CONFLICT, conflict.nextStatus)

        val forbidden = SyncRetryPolicy.evaluateFailure(
            throwable = ApiHttpException(403, "FORBIDDEN", "Missing permission"),
            currentAttemptCount = 0,
            maxAttempts = 5,
            nowMillis = now,
            jitterMillis = 0L
        )
        assertEquals(SyncStatus.FAILED, forbidden.nextStatus)

        val transientIo = SyncRetryPolicy.evaluateFailure(
            throwable = IOException("Connection reset"),
            currentAttemptCount = 1,
            maxAttempts = 5,
            nowMillis = now,
            jitterMillis = 0L
        )
        assertEquals(SyncStatus.PENDING_SYNC, transientIo.nextStatus)
        assertEquals(2, transientIo.nextAttemptCount)
        assertEquals(now + 10_000L, transientIo.nextAttemptAtMillis)

        val exhausted = SyncRetryPolicy.evaluateFailure(
            throwable = ApiHttpException(503, "SERVICE_UNAVAILABLE", "Downstream busy"),
            currentAttemptCount = 4,
            maxAttempts = 5,
            nowMillis = now,
            jitterMillis = 0L
        )
        assertEquals(SyncStatus.FAILED, exhausted.nextStatus)
    }

    @Test
    fun mobileContractsDeserializeRealBackendPayloadsAccurately() {
        val json = NetworkClientFactory.json

        val branch = json.decodeFromString(
            BranchDto.serializer(),
            """{"id":"b1","tenantId":"t1","companyId":"c1","code":"HQ","name":"Headquarters","isHeadquarters":true,"status":"ACTIVE"}"""
        )
        assertTrue(branch.isHeadquarters)
        assertTrue(branch.isDefault)

        val salesSummary = json.decodeFromString(
            SalesSummaryReportDto.serializer(),
            """{"kpis":{"ordersCount":12,"invoicesCount":9,"grossInvoiced":"48250.75","totalPaymentsCollected":"31000.25","outstandingReceivables":"17250.50"}}"""
        )
        assertEquals(48250.75, salesSummary.totalInvoiced, 0.01)
        assertEquals(31000.25, salesSummary.totalCollected, 0.01)
        assertEquals(17250.50, salesSummary.outstandingReceivables, 0.01)
        assertEquals(12, salesSummary.ordersCount)

        val pagedPartiesEnvelope = json.decodeFromString(
            ApiSuccessEnvelope.serializer(
                kotlinx.serialization.builtins.ListSerializer(CrmPartyDto.serializer())
            ),
            """{"success":true,"data":[{"id":"p1","tenantId":"t1","companyId":"c1","code":"CUST-001","partyType":"CUSTOMER","name":"Northwind Traders","currency":"USD"}],"pagination":{"page":1,"limit":20,"total":1,"totalPages":1},"meta":{"requestId":"r1","timestamp":"2026-12-04T10:00:00Z","version":"1"}}"""
        )
        assertEquals(1, pagedPartiesEnvelope.data.size)
        assertEquals("Northwind Traders", pagedPartiesEnvelope.data.first().name)
        assertEquals(1, pagedPartiesEnvelope.pagination?.total)

        val approval = json.decodeFromString(
            WorkflowApprovalDto.serializer(),
            """{"id":"apr1","companyId":null,"nodeId":"act-1","targetActionType":"SEND_WEBHOOK","requiredPermission":"workflow:approve","title":"Approve outbound webhook","summary":"High-value order webhook","status":"PENDING","createdAt":"2026-12-04T10:00:00Z"}"""
        )
        assertNull(approval.companyId)
        assertEquals("SEND_WEBHOOK", approval.stepKey)
        assertEquals("2026-12-04T10:00:00Z", approval.requestedAt)
    }
}
