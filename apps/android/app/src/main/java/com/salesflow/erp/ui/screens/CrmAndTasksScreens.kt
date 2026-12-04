package com.salesflow.erp.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.salesflow.erp.core.database.*
import com.salesflow.erp.core.model.CrmPipelineDto
import com.salesflow.erp.core.model.TenantAccessScopeDto
import com.salesflow.erp.ui.components.DispatchFeedbackCard
import com.salesflow.erp.ui.components.SyncStatusBadge
import com.salesflow.erp.ui.viewmodel.CrmWorkUiState
import com.salesflow.erp.ui.viewmodel.CrmWorkViewModel
import java.text.SimpleDateFormat
import java.util.*

private enum class CrmSubTab(val label: String) {
    LEADS("Leads"),
    CUSTOMERS("Customers"),
    FOLLOW_UPS("Follow-Ups"),
    TASKS("Tasks")
}

@Composable
fun CrmAndTasksScreen(
    uiState: CrmWorkUiState,
    accessScope: TenantAccessScopeDto?,
    activeCompanyId: String?,
    activeBranchId: String?,
    currency: String,
    viewModel: CrmWorkViewModel
) {
    var selectedTab by remember { mutableStateOf(CrmSubTab.LEADS) }
    var showCreatePartyDialog by remember { mutableStateOf(false) }
    var showCreateLeadDialog by remember { mutableStateOf(false) }
    var showFollowUpDialog by remember { mutableStateOf(false) }
    var showCreateTaskDialog by remember { mutableStateOf(false) }
    var leadForStageMove by remember { mutableStateOf<CrmLeadEntity?>(null) }
    var followUpLeadTarget by remember { mutableStateOf<CrmLeadEntity?>(null) }

    val canCreateParty = accessScope?.hasPermission("crm:party:create", activeCompanyId, activeBranchId) ?: true
    val canCreateLead = accessScope?.hasPermission("crm:lead:create", activeCompanyId, activeBranchId) ?: true
    val canUpdateLead = accessScope?.hasPermission("crm:lead:update", activeCompanyId, activeBranchId) ?: true
    val canLogActivity = accessScope?.hasPermission("crm:activity:create", activeCompanyId, activeBranchId) ?: true
    val canCreateTask = accessScope?.hasPermission("crm:task:create", activeCompanyId, activeBranchId) ?: true
    val canUpdateTask = accessScope?.hasPermission("crm:task:update", activeCompanyId, activeBranchId) ?: true

    LaunchedEffect(activeCompanyId) {
        if (!activeCompanyId.isNullOrBlank()) {
            viewModel.refresh()
        }
    }

    Scaffold(
        floatingActionButton = {
            when (selectedTab) {
                CrmSubTab.LEADS -> if (canCreateLead) {
                    FloatingActionButton(onClick = { showCreateLeadDialog = true }) {
                        Icon(Icons.Default.Add, contentDescription = "New Lead")
                    }
                }
                CrmSubTab.CUSTOMERS -> if (canCreateParty) {
                    FloatingActionButton(onClick = { showCreatePartyDialog = true }) {
                        Icon(Icons.Default.PersonAdd, contentDescription = "New Customer")
                    }
                }
                CrmSubTab.FOLLOW_UPS -> if (canLogActivity) {
                    FloatingActionButton(onClick = {
                        followUpLeadTarget = null
                        showFollowUpDialog = true
                    }) {
                        Icon(Icons.Default.Call, contentDescription = "Log Follow-Up")
                    }
                }
                CrmSubTab.TASKS -> if (canCreateTask) {
                    FloatingActionButton(onClick = { showCreateTaskDialog = true }) {
                        Icon(Icons.Default.AddTask, contentDescription = "New Task")
                    }
                }
            }
        }
    ) { paddingValues ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(paddingValues)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "CRM, Follow-Ups & Tasks",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold
                )
                TextButton(
                    onClick = { viewModel.refresh() },
                    enabled = !uiState.busy
                ) {
                    Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(if (uiState.busy) "Loading..." else "Refresh")
                }
            }

            TabRow(selectedTabIndex = selectedTab.ordinal) {
                CrmSubTab.entries.forEach { tab ->
                    Tab(
                        selected = selectedTab == tab,
                        onClick = { selectedTab = tab },
                        text = { Text(tab.label, maxLines = 1) }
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
                    DispatchFeedbackCard(result = fb, onDismiss = { viewModel.clearFeedback() })
                }

                uiState.errorMessage?.let { err ->
                    Spacer(Modifier.height(10.dp))
                    Text(err, color = Color(0xFF991B1B), style = MaterialTheme.typography.bodySmall)
                }

                Spacer(Modifier.height(10.dp))

                when (selectedTab) {
                    CrmSubTab.LEADS -> LeadsListView(
                        leads = uiState.leads,
                        currency = currency,
                        canMoveStage = canUpdateLead && uiState.pipelines.isNotEmpty(),
                        canLogActivity = canLogActivity,
                        onMoveStageClick = { leadForStageMove = it },
                        onLogFollowUpClick = {
                            followUpLeadTarget = it
                            showFollowUpDialog = true
                        }
                    )
                    CrmSubTab.CUSTOMERS -> PartiesListView(uiState.parties)
                    CrmSubTab.FOLLOW_UPS -> ActivitiesListView(uiState.activities)
                    CrmSubTab.TASKS -> TasksListView(
                        tasks = uiState.tasks,
                        canComplete = canUpdateTask,
                        onCompleteTask = { viewModel.completeTask(it) }
                    )
                }
            }
        }
    }

    if (showCreatePartyDialog) {
        CreatePartyDialog(
            onDismiss = { showCreatePartyDialog = false },
            onSubmit = { type, name, email, phone ->
                viewModel.createParty(type, name, email, phone)
                showCreatePartyDialog = false
            }
        )
    }

    if (showCreateLeadDialog) {
        CreateLeadDialog(
            onDismiss = { showCreateLeadDialog = false },
            onSubmit = { title, fullName, companyName, email, phone, value ->
                viewModel.createLead(title, fullName, companyName, email, phone, value)
                showCreateLeadDialog = false
            }
        )
    }

    if (showFollowUpDialog) {
        LogFollowUpDialog(
            leadTarget = followUpLeadTarget,
            onDismiss = { showFollowUpDialog = false },
            onSubmit = { type, subject, body, outcome, duration ->
                viewModel.logFollowUp(
                    activityType = type,
                    subject = subject,
                    body = body,
                    callOutcome = outcome,
                    durationMinutes = duration,
                    leadId = followUpLeadTarget?.id
                )
                showFollowUpDialog = false
            }
        )
    }

    if (showCreateTaskDialog) {
        CreateTaskDialog(
            onDismiss = { showCreateTaskDialog = false },
            onSubmit = { title, desc, type, priority, dueAtIso ->
                viewModel.createTask(title, desc, type, priority, dueAtIso)
                showCreateTaskDialog = false
            }
        )
    }

    leadForStageMove?.let { lead ->
        MoveLeadStageDialog(
            lead = lead,
            pipelines = uiState.pipelines,
            onDismiss = { leadForStageMove = null },
            onSelectStage = { stageId, stageName ->
                viewModel.moveLeadStage(lead, stageId, stageName)
                leadForStageMove = null
            }
        )
    }
}

@Composable
private fun LeadsListView(
    leads: List<CrmLeadEntity>,
    currency: String,
    canMoveStage: Boolean,
    canLogActivity: Boolean,
    onMoveStageClick: (CrmLeadEntity) -> Unit,
    onLogFollowUpClick: (CrmLeadEntity) -> Unit
) {
    if (leads.isEmpty()) {
        EmptyStateCard("No leads cached yet. Tap Refresh online or create an offline lead draft.")
        return
    }
    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 84.dp)
    ) {
        items(leads, key = { it.id }) { lead ->
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = lead.title,
                            fontWeight = FontWeight.SemiBold,
                            style = MaterialTheme.typography.titleSmall,
                            modifier = Modifier.weight(1f)
                        )
                        SyncStatusBadge(status = lead.syncStatus)
                    }
                    Text(
                        text = "${lead.fullName}${lead.companyName?.let { " · $it" } ?: ""}",
                        style = MaterialTheme.typography.bodySmall,
                        color = Color(0xFF475569)
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = "Stage: ${lead.stageName} (${lead.status})",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.primary
                        )
                        Text(
                            text = formatCurrency(lead.expectedValue, lead.currency.ifBlank { currency }),
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold
                        )
                    }
                    lead.syncError?.let { err ->
                        Text(err, color = Color(0xFF991B1B), style = MaterialTheme.typography.labelSmall)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (canMoveStage) {
                            OutlinedButton(onClick = { onMoveStageClick(lead) }) {
                                Text("Move Stage")
                            }
                        }
                        if (canLogActivity) {
                            TextButton(onClick = { onLogFollowUpClick(lead) }) {
                                Icon(Icons.Default.Call, contentDescription = null, modifier = Modifier.size(15.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Follow-Up")
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PartiesListView(parties: List<CrmPartyEntity>) {
    if (parties.isEmpty()) {
        EmptyStateCard("No customers or prospects found in local cache.")
        return
    }
    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 84.dp)
    ) {
        items(parties, key = { it.id }) { party ->
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(party.name, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        SyncStatusBadge(status = party.syncStatus)
                    }
                    Text(
                        text = "${party.partyType} · ${party.code}",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary
                    )
                    val contactLine = listOfNotNull(party.email, party.phone).joinToString(" · ")
                    if (contactLine.isNotBlank()) {
                        Text(contactLine, style = MaterialTheme.typography.bodySmall, color = Color(0xFF475569))
                    }
                    party.syncError?.let {
                        Text(it, color = Color(0xFF991B1B), style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }
    }
}

@Composable
private fun ActivitiesListView(activities: List<CrmActivityEntity>) {
    if (activities.isEmpty()) {
        EmptyStateCard("No follow-ups logged yet.")
        return
    }
    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 84.dp)
    ) {
        items(activities, key = { it.id }) { item ->
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(item.subject, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        SyncStatusBadge(status = item.syncStatus)
                    }
                    Text(
                        text = "${item.activityType}${item.callOutcome?.let { " · Outcome: $it" } ?: ""}${item.durationMinutes?.let { " · ${it}m" } ?: ""}",
                        style = MaterialTheme.typography.labelSmall,
                        color = Color(0xFF0F766E)
                    )
                    item.body?.takeIf { it.isNotBlank() }?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall, color = Color(0xFF334155))
                    }
                }
            }
        }
    }
}

@Composable
private fun TasksListView(
    tasks: List<CrmTaskEntity>,
    canComplete: Boolean,
    onCompleteTask: (CrmTaskEntity) -> Unit
) {
    if (tasks.isEmpty()) {
        EmptyStateCard("No follow-up tasks assigned.")
        return
    }
    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 84.dp)
    ) {
        items(tasks, key = { it.id }) { task ->
            val isCompleted = task.status.equals("COMPLETED", ignoreCase = true)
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
                        Text(task.title, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        SyncStatusBadge(status = task.syncStatus)
                    }
                    Text(
                        text = "${task.taskType} · Priority ${task.priority} · Status: ${task.status}",
                        style = MaterialTheme.typography.labelSmall,
                        color = if (isCompleted) Color(0xFF166534) else Color(0xFF92400E)
                    )
                    task.description?.takeIf { it.isNotBlank() }?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall, color = Color(0xFF475569))
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Due: ${task.dueAt.take(10)}", style = MaterialTheme.typography.labelSmall, color = Color(0xFF64748B))
                        if (!isCompleted && canComplete) {
                            FilledTonalButton(onClick = { onCompleteTask(task) }) {
                                Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Complete")
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CreatePartyDialog(
    onDismiss: () -> Unit,
    onSubmit: (partyType: String, name: String, email: String?, phone: String?) -> Unit
) {
    var partyType by remember { mutableStateOf("CUSTOMER") }
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Create Customer / Prospect") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = partyType == "CUSTOMER",
                        onClick = { partyType = "CUSTOMER" },
                        label = { Text("Customer") }
                    )
                    FilterChip(
                        selected = partyType == "PROSPECT",
                        onClick = { partyType = "PROSPECT" },
                        label = { Text("Prospect") }
                    )
                }
                OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Name *") }, singleLine = true)
                OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Email") }, singleLine = true)
                OutlinedTextField(value = phone, onValueChange = { phone = it }, label = { Text("Phone") }, singleLine = true)
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onSubmit(partyType, name.trim(), email.trim().ifBlank { null }, phone.trim().ifBlank { null })
                },
                enabled = name.isNotBlank()
            ) { Text("Save Draft") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}

@Composable
private fun CreateLeadDialog(
    onDismiss: () -> Unit,
    onSubmit: (title: String, fullName: String, companyName: String?, email: String?, phone: String?, value: Double) -> Unit
) {
    var title by remember { mutableStateOf("") }
    var fullName by remember { mutableStateOf("") }
    var companyName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var valueText by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("New Sales Lead") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Opportunity Title *") }, singleLine = true)
                OutlinedTextField(value = fullName, onValueChange = { fullName = it }, label = { Text("Contact Name *") }, singleLine = true)
                OutlinedTextField(value = companyName, onValueChange = { companyName = it }, label = { Text("Company") }, singleLine = true)
                OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Email") }, singleLine = true)
                OutlinedTextField(value = phone, onValueChange = { phone = it }, label = { Text("Phone") }, singleLine = true)
                OutlinedTextField(
                    value = valueText,
                    onValueChange = { valueText = it },
                    label = { Text("Expected Value") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    singleLine = true
                )
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onSubmit(
                        title.trim(),
                        fullName.trim(),
                        companyName.trim().ifBlank { null },
                        email.trim().ifBlank { null },
                        phone.trim().ifBlank { null },
                        valueText.toDoubleOrNull() ?: 0.0
                    )
                },
                enabled = title.isNotBlank() && fullName.isNotBlank()
            ) { Text("Save Lead") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}

@Composable
private fun MoveLeadStageDialog(
    lead: CrmLeadEntity,
    pipelines: List<CrmPipelineDto>,
    onDismiss: () -> Unit,
    onSelectStage: (stageId: String, stageName: String) -> Unit
) {
    val stages = remember(lead, pipelines) {
        val matched = pipelines.firstOrNull { it.id == lead.pipelineId }?.stages
        matched?.sortedBy { it.sortOrder } ?: pipelines.flatMap { it.stages }.sortedBy { it.sortOrder }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Move Pipeline Stage") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("${lead.title} (current: ${lead.stageName})", style = MaterialTheme.typography.bodySmall)
                Spacer(Modifier.height(4.dp))
                stages.forEach { st ->
                    OutlinedButton(
                        onClick = { onSelectStage(st.id, st.name) },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("${st.name} (${st.stageType})")
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("Close") } }
    )
}

@Composable
private fun LogFollowUpDialog(
    leadTarget: CrmLeadEntity?,
    onDismiss: () -> Unit,
    onSubmit: (type: String, subject: String, body: String?, outcome: String?, durationMinutes: Int?) -> Unit
) {
    var activityType by remember { mutableStateOf("CALL") }
    var subject by remember { mutableStateOf(leadTarget?.let { "Follow-up: ${it.title}" } ?: "") }
    var body by remember { mutableStateOf("") }
    var outcome by remember { mutableStateOf("CONNECTED") }
    var duration by remember { mutableStateOf("10") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Log Sales Follow-Up") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("CALL", "MEETING", "NOTE").forEach { kind ->
                        FilterChip(
                            selected = activityType == kind,
                            onClick = { activityType = kind },
                            label = { Text(kind) }
                        )
                    }
                }
                OutlinedTextField(value = subject, onValueChange = { subject = it }, label = { Text("Subject *") }, singleLine = true)
                OutlinedTextField(value = body, onValueChange = { body = it }, label = { Text("Summary / Notes") }, minLines = 2)
                if (activityType == "CALL") {
                    OutlinedTextField(value = outcome, onValueChange = { outcome = it }, label = { Text("Call Outcome") }, singleLine = true)
                    OutlinedTextField(
                        value = duration,
                        onValueChange = { duration = it },
                        label = { Text("Duration (mins)") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        singleLine = true
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onSubmit(
                        activityType,
                        subject.trim(),
                        body.trim().ifBlank { null },
                        if (activityType == "CALL") outcome.trim().ifBlank { null } else null,
                        if (activityType == "CALL") duration.toIntOrNull() else null
                    )
                },
                enabled = subject.isNotBlank()
            ) { Text("Log Activity") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}

@Composable
private fun CreateTaskDialog(
    onDismiss: () -> Unit,
    onSubmit: (title: String, description: String?, taskType: String, priority: String, dueAtIso: String) -> Unit
) {
    var title by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var priority by remember { mutableStateOf("MEDIUM") }
    val defaultDueIso = remember {
        val cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"))
        cal.add(Calendar.DAY_OF_YEAR, 1)
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }.format(cal.time)
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Create Follow-Up Task") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Task Title *") }, singleLine = true)
                OutlinedTextField(value = description, onValueChange = { description = it }, label = { Text("Details") }, minLines = 2)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("LOW", "MEDIUM", "HIGH").forEach { p ->
                        FilterChip(selected = priority == p, onClick = { priority = p }, label = { Text(p) })
                    }
                }
                Text("Due: ${defaultDueIso.take(10)} (Tomorrow)", style = MaterialTheme.typography.labelSmall, color = Color(0xFF64748B))
            }
        },
        confirmButton = {
            Button(
                onClick = { onSubmit(title.trim(), description.trim().ifBlank { null }, "FOLLOW_UP", priority, defaultDueIso) },
                enabled = title.isNotBlank()
            ) { Text("Create Task") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}

@Composable
fun EmptyStateCard(message: String) {
    Card(
        colors = CardDefaults.cardColors(containerColor = Color(0xFFF8FAFC)),
        border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
        modifier = Modifier.fillMaxWidth()
    ) {
        Text(
            text = message,
            style = MaterialTheme.typography.bodySmall,
            color = Color(0xFF475569),
            modifier = Modifier.padding(16.dp)
        )
    }
}
