package com.jishantgoswami.nexoraai.server

import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Test

class PinnedPhoneServerClientTest {
    @Test
    fun validSha256PinBuildsClientWithoutConnectionRetry() {
        val client = PinnedPhoneServerClient.create("ab".repeat(32))

        assertNotNull(client)
        assertFalse(client.retryOnConnectionFailure)
        client.connectionPool.evictAll()
        client.dispatcher.executorService.shutdown()
    }

    @Test(expected = IllegalArgumentException::class)
    fun malformedPinIsRejected() {
        PinnedPhoneServerClient.create("not-a-certificate-pin")
    }

    @Test(expected = IllegalArgumentException::class)
    fun shortPinIsRejected() {
        PinnedPhoneServerClient.create("aabbcc")
    }
}
