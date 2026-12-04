package com.salesflow.erp.core.storage

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.*
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private val Context.salesFlowDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "salesflow_session_prefs"
)

data class SessionState(
    val isAuthenticated: Boolean = false,
    val accessToken: String? = null,
    val refreshToken: String? = null,
    val sessionId: String? = null,
    val userId: String? = null,
    val userEmail: String? = null,
    val userDisplayName: String? = null,
    val activeTenantId: String? = null,
    val activeTenantName: String? = null,
    val activeCompanyId: String? = null,
    val activeCompanyName: String? = null,
    val activeCompanyCurrency: String = "USD",
    val activeBranchId: String? = null,
    val activeBranchName: String? = null,
    val fcmToken: String? = null,
    val lastSyncMillis: Long = 0L
)

/**
 * Encrypts bearer/refresh tokens using Android Keystore AES-256-GCM before storing in DataStore.
 */
object KeystoreTokenCipher {
    private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
    private const val KEY_ALIAS = "salesflow_session_aes_key"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"

    private fun getOrCreateKey(): SecretKey? = runCatching {
        val ks = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
        val existing = ks.getKey(KEY_ALIAS, null) as? SecretKey
        if (existing != null) return@runCatching existing

        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()

        KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER).run {
            init(spec)
            generateKey()
        }
    }.getOrNull()

    fun encrypt(plainText: String?): String? {
        if (plainText.isNullOrBlank()) return null
        val key = getOrCreateKey() ?: return "PLAIN:$plainText"
        return runCatching {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, key)
            val iv = Base64.encodeToString(cipher.iv, Base64.NO_WRAP)
            val encrypted = Base64.encodeToString(
                cipher.doFinal(plainText.toByteArray(Charsets.UTF_8)),
                Base64.NO_WRAP
            )
            "GCM:$iv:$encrypted"
        }.getOrElse { "PLAIN:$plainText" }
    }

    fun decrypt(stored: String?): String? {
        if (stored.isNullOrBlank()) return null
        if (stored.startsWith("PLAIN:")) return stored.removePrefix("PLAIN:")
        if (!stored.startsWith("GCM:")) return stored
        val parts = stored.split(":", limit = 3)
        if (parts.size != 3) return null
        val key = getOrCreateKey() ?: return null
        return runCatching {
            val iv = Base64.decode(parts[1], Base64.NO_WRAP)
            val cipherBytes = Base64.decode(parts[2], Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
            String(cipher.doFinal(cipherBytes), Charsets.UTF_8)
        }.getOrNull()
    }
}

interface SessionStore {
    val sessionFlow: Flow<SessionState>
    suspend fun current(): SessionState
    suspend fun saveLoginSession(
        accessToken: String,
        refreshToken: String,
        sessionId: String,
        userId: String,
        email: String,
        displayName: String
    )
    suspend fun updateTokens(accessToken: String, refreshToken: String)
    suspend fun setActiveTenant(tenantId: String, tenantName: String)
    suspend fun setActiveCompany(companyId: String?, companyName: String?, currency: String = "USD")
    suspend fun setActiveBranch(branchId: String?, branchName: String?)
    suspend fun saveFcmToken(token: String)
    suspend fun updateLastSync(timestampMillis: Long)
    suspend fun clearSession()
}

class DataStoreSessionStore(private val context: Context) : SessionStore {

    private object Keys {
        val ACCESS_TOKEN = stringPreferencesKey("enc_access_token")
        val REFRESH_TOKEN = stringPreferencesKey("enc_refresh_token")
        val SESSION_ID = stringPreferencesKey("session_id")
        val USER_ID = stringPreferencesKey("user_id")
        val USER_EMAIL = stringPreferencesKey("user_email")
        val USER_DISPLAY_NAME = stringPreferencesKey("user_display_name")
        val ACTIVE_TENANT_ID = stringPreferencesKey("active_tenant_id")
        val ACTIVE_TENANT_NAME = stringPreferencesKey("active_tenant_name")
        val ACTIVE_COMPANY_ID = stringPreferencesKey("active_company_id")
        val ACTIVE_COMPANY_NAME = stringPreferencesKey("active_company_name")
        val ACTIVE_COMPANY_CURRENCY = stringPreferencesKey("active_company_currency")
        val ACTIVE_BRANCH_ID = stringPreferencesKey("active_branch_id")
        val ACTIVE_BRANCH_NAME = stringPreferencesKey("active_branch_name")
        val FCM_TOKEN = stringPreferencesKey("fcm_token")
        val LAST_SYNC_MILLIS = longPreferencesKey("last_sync_millis")
    }

    override val sessionFlow: Flow<SessionState> = context.salesFlowDataStore.data.map { prefs ->
        val access = KeystoreTokenCipher.decrypt(prefs[Keys.ACCESS_TOKEN])
        val refresh = KeystoreTokenCipher.decrypt(prefs[Keys.REFRESH_TOKEN])
        SessionState(
            isAuthenticated = !access.isNullOrBlank() && !refresh.isNullOrBlank(),
            accessToken = access,
            refreshToken = refresh,
            sessionId = prefs[Keys.SESSION_ID],
            userId = prefs[Keys.USER_ID],
            userEmail = prefs[Keys.USER_EMAIL],
            userDisplayName = prefs[Keys.USER_DISPLAY_NAME],
            activeTenantId = prefs[Keys.ACTIVE_TENANT_ID],
            activeTenantName = prefs[Keys.ACTIVE_TENANT_NAME],
            activeCompanyId = prefs[Keys.ACTIVE_COMPANY_ID],
            activeCompanyName = prefs[Keys.ACTIVE_COMPANY_NAME],
            activeCompanyCurrency = prefs[Keys.ACTIVE_COMPANY_CURRENCY] ?: "USD",
            activeBranchId = prefs[Keys.ACTIVE_BRANCH_ID],
            activeBranchName = prefs[Keys.ACTIVE_BRANCH_NAME],
            fcmToken = prefs[Keys.FCM_TOKEN],
            lastSyncMillis = prefs[Keys.LAST_SYNC_MILLIS] ?: 0L
        )
    }

    override suspend fun current(): SessionState = sessionFlow.first()

    override suspend fun saveLoginSession(
        accessToken: String,
        refreshToken: String,
        sessionId: String,
        userId: String,
        email: String,
        displayName: String
    ) {
        context.salesFlowDataStore.edit { prefs ->
            KeystoreTokenCipher.encrypt(accessToken)?.let { prefs[Keys.ACCESS_TOKEN] = it }
            KeystoreTokenCipher.encrypt(refreshToken)?.let { prefs[Keys.REFRESH_TOKEN] = it }
            prefs[Keys.SESSION_ID] = sessionId
            prefs[Keys.USER_ID] = userId
            prefs[Keys.USER_EMAIL] = email
            prefs[Keys.USER_DISPLAY_NAME] = displayName
        }
    }

    override suspend fun updateTokens(accessToken: String, refreshToken: String) {
        context.salesFlowDataStore.edit { prefs ->
            KeystoreTokenCipher.encrypt(accessToken)?.let { prefs[Keys.ACCESS_TOKEN] = it }
            KeystoreTokenCipher.encrypt(refreshToken)?.let { prefs[Keys.REFRESH_TOKEN] = it }
        }
    }

    override suspend fun setActiveTenant(tenantId: String, tenantName: String) {
        context.salesFlowDataStore.edit { prefs ->
            val previousTenant = prefs[Keys.ACTIVE_TENANT_ID]
            prefs[Keys.ACTIVE_TENANT_ID] = tenantId
            prefs[Keys.ACTIVE_TENANT_NAME] = tenantName
            if (previousTenant != tenantId) {
                prefs.remove(Keys.ACTIVE_COMPANY_ID)
                prefs.remove(Keys.ACTIVE_COMPANY_NAME)
                prefs.remove(Keys.ACTIVE_BRANCH_ID)
                prefs.remove(Keys.ACTIVE_BRANCH_NAME)
            }
        }
    }

    override suspend fun setActiveCompany(
        companyId: String?,
        companyName: String?,
        currency: String
    ) {
        context.salesFlowDataStore.edit { prefs ->
            val previousCompany = prefs[Keys.ACTIVE_COMPANY_ID]
            if (companyId.isNullOrBlank()) {
                prefs.remove(Keys.ACTIVE_COMPANY_ID)
                prefs.remove(Keys.ACTIVE_COMPANY_NAME)
            } else {
                prefs[Keys.ACTIVE_COMPANY_ID] = companyId
                prefs[Keys.ACTIVE_COMPANY_NAME] = companyName.orEmpty()
                prefs[Keys.ACTIVE_COMPANY_CURRENCY] = currency
            }
            if (previousCompany != companyId) {
                prefs.remove(Keys.ACTIVE_BRANCH_ID)
                prefs.remove(Keys.ACTIVE_BRANCH_NAME)
            }
        }
    }

    override suspend fun setActiveBranch(branchId: String?, branchName: String?) {
        context.salesFlowDataStore.edit { prefs ->
            if (branchId.isNullOrBlank()) {
                prefs.remove(Keys.ACTIVE_BRANCH_ID)
                prefs.remove(Keys.ACTIVE_BRANCH_NAME)
            } else {
                prefs[Keys.ACTIVE_BRANCH_ID] = branchId
                prefs[Keys.ACTIVE_BRANCH_NAME] = branchName.orEmpty()
            }
        }
    }

    override suspend fun saveFcmToken(token: String) {
        context.salesFlowDataStore.edit { prefs ->
            prefs[Keys.FCM_TOKEN] = token
        }
    }

    override suspend fun updateLastSync(timestampMillis: Long) {
        context.salesFlowDataStore.edit { prefs ->
            prefs[Keys.LAST_SYNC_MILLIS] = timestampMillis
        }
    }

    override suspend fun clearSession() {
        context.salesFlowDataStore.edit { prefs ->
            val fcm = prefs[Keys.FCM_TOKEN]
            prefs.clear()
            if (!fcm.isNullOrBlank()) {
                prefs[Keys.FCM_TOKEN] = fcm
            }
        }
    }
}
