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
    suspend fun createMemory(category: String, title: String, content: String): MemoryResponse =
        request("POST", "/api/memory", json.encodeToString(MemoryCreateRequest.serializer(), MemoryCreateRequest(category, title, content)))

    suspend fun deleteMemory(id: String): MemoryResponse =
        request("DELETE", "/api/memory/${enc(id)}")

    suspend fun saveProvider(
        id: String? = null,
        name: String,
        type: String,
        endpoint: String,
        defaultModel: String,
        apiKey: String? = null
    ): ProviderListResponse =
        request("POST", "/api/providers", json.encodeToString(SaveProviderRequest.serializer(), SaveProviderRequest(id, name, type, endpoint, defaultModel, apiKey)))

    suspend fun testProvider(
        providerId: String,
        type: String,
        endpoint: String? = null,
        model: String? = null,
        apiKey: String? = null
    ): ProviderTestResponse =
        request("POST", "/api/providers/test", json.encodeToString(TestProviderRequest.serializer(), TestProviderRequest(providerId, type, endpoint, model, apiKey)))

    suspend fun quickSearch(mode: String, query: String, language: String? = null): QuickSearchResponse =
        request("POST", "/api/tools/quick-search", json.encodeToString(QuickSearchRequest.serializer(), QuickSearchRequest(mode, query, language)))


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


    suspend fun uploadFiles(files: List<Triple<String, String, String>>): FilesResponse {
        val payload = UploadFilesRequest(files.map { UploadFileItem(it.first, it.second, it.third) })
        request<FilesResponse>("POST", "/api/files", json.encodeToString(UploadFilesRequest.serializer(), payload))
        return getFilesAndPatches()
    }

    suspend fun deleteFile(id: String): FilesResponse {
        request<FilesOnlyResponse>("DELETE", "/api/files/${enc(id)}")
        return getFilesAndPatches()
    }

    suspend fun proposeManualPatch(filePath: String, proposedContent: String, summary: String): FilesResponse {
        request<PatchesResponse>(
            "POST", "/api/files/propose-patch",
            json.encodeToString(ProposePatchRequest.serializer(), ProposePatchRequest(filePath, proposedContent, summary))
        )
        return getFilesAndPatches()
    }

    suspend fun approvePatch(id: String): FilesResponse {
        request<FilesResponse>("POST", "/api/patches/${enc(id)}/approve")
        return getFilesAndPatches()
    }

    suspend fun rejectPatch(id: String): FilesResponse {
        request<PatchesResponse>("POST", "/api/patches/${enc(id)}/reject", "{}")
        return getFilesAndPatches()
    }

    suspend fun runStaticDiagnostics(): StaticDiagnosticsResponse =
        request("POST", "/api/files/diagnostics", """{"path":null}""")

    suspend fun runAndroidAudit(): AndroidAuditReport =
        request("POST", "/api/files/android-audit", "{}")

    suspend fun exportFilesBundleRaw(): String = kotlinx.coroutines.withContext(Dispatchers.IO) {
        val req = Request.Builder().url(url("/api/files/export")).get().build()
        http.newCall(req).execute().use { response ->
            val text = response.body?.string().orEmpty()
            if (!response.isSuccessful) throw IllegalStateException("HTTP ${response.code}: ${text.take(300)}")
            text
        }
    }

    suspend fun summarizeConversation(id: String, saveToMemory: Boolean): SummaryResponse =
        request(
            "POST", "/api/conversations/${enc(id)}/summarize",
            json.encodeToString(SummarizeRequest.serializer(), SummarizeRequest(saveToMemory))
        )


    suspend fun createSupportTask(
        instruction: String,
        repo: String? = null,
        baseBranch: String? = null,
        featureBranch: String? = null,
        providerId: String? = null
    ): SupportTaskMutationResponse = request(
        "POST", "/api/support-team/tasks",
        json.encodeToString(
            SupportTaskCreateRequest.serializer(),
            SupportTaskCreateRequest(instruction, providerId, repo, baseBranch, featureBranch)
        )
    )

    suspend fun clarifySupportTask(taskId: String, answer: String): SupportTaskMutationResponse =
        request("POST", "/api/support-team/tasks/${enc(taskId)}/clarify", json.encodeToString(ClarifySupportTaskRequest.serializer(), ClarifySupportTaskRequest(answer)))

    suspend fun approveSupportPlan(taskId: String, explicitSecurityApproved: Boolean): SupportTaskMutationResponse =
        request("POST", "/api/support-team/tasks/${enc(taskId)}/approve-plan", json.encodeToString(ApproveSupportPlanRequest.serializer(), ApproveSupportPlanRequest(explicitSecurityApproved)))

    suspend fun commitSupportTask(
        taskId: String,
        explicitApproveCommit: Boolean,
        commitMessage: String? = null,
        createPr: Boolean = false
    ): SupportTaskMutationResponse = request(
        "POST", "/api/support-team/tasks/${enc(taskId)}/commit",
        json.encodeToString(CommitSupportTaskRequest.serializer(), CommitSupportTaskRequest(explicitApproveCommit, commitMessage, createPr))
    )

    suspend fun deleteSupportTask(taskId: String): SupportTasksResponse =
        request("DELETE", "/api/support-team/tasks/${enc(taskId)}")

    suspend fun createAssistant(assistant: Assistant): AssistantMutationResponse =
        request("POST", "/api/assistants", json.encodeToString(Assistant.serializer(), assistant))

    suspend fun updateAssistant(id: String, assistant: Assistant): AssistantMutationResponse =
        request("PUT", "/api/assistants/${enc(id)}", json.encodeToString(Assistant.serializer(), assistant))

    suspend fun duplicateAssistant(id: String): AssistantMutationResponse =
        request("POST", "/api/assistants/${enc(id)}/duplicate")

    suspend fun deleteAssistant(id: String): AssistantsResponse =
        request("DELETE", "/api/assistants/${enc(id)}")

    suspend fun createTeam(
        name: String, description: String, coordinatorId: String?, sharedInstructions: String,
        sharedMemory: String, members: List<Pair<String, String>>
    ): TeamMutationResponse = request(
        "POST", "/api/teams",
        json.encodeToString(TeamCreateRequest.serializer(), TeamCreateRequest(
            name, description, coordinatorId, sharedInstructions, sharedMemory,
            members.map { TeamMemberRequest(it.first, it.second) }
        ))
    )

    suspend fun deleteTeam(id: String): TeamsResponse = request("DELETE", "/api/teams/${enc(id)}")

    suspend fun createTask(
        title: String, description: String, assistantId: String? = null, teamId: String? = null
    ): TaskMutationResponse = request(
        "POST", "/api/tasks",
        json.encodeToString(TaskCreateRequest.serializer(), TaskCreateRequest(title, description, assistantId, teamId))
    )

    suspend fun executeTask(id: String): TaskExecutionResponse =
        request("POST", "/api/tasks/${enc(id)}/execute")

    suspend fun stopTask(id: String): TasksResponse =
        request("POST", "/api/tasks/${enc(id)}/stop")

    suspend fun deleteTask(id: String): TasksResponse = request("DELETE", "/api/tasks/${enc(id)}")

    suspend fun getGitHubAuthUrl(): GitHubAuthUrlResponse = request("GET", "/api/github/auth/url")
    suspend fun disconnectGitHub(): GitHubStatus = request("POST", "/api/github/disconnect", "{}")
    suspend fun connectGitHubPat(token: String, repo: String, branch: String): GitHubStatus =
        request("POST", "/api/github/connect-pat", json.encodeToString(GitHubPatRequest.serializer(), GitHubPatRequest(token, repo, branch)))
    suspend fun getGitHubRepos(): GitHubReposResponse = request("GET", "/api/github/repos")
    suspend fun getGitHubBranches(repo: String): GitHubBranchesResponse =
        request("GET", "/api/github/branches?repo=${enc(repo)}")
    suspend fun updateGitHubConfig(repo: String, baseBranch: String, workingBranch: String, projectDir: String): GitHubStatus =
        request("PUT", "/api/github/config", json.encodeToString(GitHubConfigRequest.serializer(), GitHubConfigRequest(repo, baseBranch, workingBranch, projectDir)))
    suspend fun browseGitHubTree(repo: String, branch: String, path: String): GitHubTreeResponse =
        request("GET", "/api/github/tree?repo=${enc(repo)}&branch=${enc(branch)}&path=${enc(path)}")
    suspend fun importGitHubFiles(repo: String, branch: String, dir: String): GitHubImportResponse =
        request("POST", "/api/github/import", json.encodeToString(GitHubImportRequest.serializer(), GitHubImportRequest(repo, branch, dir)))
    suspend fun importSingleGitHubFile(repo: String, branch: String, path: String): GitHubImportFileResponse =
        request("POST", "/api/github/import-file", json.encodeToString(GitHubImportFileRequest.serializer(), GitHubImportFileRequest(repo, branch, path)))
    suspend fun prepareGitHubCommit(workingBranch: String, commitMessage: String, createPr: Boolean): GitHubCommitResponse =
        request("POST", "/api/github/prepare-commit", json.encodeToString(GitHubCommitRequest.serializer(), GitHubCommitRequest(workingBranch, commitMessage, createPr)))
    suspend fun getGitHubBuilds(repo: String, branch: String): BuildWorkflowInfo =
        request("GET", "/api/github/builds?repo=${enc(repo)}&branch=${enc(branch)}")
    suspend fun dispatchGitHubBuild(repo: String, branch: String, workflowId: String, userApproved: Boolean): GitHubDispatchResponse =
        request("POST", "/api/github/builds/dispatch", json.encodeToString(GitHubDispatchRequest.serializer(), GitHubDispatchRequest(repo, branch, workflowId, userApproved)))

    suspend fun updateTeam(
        id: String, name: String? = null, description: String? = null, coordinatorId: String? = null,
        sharedInstructions: String? = null, sharedMemory: String? = null, members: List<Pair<String, String>>? = null
    ): TeamMutationResponse = request(
        "PUT", "/api/teams/${enc(id)}",
        json.encodeToString(TeamUpdateRequest.serializer(), TeamUpdateRequest(
            name, description, coordinatorId, sharedInstructions, sharedMemory,
            members?.map { TeamMemberRequest(it.first, it.second) }
        ))
    )
    suspend fun updateMemory(id: String, category: String? = null, title: String? = null, content: String? = null): MemoryResponse =
        request("PUT", "/api/memory/${enc(id)}", json.encodeToString(MemoryUpdateRequest.serializer(), MemoryUpdateRequest(category, title, content)))
    suspend fun editMessage(id: String, content: String): MessagesResponse =
        request("PUT", "/api/messages/${enc(id)}", json.encodeToString(MessageEditRequest.serializer(), MessageEditRequest(content)))
    suspend fun deleteProvider(id: String): ProvidersResponse = request("DELETE", "/api/providers/${enc(id)}")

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

    @Serializable private data class MemoryCreateRequest(val category: String, val title: String, val content: String)
    @Serializable private data class SaveProviderRequest(
        val id: String? = null, val name: String, val type: String, val endpoint: String,
        val defaultModel: String, val apiKey: String? = null
    )
    @Serializable private data class TestProviderRequest(
        val providerId: String, val type: String, val endpoint: String? = null,
        val model: String? = null, val apiKey: String? = null
    )
    @Serializable private data class QuickSearchRequest(val mode: String, val query: String, val language: String? = null)

    @Serializable private data class UploadFileItem(val path: String, val content: String, val source: String = "upload")
    @Serializable private data class UploadFilesRequest(val files: List<UploadFileItem>)
    @Serializable private data class FilesOnlyResponse(val files: List<ProjectFile> = emptyList())
    @Serializable private data class PatchesResponse(val patches: List<PendingPatch> = emptyList())
    @Serializable private data class ProposePatchRequest(val filePath: String, val proposedContent: String, val summary: String)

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
    @Serializable private data class SupportTaskCreateRequest(val instruction: String, val providerId: String? = null, val repo: String? = null, val baseBranch: String? = null, val featureBranch: String? = null)
    @Serializable private data class ClarifySupportTaskRequest(val answer: String)
    @Serializable private data class ApproveSupportPlanRequest(val explicitSecurityApproved: Boolean)
    @Serializable private data class CommitSupportTaskRequest(val explicitApproveCommit: Boolean, val commitMessage: String? = null, val createPr: Boolean = false)
    @Serializable private data class TeamMemberRequest(val assistantId: String, val role: String)
    @Serializable private data class TeamCreateRequest(val name: String, val description: String, val coordinatorId: String?, val sharedInstructions: String, val sharedMemory: String, val members: List<TeamMemberRequest>)
    @Serializable private data class TaskCreateRequest(val title: String, val description: String, val assignedAssistantId: String? = null, val assignedTeamId: String? = null, val requiredPermissions: List<String> = emptyList())
    @Serializable private data class GitHubPatRequest(val token: String, val repo: String, val branch: String)
    @Serializable private data class GitHubConfigRequest(val selectedRepo: String, val selectedBranch: String, val workingBranch: String, val projectDir: String)
    @Serializable private data class GitHubImportRequest(val repo: String, val branch: String, val dir: String)
    @Serializable private data class GitHubImportFileRequest(val repo: String, val branch: String, val path: String)
    @Serializable private data class GitHubCommitRequest(val workingBranch: String, val commitMessage: String, val createPr: Boolean)
    @Serializable private data class GitHubDispatchRequest(val repo: String, val branch: String, val workflowId: String, val userApproved: Boolean)
    @Serializable private data class TeamUpdateRequest(val name: String? = null, val description: String? = null, val coordinatorId: String? = null, val sharedInstructions: String? = null, val sharedMemory: String? = null, val members: List<TeamMemberRequest>? = null)
    @Serializable private data class MessageEditRequest(val content: String)
    @Serializable private data class MemoryUpdateRequest(val category: String? = null, val title: String? = null, val content: String? = null)

}
