package com.salesflow.erp.core.sync

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

interface ConnectivityStateProvider {
    val isOnline: StateFlow<Boolean>
    fun isCurrentlyOnline(): Boolean
}

class AndroidConnectivityMonitor(context: Context) : ConnectivityStateProvider {
    private val connectivityManager =
        context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private val _isOnline = MutableStateFlow(computeOnlineState())
    override val isOnline: StateFlow<Boolean> = _isOnline.asStateFlow()

    var onNetworkRestored: (() -> Unit)? = null

    private val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            val wasOffline = !_isOnline.value
            _isOnline.value = computeOnlineState()
            if (wasOffline && _isOnline.value) {
                onNetworkRestored?.invoke()
            }
        }

        override fun onLost(network: Network) {
            _isOnline.value = computeOnlineState()
        }

        override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
            val wasOffline = !_isOnline.value
            _isOnline.value = computeOnlineState()
            if (wasOffline && _isOnline.value) {
                onNetworkRestored?.invoke()
            }
        }
    }

    init {
        runCatching { connectivityManager.registerDefaultNetworkCallback(callback) }
    }

    override fun isCurrentlyOnline(): Boolean = computeOnlineState()

    private fun computeOnlineState(): Boolean {
        val network = connectivityManager.activeNetwork ?: return false
        val caps = connectivityManager.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }
}
