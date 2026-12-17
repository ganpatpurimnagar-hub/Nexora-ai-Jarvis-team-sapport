package com.jishantgoswami.nexoraai.server

import java.security.MessageDigest
import java.security.cert.Certificate
import java.util.Locale

/**
 * Small, platform-independent helpers for the phone-host certificate pin.
 *
 * The pin is SHA-256 over the certificate's DER-encoded bytes. This class does
 * not create certificates, establish trust, or replace TLS validation.
 */
internal object CertificateFingerprint {
    private const val SHA256_HEX_LENGTH = 64

    fun sha256(certificate: Certificate): String =
        sha256(certificate.encoded)

    fun sha256(derEncodedCertificate: ByteArray): String {
        require(derEncodedCertificate.isNotEmpty()) { "Certificate data is empty." }
        val digest = MessageDigest.getInstance("SHA-256").digest(derEncodedCertificate)
        return digest.joinToString(separator = "") { byte ->
            "%02x".format(Locale.ROOT, byte.toInt() and 0xff)
        }
    }

    /**
     * Compares a stored 64-character SHA-256 hex pin with a candidate.
     * Colons and letter case are presentation-only; malformed pins fail closed.
     */
    fun matches(expectedPin: String?, candidatePin: String?): Boolean {
        val expected = normalize(expectedPin) ?: return false
        val candidate = normalize(candidatePin) ?: return false
        return MessageDigest.isEqual(
            expected.toByteArray(Charsets.US_ASCII),
            candidate.toByteArray(Charsets.US_ASCII)
        )
    }

    private fun normalize(pin: String?): String? {
        val value = pin?.trim()?.replace(":", "")?.lowercase(Locale.ROOT) ?: return null
        if (value.length != SHA256_HEX_LENGTH || value.any { it !in '0'..'9' && it !in 'a'..'f' }) {
            return null
        }
        return value
    }
}
