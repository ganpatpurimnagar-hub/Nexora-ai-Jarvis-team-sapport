package com.jishantgoswami.nexoraai.server

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PhoneServerAuthorizationTest {

    @Test
    fun acceptsValidBearerTokenCaseInsensitively() {
        assertTrue(
            PhoneServerAuthorization.isAuthorized("Bearer local-secret") {
                it == "local-secret"
            }
        )
        assertTrue(
            PhoneServerAuthorization.isAuthorized("bearer local-secret") {
                it == "local-secret"
            }
        )
    }

    @Test
    fun rejectsMissingOrMalformedAuthorizationHeader() {
        assertFalse(PhoneServerAuthorization.isAuthorized(null) { true })
        assertFalse(PhoneServerAuthorization.isAuthorized("") { true })
        assertFalse(PhoneServerAuthorization.isAuthorized("local-secret") { true })
        assertFalse(PhoneServerAuthorization.isAuthorized("Basic local-secret") { true })
        assertFalse(PhoneServerAuthorization.isAuthorized("Bearer ") { true })
        assertFalse(PhoneServerAuthorization.isAuthorized("Bearer one two") { true })
    }

    @Test
    fun delegatesTokenValidationToSecureVerifier() {
        assertFalse(
            PhoneServerAuthorization.isAuthorized("Bearer wrong-token") {
                it == "expected-token"
            }
        )
    }
}
