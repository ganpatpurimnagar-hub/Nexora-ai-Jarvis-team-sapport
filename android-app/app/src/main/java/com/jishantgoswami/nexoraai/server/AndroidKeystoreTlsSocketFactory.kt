package com.jishantgoswami.nexoraai.server

import java.security.KeyStore
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocketFactory

/**
 * Builds a server-side TLS socket factory from the non-exportable Android
 * Keystore private key and its certificate chain.
 *
 * The returned factory is suitable for NanoHTTPD.makeSecure(). It intentionally
 * does not change the listener by itself: callers must first ship and verify a
 * client that pins the identity fingerprint, otherwise ordinary clients will
 * reject this installation-specific self-signed certificate.
 */
internal object AndroidKeystoreTlsSocketFactory {
    fun create(identity: AndroidKeystoreTlsIdentity.Identity): SSLSocketFactory {
        require(identity.privateKey.algorithm.equals("RSA", ignoreCase = true)) {
            "Only RSA Android Keystore identities are supported."
        }
        require(identity.certificate.publicKey.algorithm.equals("RSA", ignoreCase = true)) {
            "TLS certificate public key algorithm does not match the supported RSA identity."
        }

        val identityStore = KeyStore.getInstance(KeyStore.getDefaultType()).apply {
            load(null)
            setKeyEntry(
                IDENTITY_ALIAS,
                identity.privateKey,
                EMPTY_PASSWORD,
                arrayOf(identity.certificate)
            )
        }
        val keyManagerFactory = KeyManagerFactory.getInstance(
            KeyManagerFactory.getDefaultAlgorithm()
        ).apply {
            init(identityStore, EMPTY_PASSWORD)
        }
        return SSLContext.getInstance(TLS_PROTOCOL).apply {
            init(keyManagerFactory.keyManagers, null, null)
        }.socketFactory
    }

    private const val IDENTITY_ALIAS = "nexora-phone-server"
    private const val TLS_PROTOCOL = "TLS"
    private val EMPTY_PASSWORD = CharArray(0)
}
