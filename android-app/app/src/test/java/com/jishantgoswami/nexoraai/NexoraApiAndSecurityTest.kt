package com.jishantgoswami.nexoraai

import com.jishantgoswami.nexoraai.data.local.SecurityStore
import com.jishantgoswami.nexoraai.data.model.AssistantsResponse
import com.jishantgoswami.nexoraai.data.model.StreamEvent
import com.jishantgoswami.nexoraai.data.remote.NexoraApiClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NexoraApiAndSecurityTest {

    @Test
    fun validateBackendUrl_acceptsHttpsAndRejectsInsecureOrLocalhost() {
        assertTrue(SecurityStore.validateBackendUrl("https://nexora.example.com/").isSuccess)
        assertEquals(
            "https://nexora.example.com",
            SecurityStore.validateBackendUrl("https://nexora.example.com/").getOrThrow()
        )

        assertTrue(SecurityStore.validateBackendUrl("http://nexora.example.com").isFailure)
        assertTrue(SecurityStore.validateBackendUrl("https://localhost:3000").isFailure)
        assertTrue(SecurityStore.validateBackendUrl("https://127.0.0.1:3000").isFailure)
        assertTrue(SecurityStore.validateBackendUrl("https://user:pass@nexora.example.com").isFailure)
        assertTrue(SecurityStore.validateBackendUrl("").isFailure)
    }

    @Test
    fun redactSecrets_masksTokensAndApiKeys() {
        val sample = "Key AIzaSyDummySecret123456789012345 and ghp_SecretTokenValue1234567890 and Bearer abc.def.ghi"
        val redacted = SecurityStore.redactSecrets(sample)
        assertFalse(redacted.contains("AIzaSyDummySecret"))
        assertFalse(redacted.contains("ghp_SecretTokenValue"))
        assertFalse(redacted.contains("abc.def.ghi"))
        assertTrue(redacted.contains("[REDACTED_KEY]"))
        assertTrue(redacted.contains("[REDACTED_TOKEN]"))
        assertTrue(redacted.contains("Bearer [REDACTED]"))
    }

    @Test
    fun sseEventAndJsonParser_decodesRealStudioPayloads() {
        val client = NexoraApiClient(baseUrlProvider = { "https://nexora.example.com" })

        val parsedAssistants = client.json.decodeFromString(
            AssistantsResponse.serializer(),
            """{"assistants":[{"id":"a1","name":"Nexora AI","model":"gemini-4-hydrogen"}]}"""
        )
        assertEquals(1, parsedAssistants.assistants.size)
        assertEquals("Nexora AI", parsedAssistants.assistants.first().name)

        val userEvt = client.parseSseEvent(
            "user_message",
            """{"id":"m1","conversationId":"c1","senderType":"user","assistantName":"You","content":"Hello"}"""
        )
        assertTrue(userEvt is StreamEvent.UserMessage)
        assertEquals("Hello", (userEvt as StreamEvent.UserMessage).message.content)

        val startEvt = client.parseSseEvent(
            "assistant_start",
            """{"assistantId":"a1","assistantName":"Nexora AI","roleLabel":"Lead","roundNumber":1}"""
        )
        assertTrue(startEvt is StreamEvent.AssistantStart)
        assertEquals("Nexora AI", (startEvt as StreamEvent.AssistantStart).assistantName)

        val deltaEvt = client.parseSseEvent(
            "assistant_delta",
            """{"assistantId":"a1","delta":"Namaste "}"""
        )
        assertTrue(deltaEvt is StreamEvent.AssistantDelta)
        assertEquals("Namaste ", (deltaEvt as StreamEvent.AssistantDelta).delta)

        val doneMsgEvt = client.parseSseEvent(
            "assistant_done",
            """{"id":"m2","conversationId":"c1","senderType":"assistant","assistantId":"a1","assistantName":"Nexora AI","content":"Namaste Jishant!"}"""
        )
        assertTrue(doneMsgEvt is StreamEvent.AssistantDone)
        assertEquals("Namaste Jishant!", (doneMsgEvt as StreamEvent.AssistantDone).message.content)

        val doneEvt = client.parseSseEvent("done", """{"ok":true}""")
        assertTrue(doneEvt is StreamEvent.Done)
    }
}
