package com.jishantgoswami.nexoraai.server

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CertificateFingerprintTest {
    @Test
    fun sha256UsesDerBytesAndReturns64LowercaseHexCharacters() {
        val fingerprint = CertificateFingerprint.sha256("nexora-certificate".toByteArray())
        assertTrue(fingerprint.matches(Regex("[0-9a-f]{64}")))
    }

    @Test
    fun sameCertificateBytesProduceSameFingerprint() {
        val bytes = byteArrayOf(0, 1, 2, 3, -1)
        assertTrue(
            CertificateFingerprint.sha256(bytes) ==
                CertificateFingerprint.sha256(bytes.copyOf())
        )
    }

    @Test
    fun matchingPinIgnoresHexCaseAndColonFormatting() {
        val pin = "0123456789abcdef".repeat(4)
        val colonSeparated = pin.chunked(2).joinToString(":").uppercase()
        assertTrue(CertificateFingerprint.matches(pin, colonSeparated))
    }

    @Test
    fun differentPinIsRejected() {
        val first = "0".repeat(64)
        val second = "1".repeat(64)
        assertFalse(CertificateFingerprint.matches(first, second))
    }

    @Test
    fun malformedOrMissingPinsFailClosed() {
        assertFalse(CertificateFingerprint.matches(null, "0".repeat(64)))
        assertFalse(CertificateFingerprint.matches("0".repeat(63), "0".repeat(64)))
        assertFalse(CertificateFingerprint.matches("g".repeat(64), "g".repeat(64)))
        assertFalse(CertificateFingerprint.matches("0".repeat(64), null))
    }

    @Test(expected = IllegalArgumentException::class)
    fun emptyCertificateBytesAreRejected() {
        CertificateFingerprint.sha256(byteArrayOf())
    }
}
