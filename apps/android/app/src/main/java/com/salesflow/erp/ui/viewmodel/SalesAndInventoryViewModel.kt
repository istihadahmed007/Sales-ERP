package com.salesflow.erp.ui.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.salesflow.erp.core.database.*
import com.salesflow.erp.core.model.BankAccountDto
import com.salesflow.erp.core.model.LowStockAlertDto
import com.salesflow.erp.core.model.SalesPaymentAllocationInputDto
import com.salesflow.erp.core.model.TenantAccessScopeDto
import com.salesflow.erp.core.storage.SessionStore
import com.salesflow.erp.data.repository.AuthAndWorkspaceRepository
import com.salesflow.erp.data.repository.MutationDispatchResult
import com.salesflow.erp.data.repository.SalesAndCatalogRepository
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch

data class SalesAndStockUiState(
    val orders: List<SalesOrderEntity> = emptyList(),
    val invoices: List<SalesInvoiceEntity> = emptyList(),
    val payments: List<SalesPaymentEntity> = emptyList(),
    val products: List<ProductEntity> = emptyList(),
    val stockBalances: List<StockBalanceEntity> = emptyList(),
    val bankAccounts: List<BankAccountDto> = emptyList(),
    val lowStockAlerts: List<LowStockAlertDto> = emptyList(),
    val searchQuery: String = "",
    val busy: Boolean = false,
    val feedback: MutationDispatchResult? = null,
    val errorMessage: String? = null
)

@OptIn(ExperimentalCoroutinesApi::class)
class SalesAndInventoryViewModel(
    private val sessionStore: SessionStore,
    private val salesRepo: SalesAndCatalogRepository,
    private val authRepo: AuthAndWorkspaceRepository
) : ViewModel() {

    private val searchQuery = MutableStateFlow("")
    private val bankAccounts = MutableStateFlow<List<BankAccountDto>>(emptyList())
    private val lowStockAlerts = MutableStateFlow<List<LowStockAlertDto>>(emptyList())
    private val busy = MutableStateFlow(false)
    private val feedback = MutableStateFlow<MutationDispatchResult?>(null)
    private val errorMessage = MutableStateFlow<String?>(null)

    private val localDataFlow = sessionStore.sessionFlow.flatMapLatest { sess ->
        val tId = sess.activeTenantId
        if (!sess.isAuthenticated || tId.isNullOrBlank()) {
            flowOf(SalesBundle())
        } else {
            combine(
                salesRepo.observeOrders(tId, sess.activeCompanyId),
                salesRepo.observeInvoices(tId, sess.activeCompanyId),
                salesRepo.observePayments(tId, sess.activeCompanyId),
                salesRepo.observeProducts(tId, sess.activeCompanyId),
                salesRepo.observeStockBalances(tId, sess.activeCompanyId)
            ) { orders, invoices, payments, products, stock ->
                SalesBundle(orders, invoices, payments, products, stock)
            }
        }
    }

    val uiState: StateFlow<SalesAndStockUiState> = combine(
        localDataFlow,
        searchQuery,
        bankAccounts,
        lowStockAlerts,
        busy,
        feedback,
        errorMessage
    ) { arr ->
        val bundle = arr[0] as SalesBundle
        val q = (arr[1] as String).trim()
        @Suppress("UNCHECKED_CAST")
        val banks = arr[2] as List<BankAccountDto>
        @Suppress("UNCHECKED_CAST")
        val alerts = arr[3] as List<LowStockAlertDto>
        val isBusy = arr[4] as Boolean
        val fb = arr[5] as MutationDispatchResult?
        val err = arr[6] as String?

        val filteredProducts = if (q.isBlank()) {
            bundle.products
        } else {
            bundle.products.filter { p ->
                p.name.contains(q, ignoreCase = true) ||
                    p.sku.contains(q, ignoreCase = true) ||
                    (p.barcode?.contains(q, ignoreCase = true) == true)
            }
        }

        val filteredStock = if (q.isBlank()) {
            bundle.stock
        } else {
            bundle.stock.filter { s ->
                s.productName.contains(q, ignoreCase = true) ||
                    s.productSku.contains(q, ignoreCase = true) ||
                    s.warehouseName.contains(q, ignoreCase = true)
            }
        }

        SalesAndStockUiState(
            orders = bundle.orders,
            invoices = bundle.invoices,
            payments = bundle.payments,
            products = filteredProducts,
            stockBalances = filteredStock,
            bankAccounts = banks,
            lowStockAlerts = alerts,
            searchQuery = q,
            busy = isBusy,
            feedback = fb,
            errorMessage = err
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), SalesAndStockUiState())

    fun updateSearchQuery(query: String) {
        searchQuery.value = query
    }

    fun refreshSalesAndBilling() {
        viewModelScope.launch {
            val sess = sessionStore.current()
            val tenantId = sess.activeTenantId ?: return@launch
            busy.value = true
            errorMessage.value = null
            salesRepo.refreshOrdersAndBilling(tenantId, sess.activeCompanyId).fold(
                onSuccess = { bankAccounts.value = it },
                onFailure = { errorMessage.value = it.message }
            )
            busy.value = false
        }
    }

    fun refreshCatalogAndStock(remoteSearch: String? = null) {
        viewModelScope.launch {
            val sess = sessionStore.current()
            val tenantId = sess.activeTenantId ?: return@launch
            busy.value = true
            errorMessage.value = null
            salesRepo.refreshCatalogAndStock(tenantId, sess.activeCompanyId, remoteSearch).fold(
                onSuccess = { lowStockAlerts.value = it },
                onFailure = { errorMessage.value = it.message }
            )
            busy.value = false
        }
    }

    fun recordAuthorizedPayment(
        customerId: String,
        customerName: String,
        invoiceId: String?,
        bankAccountId: String?,
        paymentMethod: String,
        amount: Double,
        referenceNumber: String?,
        notes: String?,
        accessScope: TenantAccessScopeDto?
    ) {
        viewModelScope.launch {
            val sess = sessionStore.current()
            val tenantId = sess.activeTenantId ?: return@launch
            val companyId = sess.activeCompanyId ?: run {
                errorMessage.value = "Select a company first."
                return@launch
            }
            busy.value = true
            val allocations = if (!invoiceId.isNullOrBlank()) {
                listOf(SalesPaymentAllocationInputDto(invoiceId, amount))
            } else {
                emptyList()
            }
            feedback.value = salesRepo.submitAuthorizedPayment(
                tenantId = tenantId,
                companyId = companyId,
                branchId = sess.activeBranchId,
                accessScope = accessScope,
                customerId = customerId,
                customerName = customerName,
                bankAccountId = bankAccountId,
                paymentMethod = paymentMethod,
                currency = sess.activeCompanyCurrency,
                amount = amount,
                referenceNumber = referenceNumber,
                notes = notes,
                allocations = allocations
            )
            busy.value = false
        }
    }

    fun clearFeedback() {
        feedback.value = null
        errorMessage.value = null
    }

    private data class SalesBundle(
        val orders: List<SalesOrderEntity> = emptyList(),
        val invoices: List<SalesInvoiceEntity> = emptyList(),
        val payments: List<SalesPaymentEntity> = emptyList(),
        val products: List<ProductEntity> = emptyList(),
        val stock: List<StockBalanceEntity> = emptyList()
    )

    class Factory(
        private val sessionStore: SessionStore,
        private val salesRepo: SalesAndCatalogRepository,
        private val authRepo: AuthAndWorkspaceRepository
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T =
            SalesAndInventoryViewModel(sessionStore, salesRepo, authRepo) as T
    }
}
