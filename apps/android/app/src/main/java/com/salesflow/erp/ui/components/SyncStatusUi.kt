package com.salesflow.erp.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.salesflow.erp.core.database.SyncStatus
import com.salesflow.erp.data.repository.MutationDispatchResult

/**
 * Distinct pill badge communicating exact synchronization truth.
 * Never shows OFFLINE, PENDING_SYNC, SYNCING, FAILED, or CONFLICT as Confirmed.
 */
@Composable
fun SyncStatusBadge(
    status: SyncStatus,
    modifier: Modifier = Modifier
) {
    val (bg, fg, label) = when (status) {
        SyncStatus.CONFIRMED -> Triple(Color(0xFFDCFCE7), Color(0xFF166534), "Confirmed")
        SyncStatus.OFFLINE -> Triple(Color(0xFFF1F5F9), Color(0xFF475569), "Offline Draft")
        SyncStatus.PENDING_SYNC -> Triple(Color(0xFFFEF3C7), Color(0xFF92400E), "Pending Sync")
        SyncStatus.SYNCING -> Triple(Color(0xFFE0F2FE), Color(0xFF075985), "Syncing...")
        SyncStatus.FAILED -> Triple(Color(0xFFFEE2E2), Color(0xFF991B1B), "Sync Failed")
        SyncStatus.CONFLICT -> Triple(Color(0xFFFCE7F3), Color(0xFF9D174D), "Conflict")
    }

    Surface(
        color = bg,
        shape = RoundedCornerShape(999.dp),
        modifier = modifier
    ) {
        Text(
            text = label,
            color = fg,
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
        )
    }
}

@Composable
fun ConnectivityStatusBanner(
    isOnline: Boolean,
    pendingQueueCount: Int,
    onOpenQueue: () -> Unit,
    modifier: Modifier = Modifier
) {
    if (isOnline && pendingQueueCount == 0) return

    val bg = when {
        !isOnline -> Color(0xFF1E293B)
        pendingQueueCount > 0 -> Color(0xFFFFFBEB)
        else -> Color(0xFFE0F2FE)
    }
    val fg = if (!isOnline) Color.White else Color(0xFF92400E)

    Row(
        modifier = modifier
            .fillMaxWidth()
            .background(bg)
            .clickable { onOpenQueue() }
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.weight(1f)
        ) {
            Icon(
                imageVector = if (!isOnline) Icons.Default.CloudOff else Icons.Default.Sync,
                contentDescription = null,
                tint = fg,
                modifier = Modifier.size(16.dp)
            )
            Text(
                text = when {
                    !isOnline && pendingQueueCount > 0 ->
                        "Offline Mode · $pendingQueueCount draft(s) queued (NOT yet confirmed by server)"
                    !isOnline ->
                        "Offline Mode · Showing locally cached Room records"
                    else ->
                        "$pendingQueueCount item(s) waiting in Sync Queue — Tap to review"
                },
                color = fg,
                style = MaterialTheme.typography.labelMedium,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
        }
        Icon(
            imageVector = Icons.Default.ChevronRight,
            contentDescription = "Open Sync Queue",
            tint = fg,
            modifier = Modifier.size(18.dp)
        )
    }
}

@Composable
fun DispatchFeedbackCard(
    result: MutationDispatchResult?,
    onDismiss: () -> Unit
) {
    if (result == null) return
    val (bg, fg) = when {
        result.confirmedByServer -> Color(0xFFDCFCE7) to Color(0xFF166534)
        result.syncStatus == SyncStatus.FAILED || result.syncStatus == SyncStatus.CONFLICT ->
            Color(0xFFFEE2E2) to Color(0xFF991B1B)
        else -> Color(0xFFFEF3C7) to Color(0xFF92400E)
    }
    Card(
        colors = CardDefaults.cardColors(containerColor = bg),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Column(modifier = Modifier.weight(1f)) {
                SyncStatusBadge(status = result.syncStatus)
                Spacer(Modifier.height(4.dp))
                Text(
                    text = result.message,
                    color = fg,
                    style = MaterialTheme.typography.bodySmall
                )
            }
            IconButton(onClick = onDismiss) {
                Icon(Icons.Default.Close, contentDescription = "Dismiss", tint = fg)
            }
        }
    }
}
