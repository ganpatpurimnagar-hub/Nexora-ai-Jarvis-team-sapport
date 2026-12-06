package com.jishantgoswami.nexoraai.data.remote

import com.jishantgoswami.nexoraai.data.model.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.BufferedReader
import java.io.InputStreamReader
import java.util.concurrent.TimeUnit

class NexoraApiClient(
    private val baseUrlProvider: () -> String,
    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()
) {
    val json: Json = Json { ignoreUnknownKeys = true; explicitNulls = false; isLenient = true }
    private val mediaType = "application/json; charset=utf-8".toMediaType()

    @Serializable data class HealthResponse(val ok: Boolean = false)

    suspend fun checkHealth(overrideBaseUrl: String? = null): HealthResponse =
        request("GET", "/api/health", baseUrl = overrideBaseUrl)

    suspend fun getProviders(): ProvidersResponse = request("GET", "/api/providers")
    suspend fun getAssistants(): AssistantsResponse = request("GET", "/api/assistants")
    suspend fun getTeams(): TeamsResponse = request("GET", "/api/teams")
    suspend fun getConversations(): ConversationsResponse = request("GET", "/api/conversations")
    suspend fun getMessages(conversationId: String): MessagesResponse =
        request("GET", "/api/conversations/${enc(conversationId)}/messages")
    suspend fun getFilesAndPatches(): FilesResponse = request("GET", "/api/files")
    suspend fun getMemory(): MemoryResponse = request("GET", "/api/memory")
    suspend fun getTasks(): TasksResponse = request("GET", "/api/tasks")
    suspend fun getSupportTasks(): SupportTasksResponse = request("GET", "/api/support-team/tasks")
    suspend fun getGitHubStatus(): GitHubStatus = request("GET", "/api/github/status")
    suspend fun getAuditTrail(): AuditResponse = request("GET", "/api/audit")
    suspend fun createConversation(
        title: String,
        mode: String,
        assistantId: String? = null,
        assistantIds: List<String> = emptyList(),
        teamId: String? = null
    ): ConversationMutationResponse = request(
        "POST", "/api/conversations",
        json.encodeToString(
            ConversationCreateRequest.serializer(),
            ConversationCreateRequest(title, mode, assistantId, assistantIds, teamId)
        )
    )

    suspend fun deleteConversation(id: String): ConversationMutationResponse =
        request("DELETE", "/api/conversations/${enc(id)}")

    suspend fun clearConversation(id: String): ClearMessagesResponse =
        request("POST", "/api/conversations/${enc(id)}/clear", "{}")

    suspend fun deleteMessage(id: String): MessagesResponse =
        request("DELETE", "/api/messages/${enc(id)}")

    suspend fun summarizeConversation(id: String, saveToMemory: Boolean): SummaryResponse =
        request(
            "POST", "/api/conversations/${enc(id)}/summarize",
            json.encodeToString(SummarizeRequest.serializer(), SummarizeRequest(saveToMemory))
        )


    fun parseSseEvent(event: String, payload: String): StreamEvent = runCatching {
        when (event) {
            "user_message" -> StreamEvent.UserMessage(json.decodeFromString<ChatMessage>(payload))
            "conversation_updated" -> json.decodeFromString<ConversationUpdatedPayload>(payload)
                .let { StreamEvent.ConversationUpdated(it.id, it.title) }
            "assistant_start" -> json.decodeFromString<AssistantStartPayload>(payload).let {
                StreamEvent.AssistantStart(it.assistantId, it.assistantName, it.roleLabel, it.provider, it.model, it.roundNumber)
            }
            "assistant_delta" -> json.decodeFromString<AssistantDeltaPayload>(payload)
                .let { StreamEvent.AssistantDelta(it.assistantId, it.delta) }
            "tool_event" -> json.decodeFromString<ToolEventPayload>(payload)
                .let { StreamEvent.ToolEvent(it.assistantId, it.record) }
            "assistant_done" -> StreamEvent.AssistantDone(json.decodeFromString<ChatMessage>(payload))
            "assistant_error" -> json.decodeFromString<AssistantErrorPayload>(payload)
                .let { StreamEvent.AssistantError(it.assistantId, it.assistantName, it.error) }
            "task_completed" -> StreamEvent.TaskCompleted(json.decodeFromString<StudioTask>(payload))
            "error" -> StreamEvent.Error(runCatching { json.decodeFromString<ErrorPayload>(payload).message }.getOrDefault("Unknown error"))
            "done" -> StreamEvent.Done
            else -> StreamEvent.Unknown(event, payload)
        }
    }.getOrElse { StreamEvent.Unknown(event, payload) }

    fun streamConversationTurn(
        conversationId: String,
        message: String,
        mode: String,
        assistantId: String? = null,
        assistantIds: List<String> = emptyList(),
        teamId: String? = null,
        attachments: List<MessageAttachment> = emptyList()
    ): Flow<StreamEvent> = flow {
        val payload = json.encodeToString(
            StreamRequest.serializer(),
            StreamRequest(message, mode, assistantId, assistantIds, teamId, attachments)
        )
        val req = Request.Builder()
            .url(url("/api/conversations/${enc(conversationId)}/stream"))
            .post(payload.toRequestBody(mediaType))
            .header("Accept", "text/event-stream")
            .build()
        http.newCall(req).execute().use { response ->
            if (!response.isSuccessful) {
                val messageText = response.body?.string().orEmpty()
                throw IllegalStateException("HTTP ${response.code}: ${messageText.take(300)}")
            }
            val body = response.body ?: throw IllegalStateException("Empty stream response")
            BufferedReader(InputStreamReader(body.byteStream(), Charsets.UTF_8)).use { reader ->
                var event = "message"
                var data = StringBuilder()
                while (true) {
                    val line = reader.readLine() ?: break
                    if (line.isEmpty()) {
                        if (data.isNotEmpty()) emit(parseSseEvent(event, data.toString().trimEnd('\n')))
                        event = "message"
                        data = StringBuilder()
                    } else if (line.startsWith("event:")) {
                        event = line.substringAfter("event:").trim()
                    } else if (line.startsWith("data:")) {
                        if (data.isNotEmpty()) data.append('\n')
                        data.append(line.substringAfter("data:").trimStart())
                    }
                }
                if (data.isNotEmpty()) emit(parseSseEvent(event, data.toString()))
            }
        }
    }.flowOn(Dispatchers.IO)

    private suspend inline fun <reified T> request(
        method: String,
        path: String,
        body: String? = null,
        baseUrl: String? = null
    ): T = kotlinx.coroutines.withContext(Dispatchers.IO) {
        val builder = Request.Builder().url(url(path, baseUrl))
        if (body == null) builder.method(method, null)
        else builder.method(method, body.toRequestBody(mediaType))
        http.newCall(builder.build()).execute().use { response ->
            val text = response.body?.string().orEmpty()
            if (!response.isSuccessful) throw IllegalStateException("HTTP ${response.code}: ${text.take(300)}")
            json.decodeFromString<T>(text)
        }
    }

    private fun url(path: String, baseUrl: String? = null): String {
        val base = (baseUrl ?: baseUrlProvider()).trim().trimEnd('/')
        require(base.startsWith("https://", ignoreCase = true)) { "Configure a valid HTTPS backend URL first." }
        return base + "/" + path.trimStart('/')
    }
    private fun enc(value: String) = java.net.URLEncoder.encode(value, Charsets.UTF_8.name())

    @Serializable private data class ConversationCreateRequest(
        val title: String,
        val mode: String,
        val assistantId: String? = null,
        val assistantIds: List<String> = emptyList(),
        val teamId: String? = null
    )
    @Serializable private data class SummarizeRequest(val saveToMemory: Boolean)

    @Serializable private data class StreamRequest(
        val message: String,
        val mode: String,
        val assistantId: String? = null,
        val assistantIds: List<String> = emptyList(),
        val teamId: String? = null,
        val attachments: List<MessageAttachment> = emptyList()
    )
    @Serializable private data class ConversationUpdatedPayload(val id: String = "", val title: String = "")
    @Serializable private data class AssistantStartPayload(
        val assistantId: String = "", val assistantName: String = "", val roleLabel: String = "",
        val provider: String = "", val model: String = "", val roundNumber: Int? = null
    )
    @Serializable private data class AssistantDeltaPayload(val assistantId: String = "", val delta: String = "")
    @Serializable private data class ToolEventPayload(val assistantId: String = "", val record: ToolInvocationRecord = ToolInvocationRecord())
    @Serializable private data class AssistantErrorPayload(val assistantId: String = "", val assistantName: String = "", val error: String = "")
    @Serializable private data class ErrorPayload(val message: String = "Unknown error")
}
