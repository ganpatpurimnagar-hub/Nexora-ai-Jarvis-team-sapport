package com.jishantgoswami.nexoraai.server

import java.net.Inet4Address
import java.net.NetworkInterface

/** Returns private, non-loopback IPv4 addresses usable by peers on the same LAN. */
object LanAddressProvider {
    fun privateIpv4Addresses(): List<String> = runCatching {
        NetworkInterface.getNetworkInterfaces().toList()
            .filter { it.isUp && !it.isLoopback && !it.isVirtual }
            .flatMap { network -> network.inetAddresses.toList() }
            .filterIsInstance<Inet4Address>()
            .filter { address ->
                !address.isLoopbackAddress &&
                    (address.isSiteLocalAddress || address.hostAddress.startsWith("192.168."))
            }
            .mapNotNull { it.hostAddress }
            .distinct()
            .sorted()
    }.getOrDefault(emptyList())
}
