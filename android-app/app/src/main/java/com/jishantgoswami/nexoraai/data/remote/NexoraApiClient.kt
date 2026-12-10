package com.jishantgoswami.nexoraai.data.remote

import com.jishantgoswami.nexoraai.data.model.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

/**
 * Native Android client for the Nexora Studio REST API.
 * Tokens are read on demand and are never persisted by this class.
 */
class NexoraApiClient(
    private val baseUrlProvider: () -> String,
    private val apiTokenProvider: () -> String = { "" }
) {
    val json: Json = Json { ignoreUnknownKeys = true; coerceInputValues = true; isLenient = true }
    private val http = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .build()
    private val mediaType = "application/json; charset=utf-8".toMediaType()

    fun buildRequest(path: String): Request {
        val base = baseUrlProvider().trim().trimEnd('/')
        if (base.isBlank()) throw IOException("Backend URL is not configured.")
        val target = if (path.startsWith("https://") || path.startsWith("http://")) path else base + if (path.startsWith("/")) path else "/$path"
        val builder = Request.Builder().url(target).header("Accept", "application/json")
        val token = apiTokenProvider().trim()
        if (token.isNotEmpty()) builder.header("Authorization", "Bearer $token")
        return builder.build()
    }

    private inline fun <reified T> call(path: String, method: String = "GET", body: JsonElement? = null): T {
        val requestBody = body?.toString()?.toRequestBody(mediaType)
        val request = buildRequest(path).newBuilder().method(method, if (method == "GET" || method == "HEAD") null else requestBody ?: "{}".toRequestBody(mediaType)).build()
        http.newCall(request).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val detail = runCatching { json.parseToJsonElement(raw).jsonObject["error"]?.jsonPrimitive?.content }.getOrNull()
                throw IOException(detail ?: "HTTP ${response.code}: ${response.message}")
            }
            return try { json.decodeFromString<T>(raw.ifBlank { "{}" }) }
            catch (e: Exception) { throw IOException("Invalid server response for $path: ${e.message}", e) }
        }
    }

    private fun body(vararg values: Pair<String, JsonElement?>): JsonObject =
        buildJsonObject { values.forEach { (key, value) -> if (value != null) put(key, value) } }
    private fun str(value: String?): JsonElement = value?.let(::JsonPrimitive) ?: JsonNull
    private fun strings(values: List<String>?): JsonElement = JsonArray((values ?: emptyList()).map(::JsonPrimitive))
    private fun q(value: String): String = URLEncoder.encode(value, Charsets.UTF_8.name())

    suspend fun checkHealth(overrideBaseUrl: String? = null): HealthResponse =
        kotlinx.coroutines.withContext(Dispatchers.IO) {
            val path = "/api/health"
            val req = if (overrideBaseUrl.isNullOrBlank()) buildRequest(path) else {
                val base = overrideBaseUrl.trim().trimEnd('/')
                val token = apiTokenProvider().trim()
                Request.Builder().url(base + path).header("Accept", "application/json").apply {
                    if (token.isNotEmpty()) header("Authorization", "Bearer $token")
                }.build()
            }
            http.newCall(req).execute().use { response ->
                if (response.code in 300..399) throw IOException("Backend redirected the health request (HTTP ${response.code}). Check Cloud Run access settings.")
                val raw = response.body?.string().orEmpty()
                if (!response.isSuccessful) throw IOException("Health check failed (HTTP ${response.code}): ${response.message}")
                json.decodeFromString<HealthResponse>(raw)
            }
        }

    suspend fun getProviders() = io { call<ProvidersResponse>("/api/providers") }
    suspend fun saveProvider(id: String, name: String, type: String, endpoint: String, defaultModel: String, apiKey: String? = null) = io {
        call<ProviderSaveResponse>("/api/providers", "POST", body("id" to str(id), "name" to str(name), "type" to str(type), "endpoint" to str(endpoint), "defaultModel" to str(defaultModel), "apiKey" to str(apiKey)))
    }
    suspend fun testProvider(providerId: String, type: String, endpoint: String? = null, model: String? = null, apiKey: String? = null) = io {
        call<ProviderTestResponse>("/api/providers/test", "POST", body("providerId" to str(providerId), "type" to str(type), "endpoint" to str(endpoint), "model" to str(model), "apiKey" to str(apiKey)))
    }
    suspend fun getAssistants() = io { call<AssistantsResponse>("/api/assistants") }
    suspend fun createAssistant(assistant: Assistant) = io { call<AssistantMutationResponse>("/api/assistants", "POST", json.encodeToJsonElement(assistant)) }
    suspend fun updateAssistant(id: String, assistant: Assistant) = io { call<AssistantMutationResponse>("/api/assistants/${q(id)}", "PUT", json.encodeToJsonElement(assistant)) }
    suspend fun duplicateAssistant(id: String) = io { call<AssistantMutationResponse>("/api/assistants/${q(id)}/duplicate", "POST") }
    suspend fun deleteAssistant(id: String) = io { call<AssistantsResponse>("/api/assistants/${q(id)}", "DELETE") }
    suspend fun getTeams() = io { call<TeamsResponse>("/api/teams") }
    suspend fun createTeam(name: String, description: String, coordinatorId: String?, sharedInstructions: String, sharedMemory: String, members: List<Pair<String, String>>) = io {
        call<TeamMutationResponse>("/api/teams", "POST", body("name" to str(name), "description" to str(description), "coordinatorId" to str(coordinatorId), "sharedInstructions" to str(sharedInstructions), "sharedMemory" to str(sharedMemory), "members" to JsonArray(members.map { (id, role) -> body("assistantId" to str(id), "role" to str(role)) })))
    }
    suspend fun deleteTeam(id: String) = io { call<TeamsResponse>("/api/teams/${q(id)}", "DELETE") }
    suspend fun getConversations() = io { call<ConversationsResponse>("/api/conversations") }
    suspend fun createConversation(title: String, mode: String, assistantId: String?, assistantIds: List<String>, teamId: String?) = io {
        call<ConversationMutationResponse>("/api/conversations", "POST", body("title" to str(title), "mode" to str(mode), "assistantId" to str(assistantId), "assistantIds" to strings(assistantIds), "teamId" to str(teamId)))
    }
    suspend fun deleteConversation(id: String) = io { call<ConversationsResponse>("/api/conversations/${q(id)}", "DELETE") }
    suspend fun getMessages(conversationId: String) = io { call<MessagesResponse>("/api/conversations/${q(conversationId)}/messages") }
    suspend fun clearConversation(conversationId: String) = io { call<MessagesResponse>("/api/conversations/${q(conversationId)}/clear", "POST") }
    suspend fun deleteMessage(messageId: String) = io { call<MessagesResponse>("/api/messages/${q(messageId)}", "DELETE") }
    suspend fun summarizeConversation(conversationId: String, saveToMemory: Boolean) = io {
        call<SummarizeResponse>("/api/conversations/${q(conversationId)}/summarize", "POST", body("saveToMemory" to JsonPrimitive(saveToMemory)))
    }
    fun streamConversationTurn(conversationId: String, message: String, mode: String, assistantId: String?, assistantIds: List<String>, teamId: String?, attachments: List<MessageAttachment>): Flow<StreamEvent> = flow {
        val payload = body(
            "message" to str(message), "mode" to str(mode), "assistantId" to str(assistantId),
            "assistantIds" to strings(assistantIds), "teamId" to str(teamId),
            "attachments" to json.encodeToJsonElement(attachments)
        )
        val req = buildRequest("/api/conversations/${q(conversationId)}/stream").newBuilder()
            .post(payload.toString().toRequestBody(mediaType)).header("Accept", "text/event-stream").build()
        kotlinx.coroutines.withContext(Dispatchers.IO) {
            http.newCall(req).execute().use { response ->
                if (!response.isSuccessful) throw IOException("Stream request failed (HTTP ${response.code}).")
                val source = response.body?.source() ?: throw IOException("Empty streaming response.")
                var event = "message"
                while (!source.exhausted()) {
                    val line = source.readUtf8Line() ?: break
                    when {
                        line.startsWith("event:") -> event = line.substringAfter(':').trim()
                        line.startsWith("data:") -> {
                            val data = line.substringAfter(':').trim()
                            if (data.isNotEmpty()) emit(parseSseEvent(event, data))
                        }
                    }
                }
            }
        }
    }.flowOn(Dispatchers.IO)

    fun parseSseEvent(event: String, data: String): StreamEvent {
        val obj = runCatching { json.parseToJsonElement(data).jsonObject }.getOrElse { JsonObject(emptyMap()) }
        fun text(key: String) = obj[key]?.jsonPrimitive?.contentOrNull.orEmpty()
        return when (event) {
            "user_message" -> StreamEvent.UserMessage(json.decodeFromJsonElement(obj))
            "conversation_updated" -> StreamEvent.ConversationUpdated(text("id"), text("title"))
            "assistant_start" -> StreamEvent.AssistantStart(text("assistantId"), text("assistantName"), text("roleLabel"), obj["roundNumber"]?.jsonPrimitive?.intOrNull)
            "assistant_delta" -> StreamEvent.AssistantDelta(text("assistantId"), text("delta"))
            "tool_event" -> StreamEvent.ToolEvent(text("assistantId"), json.decodeFromJsonElement(obj["record"] ?: JsonObject(emptyMap())))
            "assistant_done" -> StreamEvent.AssistantDone(json.decodeFromJsonElement(obj))
            "assistant_error" -> StreamEvent.AssistantError(text("assistantId"), text("assistantName"), text("error"))
            "task_completed" -> StreamEvent.TaskCompleted(json.decodeFromJsonElement(obj))
            "error" -> StreamEvent.Error(text("message").ifBlank { "Unknown server error" })
            "done" -> StreamEvent.Done
            else -> StreamEvent.Done
        }
    }

    suspend fun getTasks() = io { call<TasksResponse>("/api/tasks") }
    suspend fun createTask(title: String, description: String, assistantId: String?, teamId: String?) = io {
        call<TaskMutationResponse>("/api/tasks", "POST", body("title" to str(title), "description" to str(description), "assignedAssistantId" to str(assistantId), "assignedTeamId" to str(teamId)))
    }
    suspend fun executeTask(id: String) = io { call<TaskExecutionResponse>("/api/tasks/${q(id)}/execute", "POST") }
    suspend fun stopTask(id: String) = io { call<TaskStopResponse>("/api/tasks/${q(id)}/stop", "POST") }
    suspend fun deleteTask(id: String) = io { call<TasksResponse>("/api/tasks/${q(id)}", "DELETE") }
    suspend fun getFilesAndPatches() = io { call<FilesAndPatchesResponse>("/api/files") }
    suspend fun uploadFiles(items: List<Triple<String, String, String>>) = io {
        val files = JsonArray(items.map { (path, content, source) -> body("path" to str(path), "content" to str(content), "source" to str(source)) })
        call<FilesAndPatchesResponse>("/api/files", "POST", body("files" to files))
    }
    suspend fun deleteFile(id: String) = io { call<FilesAndPatchesResponse>("/api/files/${q(id)}", "DELETE") }
    suspend fun proposeManualPatch(filePath: String, proposedContent: String, summary: String) = io {
        call<FilesAndPatchesResponse>("/api/files/propose-patch", "POST", body("filePath" to str(filePath), "proposedContent" to str(proposedContent), "summary" to str(summary)))
    }
    suspend fun approvePatch(id: String) = io { call<FilesAndPatchesResponse>("/api/patches/${q(id)}/approve", "POST") }
    suspend fun rejectPatch(id: String) = io { call<FilesAndPatchesResponse>("/api/patches/${q(id)}/reject", "POST") }
    suspend fun runStaticDiagnostics() = io { call<StaticDiagnosticsResponse>("/api/files/diagnostics", "POST", body()) }
    suspend fun runAndroidAudit() = io { call<AndroidAuditReport>("/api/files/android-audit", "POST", body()) }
    suspend fun exportFilesBundleRaw(): String = io { call<JsonElement>("/api/files/export").toString() }
    suspend fun getMemory() = io { call<MemoryResponse>("/api/memory") }
    suspend fun createMemory(category: String, title: String, content: String) = io {
        call<MemoryResponse>("/api/memory", "POST", body("category" to str(category), "title" to str(title), "content" to str(content)))
    }
    suspend fun deleteMemory(id: String) = io { call<MemoryResponse>("/api/memory/${q(id)}", "DELETE") }
    suspend fun getGitHubStatus() = io { call<GitHubStatus>("/api/github/status") }
    suspend fun getGitHubAuthUrl() = io { call<GitHubAuthUrlResponse>("/api/github/auth/url") }
    suspend fun disconnectGitHub() = io { call<GitHubStatus>("/api/github/disconnect", "POST") }
    suspend fun getGitHubRepos() = io { call<GitHubReposResponse>("/api/github/repos") }
    suspend fun getGitHubBranches(repo: String) = io { call<GitHubBranchesResponse>("/api/github/branches?repo=${q(repo)}") }
    suspend fun updateGitHubConfig(repo: String, baseBranch: String, workingBranch: String, projectDir: String) = io {
        call<GitHubStatus>("/api/github/config", "PUT", body("selectedRepo" to str(repo), "selectedBranch" to str(baseBranch), "workingBranch" to str(workingBranch), "projectDir" to str(projectDir)))
    }
    suspend fun importGitHubFiles(repo: String, branch: String, dir: String) = io {
        call<GitHubImportResponse>("/api/github/import", "POST", body("repo" to str(repo), "branch" to str(branch), "dir" to str(dir)))
    }
    suspend fun browseGitHubTree(repo: String, branch: String, path: String) = io {
        call<GitHubTreeResponse>("/api/github/tree?repo=${q(repo)}&branch=${q(branch)}&path=${q(path)}")
    }
    suspend fun importSingleGitHubFile(repo: String, branch: String, path: String) = io {
        call<GitHubImportFileResponse>("/api/github/import-file", "POST", body("repo" to str(repo), "branch" to str(branch), "path" to str(path)))
    }
    suspend fun prepareGitHubCommit(workingBranch: String, commitMessage: String, createPr: Boolean) = io {
        call<GitHubCommitResponse>("/api/github/prepare-commit", "POST", body("workingBranch" to str(workingBranch), "commitMessage" to str(commitMessage), "createPr" to JsonPrimitive(createPr)))
    }
    suspend fun getGitHubBuilds(repo: String, branch: String) = io { call<BuildWorkflowInfo>("/api/github/builds?repo=${q(repo)}&branch=${q(branch)}") }
    suspend fun dispatchGitHubBuild(repo: String, branch: String, workflowId: String, userApproved: Boolean) = io {
        call<GitHubDispatchResponse>("/api/github/builds/dispatch", "POST", body("repo" to str(repo), "branch" to str(branch), "workflowId" to str(workflowId), "userApproved" to JsonPrimitive(userApproved)))
    }
    suspend fun getAuditTrail() = io { call<AuditTrailResponse>("/api/audit") }
    suspend fun quickSearch(mode: String, query: String, language: String) = io {
        call<QuickSearchResponseCompat>("/api/tools/quick-search", "POST", body("mode" to str(mode), "query" to str(query), "language" to str(language)))
    }
    suspend fun createSupportTask(instruction: String, repo: String, baseBranch: String, featureBranch: String) = io {
        call<SupportTasksResponse>("/api/support-team/tasks", "POST", body("instruction" to str(instruction), "repo" to str(repo), "baseBranch" to str(baseBranch), "featureBranch" to str(featureBranch)))
    }
    suspend fun clarifySupportTask(taskId: String, answer: String) = io {
        call<SupportTasksResponse>("/api/support-team/tasks/${q(taskId)}/clarify", "POST", body("answer" to str(answer)))
    }
    suspend fun approveSupportPlan(taskId: String, securityApproved: Boolean) = io {
        call<SupportTasksResponse>("/api/support-team/tasks/${q(taskId)}/approve-plan", "POST", body("explicitSecurityApproved" to JsonPrimitive(securityApproved)))
    }
    suspend fun commitSupportTask(taskId: String, explicitApproveCommit: Boolean, commitMessage: String, createPr: Boolean) = io {
        call<SupportTasksResponse>("/api/support-team/tasks/${q(taskId)}/commit", "POST", body("explicitApproveCommit" to JsonPrimitive(explicitApproveCommit), "commitMessage" to str(commitMessage), "createPr" to JsonPrimitive(createPr)))
    }
    suspend fun deleteSupportTask(taskId: String) = io { call<SupportTasksResponse>("/api/support-team/tasks/${q(taskId)}", "DELETE") }

    private suspend fun <T> io(block: () -> T): T = kotlinx.coroutines.withContext(Dispatchers.IO) { block() }
}

@kotlinx.serialization.Serializable
private data class SummarizeResponse(val message: ChatMessage? = null)
