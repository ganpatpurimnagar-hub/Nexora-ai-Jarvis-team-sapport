package com.jishantgoswami.nexoraai.server

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.math.BigInteger
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.util.Date
import javax.security.auth.x500.X500Principal

/**
 * Creates and retrieves an installation-specific RSA TLS identity in Android
 * Keystore. The private key is non-exportable; only its certificate is returned.
 *
 * This class does not start a TLS listener or establish client trust. The
 * caller must still use a TLS socket and require the paired certificate pin.
 */
internal class AndroidKeystoreTlsIdentity(
    private val alias: String = DEFAULT_ALIAS
) {
    init {
        require(alias.isNotBlank()) { "Keystore alias must not be blank." }
    }

    @Synchronized
    fun getOrCreate(): Identity {
        val keyStore = loadKeyStore()
        if (keyStore.containsAlias(alias)) {
            return readExistingIdentity(keyStore)
        }
        return generateIdentity(keyStore)
    }

    /**
     * Explicit identity rotation. Callers must revoke every paired device
     * credential before invoking this method.
     */
    @Synchronized
    fun rotate(): Identity {
        val keyStore = loadKeyStore()
        if (keyStore.containsAlias(alias)) {
            keyStore.deleteEntry(alias)
        }
        return generateIdentity(keyStore)
    }

    private fun readExistingIdentity(keyStore: KeyStore): Identity {
        val entry = keyStore.getEntry(alias, null) as? KeyStore.PrivateKeyEntry
            ?: throw IllegalStateException("TLS identity entry is invalid; rotation is required.")
        val certificate = entry.certificate as? X509Certificate
            ?: throw IllegalStateException("TLS identity certificate is invalid; rotation is required.")
        require(entry.privateKey.algorithm.equals("RSA", ignoreCase = true)) {
            "TLS identity key algorithm is unsupported; rotation is required."
        }
        certificate.checkValidity()
        return Identity(alias, entry.privateKey, certificate, CertificateFingerprint.sha256(certificate))
    }

    private fun generateIdentity(keyStore: KeyStore): Identity {
        val now = System.currentTimeMillis()
        val notBefore = Date(now - CLOCK_SKEW_MILLIS)
        val notAfter = Date(now + CERTIFICATE_VALIDITY_MILLIS)
        val generator = KeyPairGenerator.getInstance("RSA", ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            alias,
            KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_DECRYPT
        )
            .setKeySize(RSA_KEY_SIZE)
            .setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA512)
            .setSignaturePaddings(
                KeyProperties.SIGNATURE_PADDING_RSA_PKCS1,
                KeyProperties.SIGNATURE_PADDING_RSA_PSS
            )
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_PKCS1)
            .setRandomizedEncryptionRequired(true)
            .setUserAuthenticationRequired(false)
            .setCertificateSubject(X500Principal("CN=Nexora Phone Server"))
            .setCertificateSerialNumber(BigInteger(159, SecureRandom()).abs().add(BigInteger.ONE))
            .setCertificateNotBefore(notBefore)
            .setCertificateNotAfter(notAfter)
            .build()
        generator.initialize(spec)
        generator.generateKeyPair()

        val refreshedKeyStore = loadKeyStore()
        val entry = refreshedKeyStore.getEntry(alias, null) as? KeyStore.PrivateKeyEntry
            ?: throw IllegalStateException("Android Keystore did not return the generated TLS identity.")
        val certificate = entry.certificate as? X509Certificate
            ?: throw IllegalStateException("Android Keystore did not create an X.509 certificate.")
        certificate.checkValidity()
        return Identity(entry.privateKey, certificate, CertificateFingerprint.sha256(certificate))
    }

    private fun loadKeyStore(): KeyStore =
        KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }

    internal data class Identity(
        val privateKey: java.security.PrivateKey,
        val certificate: X509Certificate,
        val sha256Fingerprint: String
    )

    companion object {
        const val DEFAULT_ALIAS = "nexora_phone_server_tls_v1"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val RSA_KEY_SIZE = 2048
        private const val CLOCK_SKEW_MILLIS = 60_000L
        private const val CERTIFICATE_VALIDITY_MILLIS = 5L * 365 * 24 * 60 * 60 * 1000
    }
}
