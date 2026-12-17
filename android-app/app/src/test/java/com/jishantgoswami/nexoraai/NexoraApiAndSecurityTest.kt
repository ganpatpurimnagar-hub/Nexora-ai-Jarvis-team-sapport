package com.jishantgoswami.nexoraai

import com.jishantgoswami.nexoraai.data.local.SecurityStore
import com.jishantgoswami.nexoraai.data.model.AndroidAuditReport
import com.jishantgoswami.nexoraai.data.model.AssistantsResponse
import com.jishantgoswami.nexoraai.data.model.HealthResponse
import com.jishantgoswami.nexoraai.data.model.StreamEvent
import com.jishantgoswami.nexoraai.data.model.SupportTasksResponse
import com.jishantgoswami.nexoraai.data.remote.NexoraApiClient
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class NexoraApiAndSecurityTest {

    @Test
    fun validateBackendUrl_acceptsHttpsAndRejectsInsecureOrLocalhost() {
        assertTrue(SecurityStore.validateBackendUrl("https://nexora.example.com/").isSuccess)
        assertTrue(
            SecurityStore.validateBackendUrl(
                "https://ais-dev-75ls6wk2jdp7z2ed2gmanq-456759311556.asia-east1.run.app/"
            ).isSuccess
        )
        assertEquals(
            "https://nexora.example.com",
            SecurityStore.validateBackendUrl("https://nexora.example.com/").getOrThrow()
        )

        assertTrue(SecurityStore.validateBackendUrl("http://nexora.example.com").isFailure)
        assertTrue(SecurityStore.validateBackendUrl("https://localhost:3000").isFailure)
        assertTrue(SecurityStore.validateBackendUrl("https://127.0.0.1:3000").isFailure)
        assertTrue(SecurityStore.validateBackendUrl("https://user:pass@nexora.example.com").isFailure)
        assertTrue(SecurityStore.validateBackendUrl("").isFailure)
        // Phone-hosted server is plain HTTP on a private LAN address today.
        // NexoraApiClient must not be pointed at it until TLS + pairing are verified.
        assertTrue(SecurityStore.validateBackendUrl("http://192.168.1.20:8765").isFailure)
        assertTrue(SecurityStore.validateBackendUrl("https://192.168.1.20:8765").isFailure)
        assertTrue(SecurityStore.validateBackendUrl("http://10.0.0.5:8765").isFailure)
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

        val parsedSupport = client.json.decodeFromString(
            SupportTasksResponse.serializer(),
            """{"tasks":[{"id":"t1","instruction":"Fix crash","commitShas":[{"path":"src/App.tsx","sha":"abc123"}]}],"patches":[]}"""
        )
        assertEquals(1, parsedSupport.tasks.size)
        assertEquals("src/App.tsx", parsedSupport.tasks.first().commitShas.first().path)
        assertEquals("abc123", parsedSupport.tasks.first().commitShas.first().sha)

        val parsedAudit = client.json.decodeFromString(
            AndroidAuditReport.serializer(),
            """{"scannedFiles":4,"minSdk":"26","targetSdk":"35","compileSdk":"35","apkCiReady":true,"findings":[]}"""
        )
        assertEquals("26", parsedAudit.minSdk)
        assertEquals("35", parsedAudit.targetSdk)
        assertTrue(parsedAudit.apkCiReady)

        val parsedHealth = client.json.decodeFromString(
            HealthResponse.serializer(),
            """{"ok":true,"status":"healthy","service":"nexora-ai-studio","cloudRun":true,"cloudRunService":"ais-dev-example","configuredModel":"gemini-4-hydrogen"}"""
        )
        assertTrue(parsedHealth.ok)
        assertTrue(parsedHealth.cloudRun)
        assertEquals("ais-dev-example", parsedHealth.cloudRunService)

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

    @Test
    fun buildRequest_attachesBearerTokenOnlyWhenProvided() {
        val unauthClient = NexoraApiClient(baseUrlProvider = { "https://nexora.example.com" })
        val req1 = unauthClient.buildRequest("/api/providers")
        assertEquals(null, req1.header("Authorization"))

        val authClient = NexoraApiClient(
            baseUrlProvider = { "https://nexora.example.com" },
            apiTokenProvider = { "secret-token-123" }
        )
        val req2 = authClient.buildRequest("/api/providers")
        assertEquals("Bearer secret-token-123", req2.header("Authorization"))
    }

    @Test
    fun checkHealth_reportsClearRedirectErrorWhenProxyRequiresAuth() = runTest {
        val server = MockWebServer()
        server.enqueue(
            MockResponse()
                .setResponseCode(302)
                .addHeader("Location", "https://accounts.google.com/ServiceLogin")
        )
        server.start()
        try {
            val client = NexoraApiClient(baseUrlProvider = { server.url("/").toString().trimEnd('/') })
            var caught: IOException? = null
            try {
                client.checkHealth()
            } catch (e: IOException) {
                caught = e
            }
            assertTrue(caught != null)
            assertTrue(caught!!.message!!.contains("HTTP 302"))
        } finally {
            server.shutdown()
        }
    }
}
