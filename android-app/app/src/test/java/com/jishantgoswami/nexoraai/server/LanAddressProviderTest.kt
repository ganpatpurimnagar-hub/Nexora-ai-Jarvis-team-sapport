package com.jishantgoswami.nexoraai.server

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class LanAddressProviderTest {
    @Test
    fun privateIpv4AddressesAreUniqueSortedAndNonLoopback() {
        val addresses = LanAddressProvider.privateIpv4Addresses()

        assertEquals(addresses.distinct(), addresses)
        assertEquals(addresses.sorted(), addresses)
        addresses.forEach { address ->
            assertFalse("Loopback address must never be advertised", address == "127.0.0.1")
            assertFalse("Unspecified address must never be advertised", address == "0.0.0.0")
        }
    }
}
