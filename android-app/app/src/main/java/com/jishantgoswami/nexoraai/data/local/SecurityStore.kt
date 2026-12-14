package com.jishantgoswami.nexoraai.data.local

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.net.URI
import java.security.MessageDigest
import java.security.SecureRandom
import android.util.Base64

/** Stores local settings and an optional PIN; never stores provider API keys. */
class SecurityStore(context: Context) {
    private val preferences = EncryptedSharedPreferences.create(
        context,
        PREFS_NAME,
        MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    /**
     * Use the server URL baked into the build when the user has not chosen an
     * override. This removes the first-launch URL entry step while keeping
     * manual overrides available in Settings.
     */
    fun getBackendUrl(): String {
        val saved = preferences.getString(KEY_BACKEND_URL, null).orEmpty().trim()
        return saved.ifBlank { getDefaultCloudRunUrl().trim().trimEnd('/') }
    }

    fun getDefaultCloudRunUrl(): String = com.jishantgoswami.nexoraai.BuildConfig.DEFAULT_CLOUD_RUN_URL
    fun resetBackendUrlToDefault() { preferences.edit().putString(KEY_BACKEND_URL, getDefaultCloudRunUrl()).apply() }
    fun getApiToken(): String = preferences.getString(KEY_API_TOKEN, "").orEmpty()

    /** A random per-install LAN credential, stored only in encrypted preferences. */
    @Synchronized
    fun getOrCreatePhoneServerToken(): String {
        preferences.getString(KEY_PHONE_SERVER_TOKEN, null)?.let { return it }
        val bytes = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val token = Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        preferences.edit().putString(KEY_PHONE_SERVER_TOKEN, token).apply()
        return token
    }

    fun rotatePhoneServerToken(): String {
        val bytes = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val token = Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        preferences.edit().putString(KEY_PHONE_SERVER_TOKEN, token).apply()
        return token
    }

    fun verifyPhoneServerToken(candidate: String): Boolean {
        val expected = preferences.getString(KEY_PHONE_SERVER_TOKEN, null) ?: return false
        return MessageDigest.isEqual(expected.toByteArray(Charsets.UTF_8), candidate.toByteArray(Charsets.UTF_8))
    }
    fun setApiToken(token: String) { preferences.edit().putString(KEY_API_TOKEN, token.trim()).apply() }
    fun isEncryptedStorageActive(): Boolean = true
    fun setBackendUrl(url: String) { preferences.edit().putString(KEY_BACKEND_URL, validateBackendUrl(url).getOrThrow()).apply() }
    fun isLocalPinEnabled(): Boolean = preferences.getBoolean(KEY_PIN_ENABLED, false)
    fun setLocalPin(pin: String): Result<Unit> {
        if (pin.length !in 4..12 || pin.any { !it.isDigit() }) return Result.failure(IllegalArgumentException("PIN must contain 4 to 12 digits."))
        preferences.edit().putString(KEY_PIN_HASH, hashPin(pin)).putBoolean(KEY_PIN_ENABLED, true).apply()
        return Result.success(Unit)
    }
    fun verifyLocalPin(pin: String): Boolean {
        if (!isLocalPinEnabled()) return false
        val expected = preferences.getString(KEY_PIN_HASH, null) ?: return false
        return MessageDigest.isEqual(expected.toByteArray(Charsets.UTF_8), hashPin(pin).toByteArray(Charsets.UTF_8))
    }
    fun disableLocalPin() { preferences.edit().remove(KEY_PIN_HASH).putBoolean(KEY_PIN_ENABLED, false).apply() }
    fun isAutoSpeakEnabled() = preferences.getBoolean(KEY_AUTO_SPEAK, false)
    fun setAutoSpeakEnabled(enabled: Boolean) { preferences.edit().putBoolean(KEY_AUTO_SPEAK, enabled).apply() }
    fun getSpeechRate() = preferences.getFloat(KEY_SPEECH_RATE, 1f).coerceIn(0.7f, 1.4f)
    fun setSpeechRate(rate: Float) { preferences.edit().putFloat(KEY_SPEECH_RATE, rate.coerceIn(0.7f, 1.4f)).apply() }
    fun isJarvisBridgeEnabled() = preferences.getBoolean(KEY_JARVIS_BRIDGE, false)
    fun setJarvisBridgeEnabled(enabled: Boolean) { preferences.edit().putBoolean(KEY_JARVIS_BRIDGE, enabled).apply() }

    private fun hashPin(pin: String): String =
        MessageDigest.getInstance("SHA-256").digest(pin.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }

    companion object {
        private const val PREFS_NAME = "nexora_secure_preferences"
        private const val KEY_BACKEND_URL = "backend_url"
        private const val KEY_API_TOKEN = "api_token"
        private const val KEY_PHONE_SERVER_TOKEN = "phone_server_token"
        private const val KEY_PIN_ENABLED = "pin_enabled"
        private const val KEY_PIN_HASH = "pin_hash"
        private const val KEY_AUTO_SPEAK = "auto_speak"
        private const val KEY_SPEECH_RATE = "speech_rate"
        private const val KEY_JARVIS_BRIDGE = "jarvis_bridge"

        fun validateBackendUrl(rawUrl: String): Result<String> {
            val value = rawUrl.trim().trimEnd('/')
            if (value.isBlank()) return Result.failure(IllegalArgumentException("Enter an HTTPS backend URL."))
            val uri = runCatching { URI(value) }.getOrElse { return Result.failure(IllegalArgumentException("Backend URL is invalid.")) }
            val host = uri.host?.lowercase()
            if (!value.startsWith("https://", true) || uri.scheme?.equals("https", true) != true ||
                host.isNullOrBlank() || uri.userInfo != null || host == "localhost" || host == "127.0.0.1" ||
                host == "::1" || host.endsWith(".localhost") || host.endsWith(".local")) {
                return Result.failure(IllegalArgumentException("Use a public HTTPS backend URL without credentials or localhost."))
            }
            return Result.success(value)
        }

        fun redactSecrets(input: String): String = input
            .replace(Regex("AIza[0-9A-Za-z_-]{20,}"), "[REDACTED_KEY]")
            .replace(Regex("gh[pousr]_[A-Za-z0-9_]{20,}"), "[REDACTED_TOKEN]")
            .replace(Regex("(?i)Bearer\\s+[A-Za-z0-9._~+/=-]+"), "Bearer [REDACTED]")
    }
}
