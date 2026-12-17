package com.jishantgoswami.nexoraai.server

import java.net.InetAddress
import java.net.ServerSocket
import java.security.KeyStore
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLServerSocket
import javax.net.ssl.SSLServerSocketFactory

/**
 * Creates a server-side TLS socket factory backed by Android Keystore.
 *
 * The private key remains non-exportable. This factory is infrastructure only:
 * it must not be attached to the phone listener until the client implements
 * strict certificate pinning and the pairing flow is verified on real devices.
 */
internal object AndroidKeystoreTlsSocketFactory {
    fun create(identity: AndroidKeystoreTlsIdentity.Identity): SSLServerSocketFactory {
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
        val delegate = SSLContext.getInstance(TLS_PROTOCOL).apply {
            init(keyManagerFactory.keyManagers, null, null)
        }.serverSocketFactory

        return object : SSLServerSocketFactory() {
            override fun getDefaultCipherSuites(): Array<String> =
                delegate.defaultCipherSuites

            override fun getSupportedCipherSuites(): Array<String> =
                delegate.supportedCipherSuites

            override fun createServerSocket(): ServerSocket =
                configure(delegate.createServerSocket())

            override fun createServerSocket(port: Int): ServerSocket =
                configure(delegate.createServerSocket(port))

            override fun createServerSocket(port: Int, backlog: Int): ServerSocket =
                configure(delegate.createServerSocket(port, backlog))

            override fun createServerSocket(
                port: Int,
                backlog: Int,
                address: InetAddress
            ): ServerSocket =
                configure(delegate.createServerSocket(port, backlog, address))

            private fun configure(socket: ServerSocket): ServerSocket {
                val tlsSocket = socket as? SSLServerSocket
                    ?: run {
                        socket.close()
                        throw IllegalStateException("TLS provider did not create an SSL server socket.")
                    }
                val supported = tlsSocket.supportedProtocols.toSet()
                val enabled = PREFERRED_PROTOCOLS.filter { it in supported }.toTypedArray()
                if (enabled.isEmpty()) {
                    tlsSocket.close()
                    throw IllegalStateException("No supported TLS 1.2+ protocol is available.")
                }
                tlsSocket.enabledProtocols = enabled
                return tlsSocket
            }
        }
    }

    private const val ANDROID_KEYSTORE = "AndroidKeyStore"
    private const val TLS_PROTOCOL = "TLS"
    private val PREFERRED_PROTOCOLS = listOf("TLSv1.3", "TLSv1.2")
}
