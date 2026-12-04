package com.salesflow.erp.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.salesflow.erp.core.database.WorkspaceBranchEntity
import com.salesflow.erp.core.database.WorkspaceCompanyEntity
import com.salesflow.erp.core.database.WorkspaceTenantEntity
import com.salesflow.erp.core.network.SalesFlowApiClient
import com.salesflow.erp.ui.viewmodel.MainShellUiState
import kotlinx.coroutines.launch
import java.util.Locale

enum class MobileDestination(val route: String, val label: String) {
    Dashboard("dashboard", "Home"),
    CrmAndTasks("crm", "CRM"),
    SalesAndStock("sales", "Sales & Stock"),
    ApprovalsAndAi("approvals", "Approvals & AI"),
    QueueAndProfile("profile", "Sync & Profile")
}

@Composable
fun LoginScreen(
    uiState: MainShellUiState,
    apiClient: SalesFlowApiClient,
    onLogin: (String, String) -> Unit,
    onDismissError: () -> Unit
) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }
    var healthStatus by remember { mutableStateOf<String?>(null) }
    var healthBusy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    Surface(
        modifier = Modifier.fillMaxSize(),
        color = MaterialTheme.colorScheme.background
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(24.dp),
            verticalArrangement = Arrangement.Center
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Surface(
                    color = MaterialTheme.colorScheme.primary,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.size(44.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = Icons.Default.Assessment,
                            contentDescription = null,
                            tint = Color.White
                        )
                    }
                }
                Column {
                    Text(
                        text = "SalesFlow ERP",
                        style = MaterialTheme.typography.headlineSmall,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = "Official Field & Executive Mobile Client",
                        style = MaterialTheme.typography.bodySmall,
                        color = Color(0xFF475569)
                    )
                }
            }

            Spacer(Modifier.height(24.dp))

            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(20.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text(
                        text = "Sign in to your workspace",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )

                    OutlinedTextField(
                        value = email,
                        onValueChange = { email = it },
                        label = { Text("Work Email") },
                        leadingIcon = { Icon(Icons.Default.Email, contentDescription = null) },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Email,
                            imeAction = ImeAction.Next
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )

                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it },
                        label = { Text("Password") },
                        leadingIcon = { Icon(Icons.Default.Lock, contentDescription = null) },
                        trailingIcon = {
                            IconButton(onClick = { passwordVisible = !passwordVisible }) {
                                Icon(
                                    imageVector = if (passwordVisible) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                    contentDescription = "Toggle password visibility"
                                )
                            }
                        },
                        visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Password,
                            imeAction = ImeAction.Done
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )

                    uiState.errorMessage?.let { err ->
                        Surface(
                            color = Color(0xFFFEE2E2),
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(
                                    text = err,
                                    color = Color(0xFF991B1B),
                                    style = MaterialTheme.typography.bodySmall,
                                    modifier = Modifier.weight(1f)
                                )
                                IconButton(
                                    onClick = onDismissError,
                                    modifier = Modifier.size(24.dp)
                                ) {
                                    Icon(
                                        Icons.Default.Close,
                                        contentDescription = "Dismiss",
                                        tint = Color(0xFF991B1B),
                                        modifier = Modifier.size(16.dp)
                                    )
                                }
                            }
                        }
                    }

                    Button(
                        onClick = { onLogin(email.trim(), password) },
                        enabled = !uiState.loginBusy && email.isNotBlank() && password.isNotBlank(),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                    ) {
                        if (uiState.loginBusy) {
                            CircularProgressIndicator(
                                color = Color.White,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(20.dp)
                            )
                            Spacer(Modifier.width(8.dp))
                            Text("Authenticating...")
                        } else {
                            Icon(Icons.Default.Login, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text("Sign In")
                        }
                    }
                }
            }

            Spacer(Modifier.height(16.dp))

            Card(
                colors = CardDefaults.cardColors(containerColor = Color(0xFFF1F5F9)),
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
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "API Endpoint (${apiClient.config.environment.uppercase()})",
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                text = apiClient.config.apiBaseUrl,
                                style = MaterialTheme.typography.bodySmall,
                                color = Color(0xFF475569),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        OutlinedButton(
                            onClick = {
                                scope.launch {
                                    healthBusy = true
                                    healthStatus = null
                                    val res = apiClient.fetchHealthStatus()
                                    healthStatus = res.fold(
                                        onSuccess = { "Connected: ${it.status}" },
                                        onFailure = { "Unreachable: ${it.message}" }
                                    )
                                    healthBusy = false
                                }
                            },
                            enabled = !healthBusy
                        ) {
                            Text(if (healthBusy) "Checking..." else "Check API")
                        }
                    }

                    healthStatus?.let { msg ->
                        Text(
                            text = msg,
                            style = MaterialTheme.typography.labelSmall,
                            color = if (msg.startsWith("Connected")) Color(0xFF166534) else Color(0xFF991B1B)
                        )
                    }

                    Text(
                        text = "Tokens are protected with Android Keystore AES-256-GCM encryption and refresh automatically on expiry.",
                        style = MaterialTheme.typography.labelSmall,
                        color = Color(0xFF64748B)
                    )
                }
            }
        }
    }
}

@Composable
fun WorkspaceSwitcherDialog(
    tenants: List<WorkspaceTenantEntity>,
    companies: List<WorkspaceCompanyEntity>,
    branches: List<WorkspaceBranchEntity>,
    activeTenantId: String?,
    activeCompanyId: String?,
    activeBranchId: String?,
    onSelectTenant: (WorkspaceTenantEntity) -> Unit,
    onSelectCompany: (WorkspaceCompanyEntity) -> Unit,
    onSelectBranch: (WorkspaceBranchEntity?) -> Unit,
    onDismiss: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Icon(Icons.Default.Apartment, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                Text("Switch Business & Company")
            }
        },
        text = {
            LazyColumn(
                modifier = Modifier.heightIn(max = 420.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                item {
                    Text(
                        text = "BUSINESS WORKSPACE (TENANT)",
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF475569)
                    )
                    Spacer(Modifier.height(6.dp))
                    if (tenants.isEmpty()) {
                        Text("No active business memberships cached.", style = MaterialTheme.typography.bodySmall)
                    } else {
                        tenants.forEach { tenant ->
                            val selected = tenant.id == activeTenantId
                            ScopeSelectionRow(
                                title = tenant.name,
                                subtitle = "${tenant.slug} · ${tenant.defaultCurrency} · ${tenant.plan}",
                                selected = selected,
                                onClick = { onSelectTenant(tenant) }
                            )
                        }
                    }
                }

                item {
                    HorizontalDivider()
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = "COMPANY",
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF475569)
                    )
                    Spacer(Modifier.height(6.dp))
                    if (companies.isEmpty()) {
                        Text("No companies available for this business.", style = MaterialTheme.typography.bodySmall)
                    } else {
                        companies.forEach { company ->
                            val selected = company.id == activeCompanyId
                            ScopeSelectionRow(
                                title = company.displayName,
                                subtitle = "${company.code} · Base ${company.baseCurrency}",
                                selected = selected,
                                onClick = { onSelectCompany(company) }
                            )
                        }
                    }
                }

                item {
                    HorizontalDivider()
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = "BRANCH SCOPE",
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF475569)
                    )
                    Spacer(Modifier.height(6.dp))
                    ScopeSelectionRow(
                        title = "All Branches in Company",
                        subtitle = "Consolidated company view",
                        selected = activeBranchId.isNullOrBlank(),
                        onClick = { onSelectBranch(null) }
                    )
                    branches.forEach { branch ->
                        val selected = branch.id == activeBranchId
                        ScopeSelectionRow(
                            title = branch.name,
                            subtitle = "${branch.code}${if (branch.isDefault) " · Default" else ""}",
                            selected = selected,
                            onClick = { onSelectBranch(branch) }
                        )
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) {
                Text("Done")
            }
        }
    )
}

@Composable
private fun ScopeSelectionRow(
    title: String,
    subtitle: String,
    selected: Boolean,
    onClick: () -> Unit
) {
    Surface(
        color = if (selected) Color(0xFFCCFBF1) else Color(0xFFF8FAFC),
        border = BorderStroke(1.dp, if (selected) MaterialTheme.colorScheme.primary else Color(0xFFE2E8F0)),
        shape = RoundedCornerShape(10.dp),
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 3.dp)
            .clickable { onClick() }
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(title, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyMedium)
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = Color(0xFF475569))
            }
            if (selected) {
                Icon(
                    imageVector = Icons.Default.CheckCircle,
                    contentDescription = "Selected",
                    tint = MaterialTheme.colorScheme.primary
                )
            }
        }
    }
}

@Composable
fun RoleBasedDashboardScreen(
    uiState: MainShellUiState,
    onRefresh: () -> Unit,
    onSyncNow: () -> Unit,
    onOpenWorkspaceSwitcher: () -> Unit,
    onNavigate: (MobileDestination) -> Unit
) {
    val session = uiState.session
    val scope = uiState.accessScope
    val companyId = session.activeCompanyId
    val branchId = session.activeBranchId
    val currency = session.activeCompanyCurrency

    val canReadCrmDash = scope?.hasPermission("crm:dashboard:read", companyId, branchId) == true
    val canReadSalesSummary = scope?.hasAnyPermission(
        listOf("sales:order:read", "sales:invoice:read", "sales:payment:manage"),
        companyId,
        branchId
    ) == true
    val canOpenCrm = scope?.hasAnyPermission(
        listOf("crm:party:read", "crm:lead:read", "crm:task:read"),
        companyId,
        branchId
    ) == true
    val canOpenSalesOrStock = scope?.hasAnyPermission(
        listOf("sales:order:read", "sales:invoice:read", "sales:payment:manage", "catalog:read", "inventory:stock:read"),
        companyId,
        branchId
    ) == true
    val canOpenApprovalsOrAi = scope?.hasAnyPermission(
        listOf("notification:read", "workflow:approve", "ai:proposal:approve", "sales:quote:approve", "ai:copilot:ask"),
        companyId,
        branchId
    ) == true

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primary),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Welcome, ${session.userDisplayName ?: session.userEmail ?: "Member"}",
                                color = Color.White,
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = "${scope?.roleTierLabel() ?: "Authorized Member"} · ${session.activeCompanyName ?: "Select Company"}${session.activeBranchName?.let { " / $it" } ?: ""}",
                                color = Color(0xFFCCFBF1),
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                        Surface(
                            color = Color.White.copy(alpha = 0.18f),
                            shape = RoundedCornerShape(999.dp)
                        ) {
                            Text(
                                text = if (uiState.isOnline) "ONLINE" else "OFFLINE",
                                color = Color.White,
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                            )
                        }
                    }

                    Spacer(Modifier.height(12.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = onOpenWorkspaceSwitcher,
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White),
                            border = BorderStroke(1.dp, Color.White.copy(alpha = 0.6f))
                        ) {
                            Icon(Icons.Default.SwapHoriz, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Switch Scope")
                        }
                        OutlinedButton(
                            onClick = onRefresh,
                            enabled = !uiState.refreshing,
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White),
                            border = BorderStroke(1.dp, Color.White.copy(alpha = 0.6f))
                        ) {
                            Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(if (uiState.refreshing) "Syncing..." else "Refresh")
                        }
                    }
                }
            }
        }

        uiState.statusBanner?.let { banner ->
            item {
                Surface(
                    color = Color(0xFFE0F2FE),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = banner,
                        color = Color(0xFF075985),
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        }

        uiState.errorMessage?.let { err ->
            item {
                Surface(
                    color = Color(0xFFFEE2E2),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = err,
                        color = Color(0xFF991B1B),
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        }

        if (uiState.activeQueueCount > 0) {
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color(0xFFFFFBEB)),
                    border = BorderStroke(1.dp, Color(0xFFFCD34D)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "${uiState.activeQueueCount} Outbox Operation(s) Pending Confirmation",
                                fontWeight = FontWeight.SemiBold,
                                color = Color(0xFF92400E),
                                style = MaterialTheme.typography.bodyMedium
                            )
                            Text(
                                text = "Queued edits and draft payments are NOT yet posted to ERP ledger.",
                                color = Color(0xFF78350F),
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                        Spacer(Modifier.width(8.dp))
                        Button(onClick = onSyncNow) {
                            Text("Sync")
                        }
                    }
                }
            }
        }

        if (canReadSalesSummary) {
            item {
                val summary = uiState.salesSummary
                SectionHeader("Sales & Cash Collection")
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    KpiCard(
                        title = "Invoiced",
                        value = formatCurrency(summary?.totalInvoiced ?: 0.0, currency),
                        subtitle = "${summary?.invoicesCount ?: 0} invoices",
                        modifier = Modifier.weight(1f)
                    )
                    KpiCard(
                        title = "Collected",
                        value = formatCurrency(summary?.totalCollected ?: 0.0, currency),
                        subtitle = "${summary?.ordersCount ?: 0} orders",
                        modifier = Modifier.weight(1f)
                    )
                }
                Spacer(Modifier.height(10.dp))
                KpiCard(
                    title = "Outstanding Receivables",
                    value = formatCurrency(summary?.outstandingReceivables ?: 0.0, currency),
                    subtitle = if (scope?.hasPermission("sales:payment:manage", companyId, branchId) == true) {
                        "Authorized to record customer payments"
                    } else {
                        "Read-only visibility"
                    },
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }

        if (canReadCrmDash) {
            item {
                val kpis = uiState.crmDashboard?.kpis
                SectionHeader("CRM Pipeline & Follow-Ups")
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    KpiCard(
                        title = "Active Pipeline",
                        value = formatCurrency(kpis?.totalPipelineValue ?: 0.0, currency),
                        subtitle = "${kpis?.totalLeadsCount ?: 0} leads · ${String.format(Locale.US, "%.1f", kpis?.conversionRatePercent ?: 0.0)}% conv",
                        modifier = Modifier.weight(1f)
                    )
                    KpiCard(
                        title = "Follow-Ups Due",
                        value = "${kpis?.pendingFollowUpsCount ?: 0}",
                        subtitle = "${kpis?.overdueFollowUpsCount ?: 0} overdue · ${kpis?.customersCount ?: 0} customers",
                        modifier = Modifier.weight(1f)
                    )
                }
            }

            val stages = uiState.crmDashboard?.stageBreakdown.orEmpty()
            if (stages.isNotEmpty()) {
                item {
                    Card(
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text("Pipeline Stage Breakdown", fontWeight = FontWeight.SemiBold)
                            stages.forEach { st ->
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text("${st.stageName} (${st.count})", style = MaterialTheme.typography.bodySmall)
                                    Text(
                                        formatCurrency(st.expectedValue, currency),
                                        style = MaterialTheme.typography.bodySmall,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        if (!canReadCrmDash && !canReadSalesSummary && scope != null) {
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Text("Scoped Role View", fontWeight = FontWeight.SemiBold)
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = "Your role does not include executive KPI read permissions. Use the authorized operational modules below.",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color(0xFF475569)
                        )
                    }
                }
            }
        }

        item {
            SectionHeader("Quick Modules")
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (canOpenCrm) {
                    QuickModuleTile(
                        icon = Icons.Default.People,
                        title = "Customers, Leads, Follow-Ups & Tasks",
                        subtitle = "Offline-first capture, stage moves & call logs",
                        onClick = { onNavigate(MobileDestination.CrmAndTasks) }
                    )
                }
                if (canOpenSalesOrStock) {
                    QuickModuleTile(
                        icon = Icons.Default.Inventory2,
                        title = "Orders, Payments, Products & Stock",
                        subtitle = "Delivery tracking, live warehouse availability & receipts",
                        onClick = { onNavigate(MobileDestination.SalesAndStock) }
                    )
                }
                if (canOpenApprovalsOrAi) {
                    QuickModuleTile(
                        icon = Icons.Default.AutoAwesome,
                        title = "Approvals, Alerts & AI Copilot",
                        subtitle = "Workflow sign-offs & permission-safe ERP insights",
                        onClick = { onNavigate(MobileDestination.ApprovalsAndAi) }
                    )
                }
                QuickModuleTile(
                    icon = Icons.Default.Sync,
                    title = "Sync Queue, Conflict Resolver & Profile",
                    subtitle = "${uiState.activeQueueCount} pending queue item(s) · Manage sessions",
                    onClick = { onNavigate(MobileDestination.QueueAndProfile) }
                )
            }
        }
    }
}

@Composable
fun SectionHeader(title: String) {
    Text(
        text = title,
        style = MaterialTheme.typography.titleSmall,
        fontWeight = FontWeight.Bold,
        color = Color(0xFF0F172A),
        modifier = Modifier.padding(vertical = 4.dp)
    )
}

@Composable
fun KpiCard(
    title: String,
    value: String,
    subtitle: String,
    modifier: Modifier = Modifier
) {
    Card(
        colors = CardDefaults.cardColors(containerColor = Color.White),
        border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
        modifier = modifier
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Text(title, style = MaterialTheme.typography.labelMedium, color = Color(0xFF475569))
            Spacer(Modifier.height(4.dp))
            Text(
                text = value,
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Spacer(Modifier.height(2.dp))
            Text(
                text = subtitle,
                style = MaterialTheme.typography.labelSmall,
                color = Color(0xFF64748B)
            )
        }
    }
}

@Composable
private fun QuickModuleTile(
    icon: ImageVector,
    title: String,
    subtitle: String,
    onClick: () -> Unit
) {
    Card(
        colors = CardDefaults.cardColors(containerColor = Color.White),
        border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onClick() }
    ) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Surface(
                color = Color(0xFFCCFBF1),
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.size(40.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                }
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(title, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyMedium)
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = Color(0xFF475569))
            }
            Icon(Icons.Default.ChevronRight, contentDescription = null, tint = Color(0xFF64748B))
        }
    }
}

fun formatCurrency(amount: Double, currency: String = "USD"): String =
    "${currency.uppercase()} ${String.format(Locale.US, "%,.2f", amount)}"
