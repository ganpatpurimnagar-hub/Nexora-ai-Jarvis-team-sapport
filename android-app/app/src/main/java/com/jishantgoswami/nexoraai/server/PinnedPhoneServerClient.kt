package com.jishantgoswami.nexoraai.server

import okhttp3.OkHttpClient
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.Locale
import java.util.concurrent.TimeUnit
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSession
import javax.net.ssl.X509TrustManager

/**
 * Creates an OkHttp client that trusts only the exact phone-host certificate
 * fingerprint learned through a future authenticated pairing flow.
 *
 * Do not populate expectedFingerprint from an unauthenticated network response.
 * The pin is the trust anchor for this installation-specific self-signed cert.
 */
internal object PinnedPhoneServerClient {
    fun create(expectedFingerprint: String): OkHttpClient {
        require(CertificateFingerprint.matches(expectedFingerprint, expectedFingerprint)) {
            "A valid SHA-256 certificate fingerprint is required."
        }
        val normalizedPin = expectedFingerprint.replace(":", "").lowercase(Locale.ROOT)
        val trustManager = PinnedTrustManager(normalizedPin)
        val sslContext = SSLContext.getInstance(TLS_PROTOCOL).apply {
            init(null, arrayOf(trustManager), null)
        }
        val pinBoundHostnameVerifier = HostnameVerifier { _, session ->
            peerMatchesPin(session, normalizedPin)
        }

        return OkHttpClient.Builder()
            .sslSocketFactory(sslContext.socketFactory, trustManager)
            .hostnameVerifier(pinBoundHostnameVerifier)
            .connectTimeout(CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .readTimeout(READ_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .writeTimeout(WRITE_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .retryOnConnectionFailure(false)
            .build()
    }

    private fun peerMatchesPin(session: SSLSession, expectedPin: String): Boolean =
        runCatching {
            val certificate = session.peerCertificates.firstOrNull() as? X509Certificate
                ?: return false
            certificate.checkValidity()
            CertificateFingerprint.matches(
                expectedPin,
                CertificateFingerprint.sha256(certificate)
            )
        }.getOrDefault(false)

    private class PinnedTrustManager(
        private val expectedPin: String
    ) : X509TrustManager {
        override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {
            throw CertificateException("Client certificates are not accepted by the phone-host client.")
        }

        override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {
            if (chain.size != 1) {
                throw CertificateException("Unexpected phone-host certificate chain.")
            }
            val certificate = chain[0]
            try {
                certificate.checkValidity()
            } catch (error: Exception) {
                throw CertificateException("Phone-host certificate is not currently valid.", error)
            }
            if (certificate.basicConstraints >= 0) {
                throw CertificateException("A CA certificate cannot be used as the phone-host identity.")
            }
            val actualPin = CertificateFingerprint.sha256(certificate)
            if (!CertificateFingerprint.matches(expectedPin, actualPin)) {
                throw CertificateException("Phone-host certificate fingerprint does not match the paired pin.")
            }
        }

        override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
    }

    private const val TLS_PROTOCOL = "TLS"
    private const val CONNECT_TIMEOUT_SECONDS = 8L
    private const val READ_TIMEOUT_SECONDS = 15L
    private const val WRITE_TIMEOUT_SECONDS = 15L
}
