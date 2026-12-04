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
import com.salesflow.erp.core.model.BankAccountDto
import com.salesflow.erp.core.model.LowStockAlertDto
import com.salesflow.erp.core.model.TenantAccessScopeDto
import com.salesflow.erp.ui.components.DispatchFeedbackCard
import com.salesflow.erp.ui.components.SyncStatusBadge
import com.salesflow.erp.ui.viewmodel.SalesAndInventoryViewModel
import com.salesflow.erp.ui.viewmodel.SalesAndStockUiState

private enum class SalesStockTab(val label: String) {
    ORDERS("Orders"),
    PAYMENTS("Invoices & Payments"),
    CATALOG_STOCK("Products & Stock")
}

@Composable
fun OrdersPaymentsStockScreen(
    uiState: SalesAndStockUiState,
    accessScope: TenantAccessScopeDto?,
    activeCompanyId: String?,
    activeBranchId: String?,
    currency: String,
    viewModel: SalesAndInventoryViewModel
) {
    var selectedTab by remember { mutableStateOf(SalesStockTab.ORDERS) }
    var paymentTargetInvoice by remember { mutableStateOf<SalesInvoiceEntity?>(null) }
    var showPaymentDialog by remember { mutableStateOf(false) }

    val canRecordPayment = accessScope?.hasPermission("sales:payment:manage", activeCompanyId, activeBranchId) == true

    LaunchedEffect(activeCompanyId) {
        if (!activeCompanyId.isNullOrBlank()) {
            viewModel.refreshSalesAndBilling()
            viewModel.refreshCatalogAndStock(null)
        }
    }

    Scaffold(
        floatingActionButton = {
            if (selectedTab == SalesStockTab.PAYMENTS && canRecordPayment && uiState.invoices.isNotEmpty()) {
                ExtendedFloatingActionButton(
                    onClick = {
                        paymentTargetInvoice = uiState.invoices.firstOrNull { it.balanceAmount > 0.0 }
                            ?: uiState.invoices.firstOrNull()
                        showPaymentDialog = true
                    },
                    icon = { Icon(Icons.Default.Payments, contentDescription = null) },
                    text = { Text("Record Payment") }
                )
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
                    text = "Orders, Payments & Inventory",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold
                )
                TextButton(
                    onClick = {
                        if (selectedTab == SalesStockTab.CATALOG_STOCK) {
                            viewModel.refreshCatalogAndStock(uiState.searchQuery.ifBlank { null })
                        } else {
                            viewModel.refreshSalesAndBilling()
                        }
                    },
                    enabled = !uiState.busy
                ) {
                    Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(if (uiState.busy) "Syncing..." else "Refresh")
                }
            }

            TabRow(selectedTabIndex = selectedTab.ordinal) {
                SalesStockTab.entries.forEach { tab ->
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
                    SalesStockTab.ORDERS -> OrdersTrackingList(uiState.orders, currency)
                    SalesStockTab.PAYMENTS -> InvoicesAndPaymentsView(
                        invoices = uiState.invoices,
                        payments = uiState.payments,
                        canRecordPayment = canRecordPayment,
                        currency = currency,
                        onPayInvoice = { inv ->
                            paymentTargetInvoice = inv
                            showPaymentDialog = true
                        }
                    )
                    SalesStockTab.CATALOG_STOCK -> CatalogAndStockView(
                        searchQuery = uiState.searchQuery,
                        products = uiState.products,
                        stockBalances = uiState.stockBalances,
                        lowStockAlerts = uiState.lowStockAlerts,
                        currency = currency,
                        onSearchQueryChange = { viewModel.updateSearchQuery(it) },
                        onRemoteSearch = { viewModel.refreshCatalogAndStock(uiState.searchQuery.ifBlank { null }) }
                    )
                }
            }
        }
    }

    if (showPaymentDialog) {
        val invoice = paymentTargetInvoice
        if (invoice != null) {
            RecordAuthorizedPaymentDialog(
                invoice = invoice,
                bankAccounts = uiState.bankAccounts,
                currency = invoice.currency.ifBlank { currency },
                onDismiss = { showPaymentDialog = false },
                onSubmit = { bankId, method, amount, ref, notes ->
                    viewModel.recordAuthorizedPayment(
                        customerId = invoice.customerId,
                        customerName = invoice.customerName,
                        invoiceId = invoice.id,
                        bankAccountId = bankId,
                        paymentMethod = method,
                        amount = amount,
                        referenceNumber = ref,
                        notes = notes,
                        accessScope = accessScope
                    )
                    showPaymentDialog = false
                }
            )
        }
    }
}

@Composable
private fun OrdersTrackingList(orders: List<SalesOrderEntity>, currency: String) {
    if (orders.isEmpty()) {
        EmptyStateCard("No sales orders cached for this company.")
        return
    }
    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 84.dp)
    ) {
        items(orders, key = { it.id }) { order ->
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(order.orderNumber, fontWeight = FontWeight.Bold)
                        Text(
                            formatCurrency(order.totalAmount, order.currency.ifBlank { currency }),
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.primary
                        )
                    }
                    Text(order.customerName, style = MaterialTheme.typography.bodySmall)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Order: ${order.status}", style = MaterialTheme.typography.labelSmall, color = Color(0xFF0F766E))
                        Text("Fulfillment: ${order.fulfillmentStatus}", style = MaterialTheme.typography.labelSmall, color = Color(0xFF475569))
                    }
                    val tracking = listOfNotNull(order.carrierName, order.trackingNumber).joinToString(" · ")
                    if (tracking.isNotBlank()) {
                        Text("Delivery Tracking: $tracking", style = MaterialTheme.typography.labelSmall, color = Color(0xFF1D4ED8))
                    }
                }
            }
        }
    }
}

@Composable
private fun InvoicesAndPaymentsView(
    invoices: List<SalesInvoiceEntity>,
    payments: List<SalesPaymentEntity>,
    canRecordPayment: Boolean,
    currency: String,
    onPayInvoice: (SalesInvoiceEntity) -> Unit
) {
    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 88.dp)
    ) {
        if (!canRecordPayment) {
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color(0xFFF1F5F9)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "Read-only financial access: recording payments requires `sales:payment:manage` permission.",
                        style = MaterialTheme.typography.bodySmall,
                        color = Color(0xFF475569),
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        }

        item { SectionHeader("Recent Payment Receipts & Drafts") }
        if (payments.isEmpty()) {
            item { EmptyStateCard("No customer payments cached yet.") }
        } else {
            items(payments, key = { it.id }) { pay ->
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
                            Text(
                                text = pay.paymentNumber.ifBlank { "Payment Receipt" },
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.weight(1f)
                            )
                            SyncStatusBadge(status = pay.syncStatus)
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text("${pay.customerName} · ${pay.paymentMethod}", style = MaterialTheme.typography.bodySmall)
                            Text(
                                formatCurrency(pay.amount, pay.currency.ifBlank { currency }),
                                fontWeight = FontWeight.Bold
                            )
                        }
                        if (pay.syncStatus != SyncStatus.CONFIRMED) {
                            Text(
                                text = "Local state: ${pay.status} (NOT confirmed in server accounting ledger yet)",
                                style = MaterialTheme.typography.labelSmall,
                                color = Color(0xFF92400E)
                            )
                        }
                        pay.syncError?.let {
                            Text(it, style = MaterialTheme.typography.labelSmall, color = Color(0xFF991B1B))
                        }
                    }
                }
            }
        }

        item {
            Spacer(Modifier.height(4.dp))
            SectionHeader("Customer Invoices")
        }
        if (invoices.isEmpty()) {
            item { EmptyStateCard("No sales invoices cached yet.") }
        } else {
            items(invoices, key = { it.id }) { inv ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(inv.invoiceNumber, fontWeight = FontWeight.Bold)
                            Text(inv.status, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                        }
                        Text(inv.customerName, style = MaterialTheme.typography.bodySmall)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column {
                                Text(
                                    "Total: ${formatCurrency(inv.totalAmount, inv.currency.ifBlank { currency })}",
                                    style = MaterialTheme.typography.labelSmall
                                )
                                Text(
                                    "Balance Due: ${formatCurrency(inv.balanceAmount, inv.currency.ifBlank { currency })}",
                                    style = MaterialTheme.typography.bodySmall,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (inv.balanceAmount > 0.0) Color(0xFF991B1B) else Color(0xFF166534)
                                )
                            }
                            if (canRecordPayment && inv.balanceAmount > 0.0) {
                                FilledTonalButton(onClick = { onPayInvoice(inv) }) {
                                    Text("Collect Payment")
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
private fun CatalogAndStockView(
    searchQuery: String,
    products: List<ProductEntity>,
    stockBalances: List<StockBalanceEntity>,
    lowStockAlerts: List<LowStockAlertDto>,
    currency: String,
    onSearchQueryChange: (String) -> Unit,
    onRemoteSearch: () -> Unit
) {
    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 84.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = onSearchQueryChange,
                    label = { Text("Search name, SKU, barcode, warehouse") },
                    leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                    singleLine = true,
                    modifier = Modifier.weight(1f)
                )
                FilledTonalButton(onClick = onRemoteSearch) {
                    Text("Find")
                }
            }
        }

        if (lowStockAlerts.isNotEmpty()) {
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color(0xFFFEF2F2)),
                    border = BorderStroke(1.dp, Color(0xFFFCA5A5)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            text = "Low-Stock Alerts (${lowStockAlerts.size})",
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF991B1B)
                        )
                        lowStockAlerts.take(5).forEach { alert ->
                            Text(
                                text = "• ${alert.product?.name ?: alert.productId} @ ${alert.warehouse?.name ?: alert.warehouseId}: ${alert.currentAvailable} avail (reorder ${alert.reorderLevel})",
                                style = MaterialTheme.typography.bodySmall,
                                color = Color(0xFF7F1D1D)
                            )
                        }
                    }
                }
            }
        }

        item { SectionHeader("Warehouse Stock Visibility (${stockBalances.size})") }
        if (stockBalances.isEmpty()) {
            item { EmptyStateCard("No warehouse stock balances match your filter.") }
        } else {
            items(stockBalances, key = { it.id }) { bal ->
                val isLow = bal.reorderLevel > 0.0 && bal.availableQuantity <= bal.reorderLevel
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, if (isLow) Color(0xFFFCA5A5) else Color(0xFFE2E8F0)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(bal.productName, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                            Text(
                                text = "Avail: ${bal.availableQuantity}",
                                fontWeight = FontWeight.Bold,
                                color = if (isLow) Color(0xFF991B1B) else Color(0xFF166534)
                            )
                        }
                        Text(
                            text = "SKU: ${bal.productSku} · Warehouse: ${bal.warehouseName} (${bal.warehouseCode})",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color(0xFF475569)
                        )
                        Text(
                            text = "On Hand: ${bal.quantityOnHand} · Reserved: ${bal.quantityReserved} · Avg Cost: ${formatCurrency(bal.averageCost, currency)}",
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFF64748B)
                        )
                    }
                }
            }
        }

        item {
            Spacer(Modifier.height(4.dp))
            SectionHeader("Product Catalog (${products.size})")
        }
        if (products.isEmpty()) {
            item { EmptyStateCard("No products cached matching search query.") }
        } else {
            items(products, key = { it.id }) { prod ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(prod.name, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                            Text(
                                formatCurrency(prod.sellingPrice, currency),
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.primary
                            )
                        }
                        Text(
                            text = "SKU: ${prod.sku}${prod.barcode?.let { " · Barcode: $it" } ?: ""} · ${prod.itemType}",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color(0xFF475569)
                        )
                        val meta = listOfNotNull(prod.categoryName, prod.brandName).joinToString(" · ")
                        if (meta.isNotBlank()) {
                            Text(meta, style = MaterialTheme.typography.labelSmall, color = Color(0xFF64748B))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RecordAuthorizedPaymentDialog(
    invoice: SalesInvoiceEntity,
    bankAccounts: List<BankAccountDto>,
    currency: String,
    onDismiss: () -> Unit,
    onSubmit: (bankAccountId: String?, method: String, amount: Double, referenceNumber: String?, notes: String?) -> Unit
) {
    var selectedBankId by remember { mutableStateOf(bankAccounts.firstOrNull { it.isDefault }?.id ?: bankAccounts.firstOrNull()?.id) }
    var paymentMethod by remember { mutableStateOf("BANK_TRANSFER") }
    var amountText by remember { mutableStateOf(if (invoice.balanceAmount > 0) invoice.balanceAmount.toString() else "") }
    var referenceNumber by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Record Authorized Payment") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "${invoice.customerName} · Invoice ${invoice.invoiceNumber} (Due ${formatCurrency(invoice.balanceAmount, currency)})",
                    style = MaterialTheme.typography.bodySmall,
                    fontWeight = FontWeight.SemiBold
                )
                Surface(color = Color(0xFFFFFBEB), shape = MaterialTheme.shapes.small) {
                    Text(
                        text = "Protected by idempotency key. Queued drafts will NOT show Confirmed until server posting succeeds.",
                        style = MaterialTheme.typography.labelSmall,
                        color = Color(0xFF92400E),
                        modifier = Modifier.padding(8.dp)
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("BANK_TRANSFER", "CASH", "CARD").forEach { method ->
                        FilterChip(
                            selected = paymentMethod == method,
                            onClick = { paymentMethod = method },
                            label = { Text(method.replace("_", " ")) }
                        )
                    }
                }
                if (bankAccounts.isNotEmpty()) {
                    Text("Deposit Account", style = MaterialTheme.typography.labelSmall)
                    bankAccounts.take(3).forEach { acct ->
                        FilterChip(
                            selected = selectedBankId == acct.id,
                            onClick = { selectedBankId = acct.id },
                            label = { Text("${acct.name} (${acct.currency})") }
                        )
                    }
                }
                OutlinedTextField(
                    value = amountText,
                    onValueChange = { amountText = it },
                    label = { Text("Amount ($currency) *") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    singleLine = true
                )
                OutlinedTextField(value = referenceNumber, onValueChange = { referenceNumber = it }, label = { Text("Reference / Tx ID") }, singleLine = true)
                OutlinedTextField(value = notes, onValueChange = { notes = it }, label = { Text("Notes") }, singleLine = true)
            }
        },
        confirmButton = {
            val parsedAmount = amountText.toDoubleOrNull() ?: 0.0
            Button(
                onClick = {
                    onSubmit(
                        selectedBankId,
                        paymentMethod,
                        parsedAmount,
                        referenceNumber.trim().ifBlank { null },
                        notes.trim().ifBlank { null }
                    )
                },
                enabled = parsedAmount > 0.0
            ) { Text("Submit Payment") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}
