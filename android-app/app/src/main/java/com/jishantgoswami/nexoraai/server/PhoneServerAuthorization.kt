package com.jishantgoswami.nexoraai.server

/**
 * Validates the Authorization header for the opt-in local phone server.
 * The token verifier owns secure storage and constant-time comparison.
 */
internal object PhoneServerAuthorization {
    fun isAuthorized(
        authorizationHeader: String?,
        verifyToken: (String) -> Boolean
    ): Boolean {
        val header = authorizationHeader ?: return false
        if (!header.startsWith("Bearer ", ignoreCase = true)) return false
        val token = header.substring(7)
        if (token.isBlank() || token.any { it.isWhitespace() }) return false
        return verifyToken(token)
    }
}
