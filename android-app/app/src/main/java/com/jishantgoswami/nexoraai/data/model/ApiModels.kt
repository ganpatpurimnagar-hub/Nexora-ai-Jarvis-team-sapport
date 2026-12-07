package com.jishantgoswami.nexoraai.data.model

import kotlinx.serialization.Serializable

@Serializable data class AssistantsResponse(val assistants: List<Assistant> = emptyList())
@Serializable data class TeamsResponse(val teams: List<Team> = emptyList())
@Serializable data class ConversationsResponse(val conversations: List<Conversation> = emptyList())
@Serializable data class MessagesResponse(val messages: List<ChatMessage> = emptyList())
@Serializable data class ProvidersResponse(val providers: List<ProviderConfig> = emptyList())
@Serializable data class TasksResponse(val tasks: List<StudioTask> = emptyList())
@Serializable data class FilesResponse(val files: List<ProjectFile> = emptyList(), val patches: List<PendingPatch> = emptyList())
@Serializable data class MemoryResponse(val entries: List<MemoryEntry> = emptyList())
@Serializable data class AuditResponse(val entries: List<AuditEntry> = emptyList())
@Serializable data class StaticDiagnosticFinding(
    val file: String = "",
    val line: Int = 0,
    val severity: String = "low",
    val issue: String = ""
)
@Serializable data class StaticDiagnosticsResponse(
    val scannedFiles: Int = 0,
    val findings: List<StaticDiagnosticFinding> = emptyList(),
    val note: String? = null
)
@Serializable data class SupportTasksResponse(val tasks: List<SupportCodingTask> = emptyList(), val patches: List<PendingPatch> = emptyList())
@Serializable data class AndroidAuditFinding(
    val category: String = "",
    val severity: String = "",
    val file: String = "",
    val line: Int = 0,
    val title: String = "",
    val recommendation: String = ""
)
@Serializable data class AndroidAuditReport(
    val scannedFiles: Int = 0,
    val manifestCount: Int = 0,
    val gradleCount: Int = 0,
    val kotlinJavaCount: Int = 0,
    val workflowCount: Int = 0,
    val minSdk: String? = null,
    val targetSdk: String? = null,
    val compileSdk: String? = null,
    val permissions: List<String> = emptyList(),
    val apkCiReady: Boolean = false,
    val findings: List<AndroidAuditFinding> = emptyList(),
    val note: String? = null
)

sealed class StreamEvent {
    data class UserMessage(val message: ChatMessage) : StreamEvent()
    data class ConversationUpdated(val id: String, val title: String) : StreamEvent()
    data class AssistantStart(
        val assistantId: String,
        val assistantName: String,
        val roleLabel: String = "",
        val provider: String = "",
        val model: String = "",
        val roundNumber: Int? = null
    ) : StreamEvent()
    data class AssistantDelta(val assistantId: String, val delta: String) : StreamEvent()
    data class ToolEvent(val assistantId: String, val record: ToolInvocationRecord) : StreamEvent()
    data class AssistantDone(val message: ChatMessage) : StreamEvent()
    data class AssistantError(val assistantId: String, val assistantName: String, val error: String) : StreamEvent()
    data class TaskCompleted(val task: StudioTask) : StreamEvent()
    data class Error(val message: String) : StreamEvent()
    data object Done : StreamEvent()
    data class Unknown(val event: String, val payload: String) : StreamEvent()
}

@Serializable data class ConversationMutationResponse(val conversation: Conversation? = null, val conversations: List<Conversation> = emptyList())
@Serializable data class ClearMessagesResponse(val ok: Boolean = false, val messages: List<ChatMessage> = emptyList())
@Serializable data class SummaryResponse(val message: ChatMessage? = null)
@Serializable data class SupportTaskMutationResponse(
    val task: SupportCodingTask? = null,
    val tasks: List<SupportCodingTask> = emptyList(),
    val patches: List<PendingPatch> = emptyList()
)
@Serializable data class AssistantMutationResponse(val assistant: Assistant? = null, val assistants: List<Assistant> = emptyList())
@Serializable data class TeamMutationResponse(val team: Team? = null, val teams: List<Team> = emptyList())
@Serializable data class TaskMutationResponse(val task: StudioTask? = null, val tasks: List<StudioTask> = emptyList())
@Serializable data class TaskExecutionResponse(val started: Boolean = false, val taskId: String = "")
