package com.salesflow.erp.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.salesflow.erp.core.model.SystemInfoDto
import com.salesflow.erp.core.network.SalesFlowApiClient
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FoundationHomeScreen(apiClient: SalesFlowApiClient) {
    val scope = rememberCoroutineScope()
    var healthStatus by remember { mutableStateOf("Checking...") }
    var systemInfo by remember { mutableStateOf<SystemInfoDto?>(null) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    suspend fun refreshStatus() {
        errorMessage = null
        val healthResult = apiClient.fetchHealthStatus()
        healthStatus = healthResult.fold(
            onSuccess = { it.status },
            onFailure = { "Unreachable (${it.message ?: "offline"})" }
        )

        val infoResult = apiClient.fetchSystemInfo()
        infoResult.fold(
            onSuccess = { systemInfo = it },
            onFailure = {
                systemInfo = null
                errorMessage = it.message
            }
        )
    }

    LaunchedEffect(Unit) {
        refreshStatus()
    }

    Scaffold(
        topBar = {
            TopAppBar(title = { Text("SalesFlow ERP · Foundation") })
        }
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text("Client Environment", style = MaterialTheme.typography.titleMedium)
                    Text("Profile: ${apiClient.config.environment}")
                    Text("Version: ${apiClient.config.versionName}")
                    Text("API Base: ${apiClient.config.apiBaseUrl}")
                }
            }

            Card(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text("Backend Connectivity", style = MaterialTheme.typography.titleMedium)
                    Text("Health Probe: $healthStatus")
                    systemInfo?.let { info ->
                        Text("Service: ${info.name} (v${info.version})")
                        Text("API Version: v${info.apiVersion} · Env: ${info.environment}")
                    }
                    errorMessage?.let { msg ->
                        Text(
                            text = "Note: $msg",
                            color = MaterialTheme.colorScheme.error
                        )
                    }
                }
            }

            Button(
                onClick = { scope.launch { refreshStatus() } },
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Check API Connection")
            }
        }
    }
}
