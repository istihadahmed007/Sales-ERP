package com.salesflow.erp.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.salesflow.erp.core.database.*
import com.salesflow.erp.core.model.TenantAccessScopeDto
import com.salesflow.erp.ui.components.DispatchFeedbackCard
import com.salesflow.erp.ui.components.SyncStatusBadge
import com.salesflow.erp.ui.viewmodel.ApprovalsAiAndProfileViewModel
import com.salesflow.erp.ui.viewmodel.GovernanceAndProfileUiState

private enum class ApprovalsAiTab(val label: String) {
    APPROVALS_ALERTS("Approvals & Alerts"),
    AI_COPILOT("AI Assistant")
}

private enum class QueueProfileTab(val label: String) {
    SYNC_QUEUE("Sync Queue"),
    PROFILE("Profile & Sessions")
}

@Composable
fun ApprovalsAndAiScreen(
    uiState: GovernanceAndProfileUiState,
    isOnline: Boolean,
    accessScope: TenantAccessScopeDto?,
    activeCompanyId: String?,
    activeBranchId: String?,
    viewModel: ApprovalsAiAndProfileViewModel
) {
    var selectedTab by remember { mutableStateOf(ApprovalsAiTab.APPROVALS_ALERTS) }
    var approvalDecisionTarget by remember { mutableStateOf<Pair<ApprovalItemEntity, String>?>(null) }

    LaunchedEffect(activeCompanyId) {
        viewModel.refreshApprovals()
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "Approvals, Alerts & AI",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            TextButton(
                onClick = { viewModel.refreshApprovals() },
                enabled = !uiState.busy
            ) {
                Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(4.dp))
                Text(if (uiState.busy) "Loading..." else "Refresh")
            }
        }

        TabRow(selectedTabIndex = selectedTab.ordinal) {
            ApprovalsAiTab.entries.forEach { tab ->
                Tab(
                    selected = selectedTab == tab,
                    onClick = { selectedTab = tab },
                    text = { Text(tab.label) }
                )
            }
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 16.dp)
        ) {
            uiState.feedback?.let { fb ->
                Spacer(Modifier.height(10.dp))
                DispatchFeedbackCard(result = fb, onDismiss = { viewModel.clearNotices() })
            }
            uiState.errorMessage?.let { err ->
                Spacer(Modifier.height(10.dp))
                Text(err, color = Color(0xFF991B1B), style = MaterialTheme.typography.bodySmall)
            }
            Spacer(Modifier.height(10.dp))

            when (selectedTab) {
                ApprovalsAiTab.APPROVALS_ALERTS -> ApprovalsAndNotificationsList(
                    approvals = uiState.approvals,
                    notifications = uiState.notifications,
                    accessScope = accessScope,
                    activeCompanyId = activeCompanyId,
                    activeBranchId = activeBranchId,
                    onDecide = { item, decision ->
                        approvalDecisionTarget = item to decision
                    },
                    onMarkRead = { viewModel.markNotificationRead(it) }
                )

                ApprovalsAiTab.AI_COPILOT -> AiAssistantView(
                    messages = uiState.aiMessages,
                    isOnline = isOnline,
                    aiThinking = uiState.aiThinking,
                    canAskAi = accessScope?.hasPermission("ai:copilot:ask", activeCompanyId, activeBranchId) ?: false,
                    onAsk = { question -> viewModel.askAi(question) }
                )
            }
        }
    }

    approvalDecisionTarget?.let { (approval, decision) ->
        var comment by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { approvalDecisionTarget = null },
            title = { Text("${if (decision == "APPROVE") "Approve" else "Reject"} Request") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("${approval.title} (${approval.referenceNumber})", fontWeight = FontWeight.SemiBold)
                    OutlinedTextField(
                        value = comment,
                        onValueChange = { comment = it },
                        label = { Text("Audit Comment / Reason") },
                        minLines = 2
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.decideApproval(
                            approval = approval,
                            decision = decision,
                            comment = comment.trim().ifBlank { null },
                            accessScope = accessScope
                        )
                        approvalDecisionTarget = null
                    },
                    colors = if (decision == "REJECT") {
                        ButtonDefaults.buttonColors(containerColor = Color(0xFF991B1B))
                    } else {
                        ButtonDefaults.buttonColors()
                    }
                ) {
                    Text(if (decision == "APPROVE") "Confirm Approve" else "Confirm Reject")
                }
            },
            dismissButton = {
                TextButton(onClick = { approvalDecisionTarget = null }) { Text("Cancel") }
            }
        )
    }
}

@Composable
private fun ApprovalsAndNotificationsList(
    approvals: List<ApprovalItemEntity>,
    notifications: List<NotificationItemEntity>,
    accessScope: TenantAccessScopeDto?,
    activeCompanyId: String?,
    activeBranchId: String?,
    onDecide: (ApprovalItemEntity, String) -> Unit,
    onMarkRead: (NotificationItemEntity) -> Unit
) {
    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 24.dp)
    ) {
        item { SectionHeader("Pending Approval Requests (${approvals.size})") }
        if (approvals.isEmpty()) {
            item { EmptyStateCard("No workflow approvals, AI proposals, or quotations awaiting review.") }
        } else {
            items(approvals, key = { "${it.approvalKind}_${it.id}" }) { item ->
                val canAct = accessScope?.hasPermission(item.requiredPermission, activeCompanyId, activeBranchId) == true
                val isPending = item.status.equals("PENDING", ignoreCase = true) ||
                    item.status.equals("PENDING_APPROVAL", ignoreCase = true) ||
                    item.status.equals("PROPOSED", ignoreCase = true)
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Surface(color = Color(0xFFE0F2FE), shape = RoundedCornerShape(6.dp)) {
                                Text(
                                    text = item.approvalKind.replace("_", " "),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = Color(0xFF075985),
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                )
                            }
                            SyncStatusBadge(status = item.syncStatus)
                        }
                        Text(item.title, fontWeight = FontWeight.SemiBold)
                        Text(
                            text = "${item.referenceNumber} · ${item.subtitle} · Status: ${item.status}",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color(0xFF475569)
                        )
                        item.syncError?.let {
                            Text(it, style = MaterialTheme.typography.labelSmall, color = Color(0xFF991B1B))
                        }
                        if (isPending && canAct) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(onClick = { onDecide(item, "APPROVE") }) {
                                    Text("Approve")
                                }
                                OutlinedButton(onClick = { onDecide(item, "REJECT") }) {
                                    Text("Reject", color = Color(0xFF991B1B))
                                }
                            }
                        } else if (isPending) {
                            Text(
                                text = "Read-only (requires ${item.requiredPermission})",
                                style = MaterialTheme.typography.labelSmall,
                                color = Color(0xFF64748B)
                            )
                        }
                    }
                }
            }
        }

        item {
            Spacer(Modifier.height(4.dp))
            SectionHeader("Business & Approval Notifications (${notifications.count { !it.isRead }} unread)")
        }
        if (notifications.isEmpty()) {
            item { EmptyStateCard("No notifications received yet.") }
        } else {
            items(notifications, key = { it.id }) { item ->
                Card(
                    colors = CardDefaults.cardColors(
                        containerColor = if (item.isRead) Color.White else Color(0xFFF0FDFA)
                    ),
                    border = BorderStroke(1.dp, if (item.isRead) Color(0xFFE2E8F0) else Color(0xFF5EEAD4)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { if (!item.isRead) onMarkRead(item) }
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(item.title, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                            if (!item.isRead) {
                                Text("UNREAD", style = MaterialTheme.typography.labelSmall, color = Color(0xFF0F766E), fontWeight = FontWeight.Bold)
                            }
                        }
                        Text(item.message, style = MaterialTheme.typography.bodySmall, color = Color(0xFF334155))
                        Text(
                            text = "${item.category} · ${item.eventType}",
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFF64748B)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun AiAssistantView(
    messages: List<AiChatMessageEntity>,
    isOnline: Boolean,
    aiThinking: Boolean,
    canAskAi: Boolean,
    onAsk: (String) -> Unit
) {
    var questionText by remember { mutableStateOf("") }
    val samplePrompts = remember {
        listOf(
            "How much did we sell this month?",
            "Which customers have overdue payments?",
            "Which salesperson has the highest conversion?",
            "Which products need replenishment?"
        )
    }

    Column(modifier = Modifier.fillMaxSize()) {
        if (!canAskAi) {
            Card(
                colors = CardDefaults.cardColors(containerColor = Color(0xFFF1F5F9)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = "AI Business Assistant requires `ai:copilot:ask` permission for your active role.",
                    style = MaterialTheme.typography.bodySmall,
                    color = Color(0xFF475569),
                    modifier = Modifier.padding(12.dp)
                )
            }
            Spacer(Modifier.height(8.dp))
        }

        if (!isOnline) {
            Surface(color = Color(0xFFFFFBEB), shape = RoundedCornerShape(8.dp), modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = "Offline: Live AI queries require connection to authorized ERP records. Showing previously verified responses.",
                    style = MaterialTheme.typography.labelSmall,
                    color = Color(0xFF92400E),
                    modifier = Modifier.padding(10.dp)
                )
            }
            Spacer(Modifier.height(8.dp))
        }

        LazyRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            items(samplePrompts) { prompt ->
                AssistChip(
                    onClick = {
                        if (canAskAi && isOnline && !aiThinking) {
                            onAsk(prompt)
                        }
                    },
                    label = { Text(prompt, style = MaterialTheme.typography.labelSmall) }
                )
            }
        }

        Spacer(Modifier.height(8.dp))

        LazyColumn(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(10.dp),
            contentPadding = PaddingValues(bottom = 12.dp)
        ) {
            if (messages.isEmpty()) {
                item {
                    EmptyStateCard("Ask a natural-language business question backed strictly by your authorized ERP data.")
                }
            } else {
                items(messages, key = { it.id }) { msg ->
                    Card(
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Surface(color = Color(0xFFCCFBF1), shape = RoundedCornerShape(8.dp)) {
                                Text(
                                    text = msg.question,
                                    fontWeight = FontWeight.SemiBold,
                                    color = Color(0xFF0F766E),
                                    style = MaterialTheme.typography.bodySmall,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                                )
                            }
                            Text(msg.answerText, style = MaterialTheme.typography.bodyMedium)
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(
                                    text = "${msg.provider} · ${msg.modelName} · ${msg.totalTokens} tokens",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = Color(0xFF64748B)
                                )
                                if (msg.redactionCount > 0) {
                                    Text(
                                        text = "${msg.redactionCount} PII redacted",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = Color(0xFF166534)
                                    )
                                }
                            }
                            if (msg.toolsSummary.isNotBlank()) {
                                Text(
                                    text = "Tools: ${msg.toolsSummary}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = Color(0xFF475569)
                                )
                            }
                        }
                    }
                }
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedTextField(
                value = questionText,
                onValueChange = { questionText = it },
                label = { Text("Ask SalesFlow AI...") },
                enabled = canAskAi && !aiThinking,
                modifier = Modifier.weight(1f),
                maxLines = 2
            )
            Button(
                onClick = {
                    val q = questionText.trim()
                    if (q.isNotBlank()) {
                        onAsk(q)
                        questionText = ""
                    }
                },
                enabled = canAskAi && isOnline && !aiThinking && questionText.isNotBlank()
            ) {
                if (aiThinking) {
                    CircularProgressIndicator(color = Color.White, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
                } else {
                    Icon(Icons.Default.Send, contentDescription = "Ask AI")
                }
            }
        }
    }
}

@Composable
fun SyncQueueAndProfileScreen(
    uiState: GovernanceAndProfileUiState,
    isOnline: Boolean,
    activeTenantName: String?,
    activeCompanyName: String?,
    activeBranchName: String?,
    accessScope: TenantAccessScopeDto?,
    viewModel: ApprovalsAiAndProfileViewModel,
    onOpenWorkspaceSwitcher: () -> Unit,
    onLogout: () -> Unit
) {
    var selectedTab by remember { mutableStateOf(QueueProfileTab.SYNC_QUEUE) }

    LaunchedEffect(Unit) {
        viewModel.loadProfileAndSessions()
    }

    Column(modifier = Modifier.fillMaxSize()) {
        TabRow(selectedTabIndex = selectedTab.ordinal) {
            QueueProfileTab.entries.forEach { tab ->
                Tab(
                    selected = selectedTab == tab,
                    onClick = { selectedTab = tab },
                    text = { Text(tab.label) }
                )
            }
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(16.dp)
        ) {
            uiState.errorMessage?.let { err ->
                Text(err, color = Color(0xFF991B1B), style = MaterialTheme.typography.bodySmall)
                Spacer(Modifier.height(8.dp))
            }

            when (selectedTab) {
                QueueProfileTab.SYNC_QUEUE -> SyncQueueInspectorView(
                    queue = uiState.syncQueue,
                    isOnline = isOnline,
                    busy = uiState.busy,
                    onSyncNow = { viewModel.flushQueueNow() },
                    onPruneConfirmed = { viewModel.pruneConfirmed() },
                    onRetry = { viewModel.retryQueueOperation(it) },
                    onDiscard = { viewModel.discardQueueOperation(it) },
                    onKeepServer = { viewModel.resolveConflictKeepServer(it) },
                    onApplyDraft = { viewModel.resolveConflictApplyDraft(it) }
                )

                QueueProfileTab.PROFILE -> ProfileAndSessionsView(
                    uiState = uiState,
                    activeTenantName = activeTenantName,
                    activeCompanyName = activeCompanyName,
                    activeBranchName = activeBranchName,
                    accessScope = accessScope,
                    onUpdateProfile = { name, phone, tz -> viewModel.updateProfile(name, phone, tz) },
                    onRevokeSession = { viewModel.revokeSession(it) },
                    onOpenWorkspaceSwitcher = onOpenWorkspaceSwitcher,
                    onLogout = onLogout
                )
            }
        }
    }
}

@Composable
private fun SyncQueueInspectorView(
    queue: List<SyncOperationEntity>,
    isOnline: Boolean,
    busy: Boolean,
    onSyncNow: () -> Unit,
    onPruneConfirmed: () -> Unit,
    onRetry: (String) -> Unit,
    onDiscard: (String) -> Unit,
    onKeepServer: (String) -> Unit,
    onApplyDraft: (String) -> Unit
) {
    Column(modifier = Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Card(
            colors = CardDefaults.cardColors(containerColor = Color(0xFFF8FAFC)),
            border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = if (isOnline) "Network Online · Auto-sync Active" else "Network Offline · Queue Paused",
                    fontWeight = FontWeight.SemiBold,
                    color = if (isOnline) Color(0xFF166534) else Color(0xFF92400E)
                )
                Text(
                    text = "Only CONFIRMED items exist on the server. OFFLINE, PENDING_SYNC, SYNCING, FAILED, and CONFLICT entries remain local until server acknowledgment.",
                    style = MaterialTheme.typography.labelSmall,
                    color = Color(0xFF475569)
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = onSyncNow, enabled = !busy) {
                        Text(if (busy) "Syncing..." else "Sync Now")
                    }
                    OutlinedButton(onClick = onPruneConfirmed) {
                        Text("Clear Confirmed")
                    }
                }
            }
        }

        if (queue.isEmpty()) {
            EmptyStateCard("Sync queue is empty. All offline edits have been processed.")
        } else {
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(bottom = 24.dp)
            ) {
                items(queue, key = { it.id }) { op ->
                    Card(
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("${op.entityType} · ${op.operationType}", fontWeight = FontWeight.SemiBold)
                                SyncStatusBadge(status = op.status)
                            }
                            Text(
                                text = "Idempotency: ${op.idempotencyKey} · Attempts: ${op.attemptCount}/${op.maxAttempts}",
                                style = MaterialTheme.typography.labelSmall,
                                color = Color(0xFF64748B)
                            )
                            op.lastErrorMessage?.let {
                                Text(
                                    text = "${op.lastHttpCode?.let { code -> "HTTP $code: " } ?: ""}$it",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = Color(0xFF991B1B)
                                )
                            }
                            if (op.status == SyncStatus.CONFLICT) {
                                op.conflictServerJson?.let { serverJson ->
                                    Surface(color = Color(0xFFFCE7F3), shape = RoundedCornerShape(6.dp)) {
                                        Text(
                                            text = "Server state snapshot: ${serverJson.take(200)}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = Color(0xFF9D174D),
                                            modifier = Modifier.padding(8.dp)
                                        )
                                    }
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(onClick = { onKeepServer(op.id) }) {
                                        Text("Keep Server")
                                    }
                                    Button(onClick = { onApplyDraft(op.id) }) {
                                        Text("Force Apply Draft")
                                    }
                                }
                            } else if (op.status == SyncStatus.FAILED || op.status == SyncStatus.PENDING_SYNC || op.status == SyncStatus.OFFLINE) {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(onClick = { onRetry(op.id) }) {
                                        Text("Retry Now")
                                    }
                                    TextButton(onClick = { onDiscard(op.id) }) {
                                        Text("Discard", color = Color(0xFF991B1B))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ProfileAndSessionsView(
    uiState: GovernanceAndProfileUiState,
    activeTenantName: String?,
    activeCompanyName: String?,
    activeBranchName: String?,
    accessScope: TenantAccessScopeDto?,
    onUpdateProfile: (displayName: String, phone: String?, timezone: String?) -> Unit,
    onRevokeSession: (sessionId: String) -> Unit,
    onOpenWorkspaceSwitcher: () -> Unit,
    onLogout: () -> Unit
) {
    val profile = uiState.me?.profile
    var displayName by remember(profile?.id) { mutableStateOf(profile?.displayName ?: "") }
    var phone by remember(profile?.id) { mutableStateOf(profile?.phone ?: "") }
    var timezone by remember(profile?.id) { mutableStateOf(profile?.timezone ?: "UTC") }

    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(12.dp),
        contentPadding = PaddingValues(bottom = 24.dp)
    ) {
        item {
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Active Business Scope", fontWeight = FontWeight.Bold)
                    Text("Tenant: ${activeTenantName ?: "-"}", style = MaterialTheme.typography.bodySmall)
                    Text("Company: ${activeCompanyName ?: "-"}", style = MaterialTheme.typography.bodySmall)
                    Text("Branch: ${activeBranchName ?: "All Branches"}", style = MaterialTheme.typography.bodySmall)
                    Text(
                        text = "Role Tier: ${accessScope?.roleTierLabel() ?: "Member"}",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary
                    )
                    Spacer(Modifier.height(4.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = onOpenWorkspaceSwitcher) {
                            Text("Switch Workspace")
                        }
                        Button(
                            onClick = onLogout,
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF991B1B))
                        ) {
                            Text("Sign Out")
                        }
                    }
                }
            }
        }

        item {
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("User Profile", fontWeight = FontWeight.Bold)
                    profile?.email?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall, color = Color(0xFF475569))
                    }
                    OutlinedTextField(
                        value = displayName,
                        onValueChange = { displayName = it },
                        label = { Text("Display Name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = phone,
                        onValueChange = { phone = it },
                        label = { Text("Phone") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = timezone,
                        onValueChange = { timezone = it },
                        label = { Text("Timezone") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        onClick = {
                            onUpdateProfile(
                                displayName.trim(),
                                phone.trim().ifBlank { null },
                                timezone.trim().ifBlank { null }
                            )
                        },
                        enabled = !uiState.busy && displayName.isNotBlank()
                    ) {
                        Text("Save Profile")
                    }
                }
            }
        }

        item { SectionHeader("Device Sessions & Push Registration") }
        if (uiState.sessions.isEmpty()) {
            item { EmptyStateCard("No active session list loaded yet.") }
        } else {
            items(uiState.sessions, key = { it.id }) { sess ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(
                                text = "${sess.deviceName ?: "Mobile Device"} (${sess.deviceType})",
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                text = listOfNotNull(
                                    if (sess.isCurrent) "Current Session" else null,
                                    sess.ipAddress,
                                    sess.pushProvider?.let { "Push: $it" }
                                ).joinToString(" · "),
                                style = MaterialTheme.typography.labelSmall,
                                color = Color(0xFF475569)
                            )
                        }
                        if (!sess.isCurrent && sess.revokedAt == null) {
                            TextButton(onClick = { onRevokeSession(sess.id) }) {
                                Text("Revoke", color = Color(0xFF991B1B))
                            }
                        }
                    }
                }
            }
        }
    }
}
