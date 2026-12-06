package com.jishantgoswami.nexoraai.data.local

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.net.URI
import java.security.MessageDigest

/**
 * Stores local app preferences and the optional local PIN in encrypted preferences.
 * No backend API keys or GitHub credentials are stored by this class.
 */
class SecurityStore(context: Context) {
    private val preferences = EncryptedSharedPreferences.create(
        context,
        PREFS_NAME,
        MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build(),
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    fun getBackendUrl(): String = preferences.getString(KEY_BACKEND_URL, "").orEmpty()

    fun setBackendUrl(url: String) {
        val clean = validateBackendUrl(url).getOrThrow()
        preferences.edit().putString(KEY_BACKEND_URL, clean).apply()
    }

    fun isLocalPinEnabled(): Boolean = preferences.getBoolean(KEY_PIN_ENABLED, false)

    fun setLocalPin(pin: String): Result<Unit> {
        if (pin.length !in MIN_PIN_LENGTH..MAX_PIN_LENGTH || pin.any { !it.isDigit() }) {
            return Result.failure(IllegalArgumentException("PIN must contain 4 to 12 digits."))
        }
        preferences.edit()
            .putString(KEY_PIN_HASH, hashPin(pin))
            .putBoolean(KEY_PIN_ENABLED, true)
            .apply()
        return Result.success(Unit)
    }

    fun verifyLocalPin(pin: String): Boolean {
        if (!isLocalPinEnabled()) return false
        val expected = preferences.getString(KEY_PIN_HASH, null) ?: return false
        return MessageDigest.isEqual(expected.toByteArray(Charsets.UTF_8), hashPin(pin).toByteArray(Charsets.UTF_8))
    }

    fun disableLocalPin() {
        preferences.edit()
            .remove(KEY_PIN_HASH)
            .putBoolean(KEY_PIN_ENABLED, false)
            .apply()
    }

    fun isAutoSpeakEnabled(): Boolean = preferences.getBoolean(KEY_AUTO_SPEAK, false)

    fun setAutoSpeakEnabled(enabled: Boolean) {
        preferences.edit().putBoolean(KEY_AUTO_SPEAK, enabled).apply()
    }

    fun getSpeechRate(): Float = preferences.getFloat(KEY_SPEECH_RATE, 1.0f).coerceIn(0.7f, 1.4f)

    fun setSpeechRate(rate: Float) {
        preferences.edit().putFloat(KEY_SPEECH_RATE, rate.coerceIn(0.7f, 1.4f)).apply()
    }

    fun isJarvisBridgeEnabled(): Boolean = preferences.getBoolean(KEY_JARVIS_BRIDGE, false)

    fun setJarvisBridgeEnabled(enabled: Boolean) {
        preferences.edit().putBoolean(KEY_JARVIS_BRIDGE, enabled).apply()
    }

    private fun hashPin(pin: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(pin.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    companion object {
        private const val PREFS_NAME = "nexora_secure_preferences"
        private const val KEY_BACKEND_URL = "backend_url"
        private const val KEY_PIN_ENABLED = "pin_enabled"
        private const val KEY_PIN_HASH = "pin_hash"
        private const val KEY_AUTO_SPEAK = "auto_speak"
        private const val KEY_SPEECH_RATE = "speech_rate"
        private const val KEY_JARVIS_BRIDGE = "jarvis_bridge"
        private const val MIN_PIN_LENGTH = 4
        private const val MAX_PIN_LENGTH = 12

        fun validateBackendUrl(rawUrl: String): Result<String> {
            val value = rawUrl.trim().trimEnd('/')
            if (value.isBlank()) return Result.failure(IllegalArgumentException("Enter an HTTPS backend URL."))
            val uri = runCatching { URI(value) }.getOrElse {
                return Result.failure(IllegalArgumentException("Backend URL is invalid."))
            }
            val host = uri.host?.lowercase()
            if (!value.startsWith("https://", ignoreCase = true) ||
                uri.scheme?.equals("https", ignoreCase = true) != true ||
                host.isNullOrBlank() || uri.userInfo != null ||
                host == "localhost" || host == "127.0.0.1" || host == "::1" ||
                host.endsWith(".localhost") || host.endsWith(".local")
            ) {
                return Result.failure(IllegalArgumentException("Use a public HTTPS backend URL without credentials or localhost."))
            }
            return Result.success(value)
        }

        fun redactSecrets(input: String): String {
            return input
                .replace(Regex("AIza[0-9A-Za-z_-]{20,}"), "[REDACTED_KEY]")
                .replace(Regex("gh[pousr]_[A-Za-z0-9_]{20,}"), "[REDACTED_TOKEN]")
                .replace(Regex("(?i)Bearer\\s+[A-Za-z0-9._~+/=-]+"), "Bearer [REDACTED]")
        }
    }
}
