package com.jishantgoswami.nexoraai.server

import java.security.KeyStore
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocketFactory

/**
 * Builds a server-side TLS socket factory directly from Android Keystore.
 *
 * The private key stays non-exportable: the platform KeyManager accesses the
 * Android Keystore alias rather than copying the key into a software keystore.
 * This factory does not activate the listener; clients must first implement
 * certificate pinning for the installation-specific self-signed certificate.
 */
internal object AndroidKeystoreTlsSocketFactory {
    fun create(identity: AndroidKeystoreTlsIdentity.Identity): SSLSocketFactory {
        require(identity.privateKey.algorithm.equals("RSA", ignoreCase = true)) {
            "Only RSA Android Keystore identities are supported."
        }
        require(identity.certificate.publicKey.algorithm.equals("RSA", ignoreCase = true)) {
            "TLS certificate public key algorithm is unsupported."
        }

        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        require(keyStore.containsAlias(identity.alias)) {
            "The TLS identity is no longer present in Android Keystore."
        }
        val keyManagerFactory = KeyManagerFactory.getInstance(
            KeyManagerFactory.getDefaultAlgorithm()
        ).apply {
            init(keyStore, null)
        }
        return SSLContext.getInstance(TLS_PROTOCOL).apply {
            init(keyManagerFactory.keyManagers, null, null)
        }.socketFactory
    }

    private const val ANDROID_KEYSTORE = "AndroidKeyStore"
    private const val TLS_PROTOCOL = "TLS"
}
