package com.salesflow.erp.fcm

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.salesflow.erp.MainActivity
import com.salesflow.erp.SalesFlowApp
import com.salesflow.erp.core.model.RegisterPushTokenRequest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlin.random.Random

class SalesFlowFirebaseMessagingService : FirebaseMessagingService() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        val app = application as? SalesFlowApp ?: return
        serviceScope.launch {
            app.container.sessionStore.saveFcmToken(token)
            val state = app.container.sessionStore.current()
            if (state.isAuthenticated) {
                runCatching {
                    app.container.api.registerPushToken(
                        RegisterPushTokenRequest(
                            pushToken = token,
                            provider = "FCM",
                            deviceName = "${Build.MANUFACTURER} ${Build.MODEL}"
                        )
                    )
                }
            }
        }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        val data = message.data
        val title = message.notification?.title ?: data["title"] ?: "SalesFlow Approval Alert"
        val body = message.notification?.body ?: data["message"] ?: "An approval or business alert requires review."

        NotificationChannels.postNotification(
            context = applicationContext,
            title = title,
            body = body,
            deepLinkTab = data["tab"] ?: "approvals"
        )

        val app = application as? SalesFlowApp ?: return
        serviceScope.launch {
            val session = app.container.sessionStore.current()
            val tenantId = data["tenantId"] ?: session.activeTenantId
            if (session.isAuthenticated && !tenantId.isNullOrBlank()) {
                runCatching {
                    app.container.approvalsRepository.refreshAll(tenantId, session.activeCompanyId)
                }
            }
        }
    }
}

object NotificationChannels {
    const val CHANNEL_APPROVALS = "salesflow_approvals"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_APPROVALS,
                "Approvals & ERP Alerts",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Real-time notifications for workflow approvals, AI proposals, quotations, and overdue follow-ups."
            }
            val manager = context.getSystemService(NotificationManager::class.java)
            manager?.createNotificationChannel(channel)
        }
    }

    fun postNotification(
        context: Context,
        title: String,
        body: String,
        deepLinkTab: String = "approvals"
    ) {
        ensureChannels(context)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            return
        }

        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("target_tab", deepLinkTab)
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            Random.nextInt(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, CHANNEL_APPROVALS)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        NotificationManagerCompat.from(context).notify(Random.nextInt(), notification)
    }

    /**
     * Safely registers the FCM token once Google Firebase is configured on the app;
     * degrades gracefully cleanly if `google-services.json` is not bundled in local dev builds.
     */
    fun fetchAndSyncFcmToken(
        context: Context,
        onTokenReady: (String) -> Unit
    ) {
        runCatching {
            if (FirebaseApp.getApps(context).isEmpty()) return
            FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                if (!token.isNullOrBlank()) {
                    onTokenReady(token)
                }
            }
        }
    }
}
