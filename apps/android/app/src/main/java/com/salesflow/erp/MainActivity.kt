package com.salesflow.erp

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.salesflow.erp.fcm.NotificationChannels
import com.salesflow.erp.ui.components.ConnectivityStatusBanner
import com.salesflow.erp.ui.screens.*
import com.salesflow.erp.ui.theme.SalesFlowTheme
import com.salesflow.erp.ui.viewmodel.ApprovalsAiAndProfileViewModel
import com.salesflow.erp.ui.viewmodel.CrmWorkViewModel
import com.salesflow.erp.ui.viewmodel.SalesAndInventoryViewModel
import com.salesflow.erp.ui.viewmodel.SessionAndDashboardViewModel

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val container = (application as SalesFlowApp).container
        val deepLinkTab = intent?.getStringExtra("target_tab")

        setContent {
            SalesFlowTheme {
                SalesFlowRootApp(container = container, initialTargetTab = deepLinkTab)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SalesFlowRootApp(
    container: AppContainer,
    initialTargetTab: String?
) {
    val context = LocalContext.current

    val sessionVm: SessionAndDashboardViewModel = viewModel(
        factory = SessionAndDashboardViewModel.Factory(
            authRepo = container.authAndWorkspaceRepository,
            approvalsRepo = container.approvalsRepository,
            connectivity = container.connectivityMonitor
        )
    )
    val crmVm: CrmWorkViewModel = viewModel(
        factory = CrmWorkViewModel.Factory(
            sessionStore = container.sessionStore,
            crmRepo = container.crmRepository
        )
    )
    val salesVm: SalesAndInventoryViewModel = viewModel(
        factory = SalesAndInventoryViewModel.Factory(
            sessionStore = container.sessionStore,
            salesRepo = container.salesAndCatalogRepository,
            authRepo = container.authAndWorkspaceRepository
        )
    )
    val governanceVm: ApprovalsAiAndProfileViewModel = viewModel(
        factory = ApprovalsAiAndProfileViewModel.Factory(
            sessionStore = container.sessionStore,
            approvalsRepo = container.approvalsRepository,
            authRepo = container.authAndWorkspaceRepository
        )
    )

    val shellState by sessionVm.uiState.collectAsState()
    val crmState by crmVm.uiState.collectAsState()
    val salesState by salesVm.uiState.collectAsState()
    val governanceState by governanceVm.uiState.collectAsState()

    val notificationPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
        onResult = { }
    )

    LaunchedEffect(shellState.session.isAuthenticated) {
        if (shellState.session.isAuthenticated) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
                PackageManager.PERMISSION_GRANTED
            ) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
            NotificationChannels.fetchAndSyncFcmToken(context) { token ->
                sessionVm.registerPushToken(token)
            }
            sessionVm.refreshDashboard()
        }
    }

    if (!shellState.session.isAuthenticated) {
        LoginScreen(
            uiState = shellState,
            apiClient = container.apiClient,
            onLogin = { email, password -> sessionVm.login(email, password) },
            onDismissError = { sessionVm.clearNotices() }
        )
        return
    }

    val navController = rememberNavController()
    val navBackStack by navController.currentBackStackEntryAsState()
    val currentRoute = navBackStack?.destination?.route ?: MobileDestination.Dashboard.route
    var showWorkspaceDialog by remember { mutableStateOf(false) }

    LaunchedEffect(initialTargetTab) {
        if (initialTargetTab == "approvals") {
            navController.navigate(MobileDestination.ApprovalsAndAi.route) {
                launchSingleTop = true
            }
        }
    }

    val pendingApprovalsAndUnread = remember(governanceState.approvals, governanceState.notifications) {
        val pendingCount = governanceState.approvals.count {
            it.status.equals("PENDING", ignoreCase = true) ||
                it.status.equals("PENDING_APPROVAL", ignoreCase = true) ||
                it.status.equals("PROPOSED", ignoreCase = true)
        }
        val unreadCount = governanceState.notifications.count { !it.isRead }
        pendingCount + unreadCount
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(
                            text = shellState.session.activeCompanyName ?: shellState.session.activeTenantName ?: "SalesFlow ERP",
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            style = MaterialTheme.typography.titleMedium
                        )
                        Text(
                            text = buildString {
                                append(shellState.session.activeTenantName ?: "Workspace")
                                shellState.session.activeBranchName?.let { append(" · $it") }
                            },
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFF475569)
                        )
                    }
                },
                actions = {
                    IconButton(onClick = { showWorkspaceDialog = true }) {
                        Icon(Icons.Default.Apartment, contentDescription = "Switch Workspace")
                    }
                    IconButton(
                        onClick = {
                            navController.navigate(MobileDestination.QueueAndProfile.route) {
                                launchSingleTop = true
                            }
                        }
                    ) {
                        BadgedBox(
                            badge = {
                                if (shellState.activeQueueCount > 0) {
                                    Badge { Text("${shellState.activeQueueCount}") }
                                }
                            }
                        ) {
                            Icon(Icons.Default.Sync, contentDescription = "Sync Queue")
                        }
                    }
                }
            )
        },
        bottomBar = {
            NavigationBar {
                MobileDestination.entries.forEach { dest ->
                    val icon = when (dest) {
                        MobileDestination.Dashboard -> Icons.Default.Dashboard
                        MobileDestination.CrmAndTasks -> Icons.Default.People
                        MobileDestination.SalesAndStock -> Icons.Default.Inventory2
                        MobileDestination.ApprovalsAndAi -> Icons.Default.AutoAwesome
                        MobileDestination.QueueAndProfile -> Icons.Default.Person
                    }
                    val badgeCount = when (dest) {
                        MobileDestination.ApprovalsAndAi -> pendingApprovalsAndUnread
                        MobileDestination.QueueAndProfile -> shellState.activeQueueCount
                        else -> 0
                    }
                    NavigationBarItem(
                        selected = currentRoute == dest.route,
                        onClick = {
                            navController.navigate(dest.route) {
                                popUpTo(MobileDestination.Dashboard.route) { saveState = true }
                                launchSingleTop = true
                                restoreState = true
                            }
                        },
                        icon = {
                            BadgedBox(
                                badge = {
                                    if (badgeCount > 0) {
                                        Badge { Text("$badgeCount") }
                                    }
                                }
                            ) {
                                Icon(icon, contentDescription = dest.label)
                            }
                        },
                        label = { Text(dest.label, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    )
                }
            }
        }
    ) { paddingValues ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(paddingValues)
        ) {
            ConnectivityStatusBanner(
                isOnline = shellState.isOnline,
                pendingQueueCount = shellState.activeQueueCount,
                onOpenQueue = {
                    navController.navigate(MobileDestination.QueueAndProfile.route) {
                        launchSingleTop = true
                    }
                }
            )

            NavHost(
                navController = navController,
                startDestination = MobileDestination.Dashboard.route,
                modifier = Modifier.weight(1f)
            ) {
                composable(MobileDestination.Dashboard.route) {
                    RoleBasedDashboardScreen(
                        uiState = shellState,
                        onRefresh = { sessionVm.refreshDashboard() },
                        onSyncNow = { sessionVm.syncQueueNow() },
                        onOpenWorkspaceSwitcher = { showWorkspaceDialog = true },
                        onNavigate = { target ->
                            navController.navigate(target.route) {
                                launchSingleTop = true
                            }
                        }
                    )
                }

                composable(MobileDestination.CrmAndTasks.route) {
                    CrmAndTasksScreen(
                        uiState = crmState,
                        accessScope = shellState.accessScope,
                        activeCompanyId = shellState.session.activeCompanyId,
                        activeBranchId = shellState.session.activeBranchId,
                        currency = shellState.session.activeCompanyCurrency,
                        viewModel = crmVm
                    )
                }

                composable(MobileDestination.SalesAndStock.route) {
                    OrdersPaymentsStockScreen(
                        uiState = salesState,
                        accessScope = shellState.accessScope,
                        activeCompanyId = shellState.session.activeCompanyId,
                        activeBranchId = shellState.session.activeBranchId,
                        currency = shellState.session.activeCompanyCurrency,
                        viewModel = salesVm
                    )
                }

                composable(MobileDestination.ApprovalsAndAi.route) {
                    ApprovalsAndAiScreen(
                        uiState = governanceState,
                        isOnline = shellState.isOnline,
                        accessScope = shellState.accessScope,
                        activeCompanyId = shellState.session.activeCompanyId,
                        activeBranchId = shellState.session.activeBranchId,
                        viewModel = governanceVm
                    )
                }

                composable(MobileDestination.QueueAndProfile.route) {
                    SyncQueueAndProfileScreen(
                        uiState = governanceState,
                        isOnline = shellState.isOnline,
                        activeTenantName = shellState.session.activeTenantName,
                        activeCompanyName = shellState.session.activeCompanyName,
                        activeBranchName = shellState.session.activeBranchName,
                        accessScope = shellState.accessScope,
                        viewModel = governanceVm,
                        onOpenWorkspaceSwitcher = { showWorkspaceDialog = true },
                        onLogout = { sessionVm.logout() }
                    )
                }
            }
        }
    }

    if (showWorkspaceDialog) {
        WorkspaceSwitcherDialog(
            tenants = shellState.tenants,
            companies = shellState.companies,
            branches = shellState.branches,
            activeTenantId = shellState.session.activeTenantId,
            activeCompanyId = shellState.session.activeCompanyId,
            activeBranchId = shellState.session.activeBranchId,
            onSelectTenant = { sessionVm.switchTenant(it) },
            onSelectCompany = { sessionVm.switchCompany(it) },
            onSelectBranch = { sessionVm.switchBranch(it) },
            onDismiss = { showWorkspaceDialog = false }
        )
    }
}
